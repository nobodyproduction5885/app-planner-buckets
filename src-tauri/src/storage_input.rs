//! Bounded inputs for managed native storage, not a filesystem sandbox.
//! Leaf checks reject observed links/reparse points. Ancestor replacement,
//! hard links and validation-to-delete races still require separate treatment.
use std::{
    fs::{self, File, Metadata},
    io::{ErrorKind, Read},
    path::Path,
};

pub(crate) const MAX_STORAGE_FILE_BYTES: u64 = 64 * 1024 * 1024;
pub(crate) const MAX_BACKUP_SCAN_BYTES: u64 = 256 * 1024 * 1024;
pub(crate) const MAX_BACKUP_CANDIDATES: usize = 512;
const SIZE_ERROR: &str =
    "Native storage input exceeds its byte limit. Existing files were retained.";

pub(crate) fn validate_size(length: u64) -> Result<(), String> {
    if length > MAX_STORAGE_FILE_BYTES {
        return Err(SIZE_ERROR.into());
    }
    Ok(())
}

fn read_bounded(reader: impl Read, limit: u64) -> Result<Vec<u8>, String> {
    // The extra byte detects overflow; returning the first `limit` bytes would
    // turn an oversized input into a misleadingly truncated recovery candidate.
    let mut bytes = Vec::new();
    reader
        .take(limit.saturating_add(1))
        .read_to_end(&mut bytes)
        .map_err(|_| "Could not read native storage input. Existing files were retained.")?;
    if bytes.len() as u64 > limit {
        return Err(SIZE_ERROR.into());
    }
    Ok(bytes)
}

fn validate_metadata(metadata: &Metadata, limit: u64) -> Result<(), String> {
    if !metadata.is_file() || metadata.file_type().is_symlink() {
        return Err("Native storage input must be a regular, non-linked file.".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // FILE_ATTRIBUTE_REPARSE_POINT, including non-symlink reparse points.
        if metadata.file_attributes() & 0x0000_0400 != 0 {
            return Err("Native storage input must not be a reparse point.".into());
        }
    }
    if metadata.len() > limit {
        return Err(SIZE_ERROR.into());
    }
    Ok(())
}

fn read_optional_with_limit(path: &Path, limit: u64) -> Result<Option<Vec<u8>>, String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("Could not inspect native storage input.".into()),
    };
    // Reject observed special files before open (which could block on a FIFO).
    // This is not an atomic no-follow guarantee against an external path swap.
    validate_metadata(&metadata, limit)?;
    let file = File::open(path).map_err(|_| "Could not open native storage input.")?;
    let opened = file
        .metadata()
        .map_err(|_| "Could not inspect opened native storage input.")?;
    validate_metadata(&opened, limit)?;
    read_bounded(file, limit).map(Some)
}

pub(crate) fn validate_directory(path: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(path)
        .map_err(|_| "Could not inspect managed native storage directory.".to_string())?;
    if !metadata.is_dir() || metadata.file_type().is_symlink() {
        return Err("Managed native storage path must be a regular, non-linked directory.".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x0000_0400 != 0 {
            return Err("Managed native storage directory must not be a reparse point.".into());
        }
    }
    Ok(())
}

/// Reject both checkout roots and linked worktrees. Check lexical and resolved
/// ancestors on each write, without launching Git or trusting repository config.
pub(crate) fn require_private_directory(path: &Path) -> Result<(), String> {
    const UNKNOWN: &str = "Cannot verify this location. Choose a local folder outside Git.";
    if !path.is_absolute() {
        return Err(UNKNOWN.into());
    }
    let resolved = fs::canonicalize(path).map_err(|_| UNKNOWN.to_string())?;
    for location in [path, resolved.as_path()] {
        for ancestor in location.ancestors() {
            let present = |name: &str| match fs::symlink_metadata(ancestor.join(name)) {
                Ok(_) => Ok(true),
                Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
                Err(_) => Err(UNKNOWN.to_string()),
            };
            if present(".git")? || (present("HEAD")? && present("objects")? && present("refs")?) {
                return Err("Choose a private folder outside a Git repository.".into());
            }
        }
    }
    Ok(())
}

pub(crate) fn read_optional(path: &Path) -> Result<Option<Vec<u8>>, String> {
    read_optional_with_limit(path, MAX_STORAGE_FILE_BYTES)
}

pub(crate) fn read_bytes(path: &Path) -> Result<Vec<u8>, String> {
    read_optional(path)?.ok_or_else(|| "Native storage input is missing.".into())
}

pub(crate) fn read_text(path: &Path) -> Result<String, String> {
    String::from_utf8(read_bytes(path)?)
        .map_err(|_| "Native storage input contains invalid UTF-8.".into())
}

pub(crate) struct ReadBudget {
    files_remaining: usize,
    bytes_remaining: u64,
}

impl ReadBudget {
    pub(crate) fn new(files: usize, bytes: u64) -> Self {
        Self {
            files_remaining: files,
            bytes_remaining: bytes,
        }
    }

    pub(crate) fn read_optional(&mut self, path: &Path) -> Result<Option<Vec<u8>>, String> {
        if self.files_remaining == 0 {
            return Err(
                "Native backup inventory exceeds its file limit. No files were pruned.".into(),
            );
        }
        let bytes =
            read_optional_with_limit(path, self.bytes_remaining.min(MAX_STORAGE_FILE_BYTES))?;
        if let Some(bytes) = &bytes {
            self.files_remaining -= 1;
            // Charge raw bytes even when the caller rejects invalid UTF-8.
            self.bytes_remaining -= bytes.len() as u64;
        }
        Ok(bytes)
    }
}

pub(crate) fn backup_name(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".json") else {
        return false;
    };
    let Some(suffix) = stem
        .strip_prefix("routine-")
        .or_else(|| stem.strip_prefix("operation-"))
    else {
        return false;
    };
    // All generated names use this portable alphabet. Reject alternate streams,
    // separators, NUL/control characters, dots, spaces and device-path syntax.
    !suffix.is_empty()
        && name.len() <= 240
        && suffix
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::Cursor,
        path::PathBuf,
        sync::atomic::{AtomicU64, Ordering},
    };

    static NEXT_ROOT: AtomicU64 = AtomicU64::new(0);
    struct TestRoot(PathBuf);
    impl TestRoot {
        fn new() -> Self {
            let id = NEXT_ROOT.fetch_add(1, Ordering::Relaxed);
            let root = std::env::temp_dir().join(format!(
                "planner-input-test-{}-{}-{id}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            fs::create_dir(&root).unwrap();
            Self(root)
        }
    }
    impl Drop for TestRoot {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn bounded_reads_accept_exact_limit_and_never_return_truncated_success() {
        assert_eq!(read_bounded(Cursor::new(b"1234"), 4).unwrap(), b"1234");
        assert!(read_bounded(Cursor::new(b""), 0).unwrap().is_empty());
        let mut input = Cursor::new(b"123456789");
        assert!(read_bounded(&mut input, 4).is_err());
        assert_eq!(input.position(), 5);
    }

    #[test]
    fn a_read_error_is_not_missing_or_partial_success() {
        struct FailedReader;
        impl Read for FailedReader {
            fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
                Err(std::io::Error::other("synthetic read failure"))
            }
        }
        assert!(read_bounded(FailedReader, 4).is_err());
    }

    #[test]
    fn missing_empty_directory_and_oversized_files_are_distinct() {
        let root = TestRoot::new();
        let path = root.0.join("synthetic.json");
        assert!(read_optional(&path).unwrap().is_none());
        fs::write(&path, b"").unwrap();
        assert_eq!(read_optional(&path).unwrap(), Some(Vec::new()));
        assert!(read_optional(&root.0).is_err());
        File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(MAX_STORAGE_FILE_BYTES + 1)
            .unwrap();
        let error = read_optional(&path).unwrap_err();
        assert!(!error.contains("synthetic.json"));
        assert_eq!(
            fs::metadata(&path).unwrap().len(),
            MAX_STORAGE_FILE_BYTES + 1
        );
    }

    #[test]
    fn managed_directory_validation_rejects_non_directories_and_observed_links() {
        let root = TestRoot::new();
        assert!(validate_directory(&root.0).is_ok());

        let file = root.0.join("not-a-directory");
        fs::write(&file, b"synthetic").unwrap();
        assert!(validate_directory(&file).is_err());

        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            let linked = root.0.join("linked-directory");
            let target = root.0.join("target-directory");
            fs::create_dir(&target).unwrap();
            symlink(&target, &linked).unwrap();
            assert!(validate_directory(&linked).is_err());
        }
    }

    #[test]
    fn invalid_utf8_is_preserved_as_bytes_not_replaced_with_lossy_text() {
        let root = TestRoot::new();
        let path = root.0.join("invalid.json");
        let bytes = [0xff, 0xfe, 0x00, 0x7b];
        fs::write(&path, bytes).unwrap();
        assert_eq!(read_bytes(&path).unwrap(), bytes);
        assert!(read_text(&path).is_err());
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }

    #[test]
    fn generated_names_remain_valid_and_unsafe_components_are_rejected() {
        for name in [
            "routine-2026-09-26.json",
            "operation-2026-09-26T00-00-00Z-pre_restore-12345.json",
        ] {
            assert!(backup_name(name), "{name}");
        }
        for name in [
            "routine-.json",
            "operation-.json",
            "other-name.json",
            "routine-../other.json",
            "routine-dir/file.json",
            "routine-dir\\file.json",
            "routine-safe.json:payload.json",
            "operation-name .json",
            "routine-name\0.json",
            "routine-name\n.json",
            "routine-name\t.json",
            "routine-name.json.",
            "routine-name.JSON",
            "routine-\u{2215}name.json",
        ] {
            assert!(!backup_name(name));
        }
        assert!(!backup_name(&format!("routine-{}.json", "a".repeat(241))));
    }

    #[test]
    fn backup_budget_counts_raw_bytes_and_does_not_modify_over_budget_files() {
        let root = TestRoot::new();
        let first = root.0.join("first.json");
        let second = root.0.join("second.json");
        fs::write(&first, [0xff, 0xfe, 0x00]).unwrap();
        fs::write(&second, b"1234").unwrap();
        let mut budget = ReadBudget::new(4, 6);
        assert!(budget.read_optional(&first).unwrap().is_some());
        assert!(budget.read_optional(&second).is_err());
        assert_eq!(fs::read(&second).unwrap(), b"1234");
        assert_eq!(budget.bytes_remaining, 3);
    }

    #[test]
    fn backup_budget_counts_empty_files_and_allows_exact_byte_limit() {
        let root = TestRoot::new();
        let path = root.0.join("empty.json");
        fs::write(&path, b"").unwrap();
        let mut budget = ReadBudget::new(1, 0);
        assert_eq!(budget.read_optional(&path).unwrap(), Some(Vec::new()));
        assert!(budget.read_optional(&path).is_err());
        fs::write(&path, b"1234").unwrap();
        let mut exact = ReadBudget::new(1, 4);
        assert_eq!(exact.read_optional(&path).unwrap().unwrap(), b"1234");
        assert_eq!(exact.bytes_remaining, 0);
    }

    #[test]
    fn outgoing_size_boundary_matches_reader_boundary() {
        assert!(validate_size(MAX_STORAGE_FILE_BYTES).is_ok());
        assert!(validate_size(MAX_STORAGE_FILE_BYTES + 1).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn observed_symlinks_including_dangling_links_are_not_followed_or_missing() {
        let root = TestRoot::new();
        let target = root.0.join("target.json");
        let link = root.0.join("linked.json");
        fs::write(&target, b"unchanged").unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();
        assert!(read_optional(&link).is_err());
        assert_eq!(fs::read(&target).unwrap(), b"unchanged");
        fs::remove_file(&target).unwrap();
        assert!(read_optional(&link).is_err());
    }
}
