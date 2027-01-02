//! User-selected Save As for planner JSON, not an arbitrary frontend path API.
//! Cancel never writes; an existing selected file is always refused.
use crate::desktop_storage::validate_planner_json;
use crate::storage_input::{require_private_directory, validate_directory, validate_size};
use serde_json::{json, Value};
use std::{
    fs::{self, OpenOptions},
    io::{ErrorKind, Read, Seek, Write},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

static EXPORT_ACTIVE: AtomicBool = AtomicBool::new(false);

struct ExportLease;
impl ExportLease {
    fn acquire() -> Result<Self, String> {
        EXPORT_ACTIVE
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "An export is already in progress.".to_string())?;
        Ok(Self)
    }
}
impl Drop for ExportLease {
    fn drop(&mut self) {
        EXPORT_ACTIVE.store(false, Ordering::Release);
    }
}

fn check_export_filename(name: &str) -> Result<(), String> {
    let suffix = name
        .strip_prefix("bsp-planner-")
        .and_then(|s| s.strip_suffix(".json"))
        .ok_or("Export filename is not a Planner JSON filename.")?;
    if suffix.is_empty()
        || name.len() > 220
        || !suffix
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    {
        return Err("Export filename contains unsupported characters.".into());
    }
    Ok(())
}

fn check_export_data(serialized: &str) -> Result<(), String> {
    validate_size(serialized.len() as u64)?;
    let object: Value =
        serde_json::from_str(serialized).map_err(|_| "Export JSON is malformed.".to_string())?;
    let data = if let Some(format) = object.get("format") {
        if format.as_str() != Some("bsp-planner-scope")
            || object.get("envelopeVersion").and_then(Value::as_u64) != Some(1)
            || !object.get("scope").is_some_and(Value::is_object)
            || !matches!(
                object
                    .get("scope")
                    .and_then(|s| s.get("kind"))
                    .and_then(Value::as_str),
                Some("project" | "bucket" | "unassigned")
            )
            || !object.get("exportedAt").is_some_and(Value::is_string)
        {
            return Err("Export is not a supported scoped Planner exchange.".into());
        }
        object.get("data").ok_or("Scoped export data is missing.")?
    } else {
        &object
    };
    let normalized =
        serde_json::to_string(data).map_err(|_| "Could not validate export data.".to_string())?;
    validate_planner_json(&normalized)
}

fn verify_export_bytes(mut reader: impl Read, expected: &[u8]) -> Result<(), String> {
    let error = || "Export byte verification failed. Check the selected file.".to_string();
    let mut buffer = [0u8; 8192];
    for chunk in expected.chunks(buffer.len()) {
        let part = &mut buffer[..chunk.len()];
        reader.read_exact(part).map_err(|_| error())?;
        if part != chunk {
            return Err(error());
        }
    }
    match reader.read(&mut buffer[..1]) {
        Ok(0) => Ok(()),
        _ => Err(error()),
    }
}

// A user-selected path is the only destination authority. create_new
// atomically rejects existing destination files and prevents silent overwrite.
fn write_selected_export(
    destination: &Path,
    serialized: &[u8],
    protected_data_root: &Path,
) -> Result<usize, String> {
    validate_size(serialized.len() as u64)?;
    if !destination.is_absolute()
        || !destination
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("json"))
    {
        return Err("Select an absolute .json file destination.".into());
    }
    let parent = destination
        .parent()
        .ok_or("Export destination has no parent directory.")?;
    validate_directory(parent)
        .map_err(|_| "Export destination must be an existing ordinary directory.".to_string())?;
    require_private_directory(parent)?;
    let real_parent = fs::canonicalize(parent)
        .map_err(|_| "Could not verify export destination directory.".to_string())?;
    let protected = fs::canonicalize(protected_data_root)
        .map_err(|_| "Could not verify Planner's protected data location.".to_string())?;
    if real_parent.starts_with(protected) {
        return Err("Do not export into Planner's managed data directory.".into());
    }
    match fs::symlink_metadata(destination) {
        Ok(_) => return Err("The selected export file already exists. Choose a new name.".into()),
        Err(error) if error.kind() == ErrorKind::NotFound => {}
        Err(_) => return Err("Could not verify the selected export destination.".into()),
    }
    let mut options = OpenOptions::new();
    options.read(true).write(true).create_new(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(0);
    }
    let mut file = options
        .open(destination)
        .map_err(|_| "Could not create the selected export file.".to_string())?;
    file.write_all(serialized)
        .and_then(|_| file.flush())
        .and_then(|_| file.sync_all())
        .map_err(|_| "Could not durably save the export; review the selected file.".to_string())?;
    file.rewind()
        .map_err(|_| "Could not verify saved export bytes.".to_string())?;
    verify_export_bytes(file, serialized)?;
    Ok(serialized.len())
}

#[tauri::command]
pub async fn desktop_export_json(
    app: AppHandle,
    serialized: String,
    suggested_filename: String,
) -> Result<String, String> {
    let _lease = ExportLease::acquire()?;
    check_export_filename(&suggested_filename)?;
    check_export_data(&serialized)?;

    // The window's actual native Save As chooser selects the path. No arbitrary
    // path is accepted as a command parameter or returned to the renderer.
    // Bind the OS picker to the verified main window; an unparented dialog
    // cannot provide a stable window-ownership or modality guarantee.
    let window = app
        .get_webview_window("main")
        .ok_or("Planner export window is unavailable.")?;
    let selected = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Export Planner JSON")
        .set_file_name(suggested_filename)
        .add_filter("JSON", &["json"])
        .blocking_save_file();
    let Some(selected) = selected else {
        return Ok(json!({ "status": "cancelled" }).to_string());
    };
    let path = selected
        .into_path()
        .map_err(|_| "The selected export destination is not a local file.".to_string())?;
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "Planner data location is unavailable.".to_string())?;
    let bytes = write_selected_export(&path, serialized.as_bytes(), &root)?;
    Ok(json!({ "status": "saved", "bytes": bytes }).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    struct TestRoot(PathBuf);
    impl TestRoot {
        fn new() -> Self {
            let id = format!(
                "planner-export-test-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            );
            let root = std::env::temp_dir().join(id);
            fs::create_dir(&root).unwrap();
            Self(root)
        }
    }
    impl Drop for TestRoot {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn full_data() -> String {
        json!({"version":2,"projects":[],"buckets":[],"tasks":[],"templates":[],"templateDefinitions":[]}).to_string()
    }

    #[test]
    fn accepts_full_and_scoped_data_without_accepting_unknown_formats() {
        assert!(check_export_data(&full_data()).is_ok());
        let scoped = json!({
            "format":"bsp-planner-scope","envelopeVersion":1,
            "scope":{"kind":"project","projectId":"synthetic"},
            "exportedAt":"2026-11-10T00:00:00.000Z",
            "data":serde_json::from_str::<Value>(&full_data()).unwrap()
        })
        .to_string();
        assert!(check_export_data(&scoped).is_ok());
        assert!(check_export_data("{\"version\":2}").is_err());
        assert!(check_export_data("{\"format\":\"unknown\",\"data\":{}}").is_err());
        assert!(check_export_data(&"x".repeat(64 * 1024 * 1024 + 1)).is_err());
    }
    #[test]
    fn bounds_export_filename_and_rejects_traversal() {
        assert!(check_export_filename("bsp-planner-all-2026-11-10-120000.json").is_ok());
        for value in [
            "../planner.json",
            "bsp-planner-.json",
            "bsp-planner-a.json.exe",
            "bsp-planner-A.json",
            "absolute/path.json",
        ] {
            assert!(check_export_filename(value).is_err());
        }
    }
    #[test]
    fn readback_checks_the_complete_payload_and_eof() {
        let expected = vec![b'a'; 8193];
        assert!(verify_export_bytes(&expected[..], &expected).is_ok());
        assert!(verify_export_bytes(&expected[..8192], &expected).is_err());
        assert!(verify_export_bytes(&expected[..], &expected[..8192]).is_err());
        let mut changed = expected.clone();
        changed[8192] = b'b';
        assert!(verify_export_bytes(&changed[..], &expected).is_err());
    }
    #[test]
    fn pending_export_refuses_a_second_request_and_releases_on_drop() {
        let first = ExportLease::acquire().unwrap();
        assert!(ExportLease::acquire().is_err());
        drop(first);
        assert!(ExportLease::acquire().is_ok());
    }
    #[test]
    fn renamed_exports_cannot_enter_nested_git_folders() {
        let root = TestRoot::new();
        let protected = root.0.join("protected");
        fs::create_dir(&protected).unwrap();
        for name in ["checkout", "linked", "bare"] {
            let repo = root.0.join(name);
            let nested = repo.join("nested");
            fs::create_dir_all(&nested).unwrap();
            match name {
                "linked" => fs::write(repo.join(".git"), b"gitdir: ../synthetic").unwrap(),
                "checkout" => fs::create_dir(repo.join(".git")).unwrap(),
                _ => {
                    fs::write(repo.join("HEAD"), b"ref: refs/heads/main").unwrap();
                    fs::create_dir(repo.join("objects")).unwrap();
                    fs::create_dir(repo.join("refs")).unwrap();
                }
            }
            let file = nested.join("renamed.json");
            let error = write_selected_export(&file, full_data().as_bytes(), &protected).unwrap_err();
            assert!(error.contains("Git repository"));
            assert!(!file.exists());
        }
    }

    #[test]
    fn exact_bytes_saved_once_without_overwriting_or_touching_app_data() {
        let root = TestRoot::new();
        let protected = root.0.join("protected");
        let destination_dir = root.0.join("export");
        fs::create_dir(&protected).unwrap();
        fs::create_dir(&destination_dir).unwrap();
        let file = destination_dir.join("planner.json");
        let payload = full_data();
        assert_eq!(
            write_selected_export(&file, payload.as_bytes(), &protected).unwrap(),
            payload.len()
        );
        assert_eq!(fs::read(&file).unwrap(), payload.as_bytes());
        assert!(write_selected_export(&file, b"other", &protected).is_err());
        assert_eq!(fs::read(&file).unwrap(), payload.as_bytes());
        let forbidden = protected.join("protected.json");
        assert!(write_selected_export(&forbidden, payload.as_bytes(), &protected).is_err());
        assert!(!forbidden.exists());
    }
}
