//! Optional additional copies. Only the native folder chooser grants a destination.
//! Preference and marker files never contain tasks, passwords or encryption keys.
use super::*;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const REFUSED: &str = "Choose an available private folder outside Git and managed storage.";
const FAILED: &str = "Extra backup failed. Check the folder and available space.";

fn settings_file(paths: &DesktopStoragePaths) -> PathBuf {
    paths.data_dir.join("planner-backup-settings.json")
}

fn location(paths: &DesktopStoragePaths, folder: &Path) -> Result<PathBuf, String> {
    require_private_directory(folder)?;
    let meta = fs::symlink_metadata(folder).map_err(|_| REFUSED)?;
    // Windows cloud folders may have a placeholder attribute. Reject actual
    // symlinks and junctions rather than rejecting all cloud placeholders.
    if !meta.is_dir() || meta.file_type().is_symlink() || fs::read_link(folder).is_ok() {
        return Err(REFUSED.into());
    }
    let real = fs::canonicalize(folder).map_err(|_| REFUSED)?;
    #[cfg(windows)]
    if !matches!(real.components().next(), Some(std::path::Component::Prefix(p))
        if matches!(p.kind(), std::path::Prefix::VerbatimDisk(_) | std::path::Prefix::Disk(_)))
    {
        return Err(REFUSED.into());
    }
    let root = fs::canonicalize(paths.data_dir.parent().ok_or(REFUSED)?).map_err(|_| REFUSED)?;
    if real.starts_with(&root) || root.starts_with(&real) {
        return Err(REFUSED.into());
    }
    Ok(real)
}

fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

fn check_envelope(value: &Value) -> bool {
    value.as_object().is_some_and(|fields| fields.len() == 5)
        && value["format"] == "bsp-planner-encrypted"
        && value["version"] == 1
        && value["salt"].as_str().is_some_and(|s| s.len() == 24)
        && value["iv"].as_str().is_some_and(|s| s.len() == 16)
        && value["body"].as_str().is_some_and(|s| !s.is_empty())
}

fn load(paths: &DesktopStoragePaths) -> Result<Value, String> {
    let Some(bytes) = read_optional(&settings_file(paths))? else {
        return Ok(Value::Null);
    };
    if bytes.len() > 32768 {
        return Err(FAILED.into());
    }
    let cfg: Value = serde_json::from_slice(&bytes).map_err(|_| FAILED)?;
    if cfg["backupVersion"] != 1
        || !cfg["id"].as_str().is_some_and(valid_id)
        || !cfg["directory"].is_string()
        || !cfg["oneDrive"].is_boolean()
        || !cfg["encrypted"].is_boolean()
        || cfg.get("proof").is_none()
        || (if cfg["encrypted"] == true {
            !check_envelope(&cfg["proof"])
        } else {
            !cfg["proof"].is_null()
        })
    {
        return Err(FAILED.into());
    }
    Ok(cfg)
}

fn public_settings(cfg: &Value) -> Value {
    if cfg.is_null() {
        return Value::Null;
    }
    json!({"id":cfg["id"], "oneDrive":cfg["oneDrive"], "proof":cfg["proof"], "last":cfg["last"]})
}

fn marker(folder: &Path, id: &str) -> PathBuf {
    folder.join(format!("planner-backup-{id}.marker"))
}

fn configure(
    paths: &DesktopStoragePaths,
    folder: &Path,
    id: &str,
    one_drive: bool,
    proof: Option<Value>,
) -> Result<Value, String> {
    if !valid_id(id)
        || proof
            .as_ref()
            .is_some_and(|p| !check_envelope(p) || p.to_string().len() > 1024)
    {
        return Err(FAILED.into());
    }
    let real = location(paths, folder)?;
    let cfg = json!({"backupVersion":1,"id":id,"directory":real.to_str().ok_or(REFUSED)?,
        "oneDrive":one_drive,"encrypted":proof.is_some(),"proof":proof,"last":null});
    let raw = cfg.to_string();
    if raw.len() > 32768 {
        return Err(FAILED.into());
    }
    write_new_synced(&marker(&real, id), id.as_bytes()).map_err(|_| FAILED)?;
    write_auxiliary(&settings_file(paths), raw.as_bytes()).map_err(|_| FAILED)?;
    Ok(public_settings(&cfg))
}

// OneDrive files may have a reparse attribute even when available locally.
// Reject links, compare exactly the expected bytes and refuse any trailing data.
fn matches_copy(path: &Path, expected: &[u8]) -> Result<bool, String> {
    use std::io::Read;
    let meta = fs::symlink_metadata(path).map_err(|_| FAILED)?;
    if !meta.is_file()
        || meta.file_type().is_symlink()
        || fs::read_link(path).is_ok()
        || meta.len() != expected.len() as u64
    {
        return Ok(false);
    }
    let mut file = File::open(path).map_err(|_| FAILED)?;
    let mut buffer = [0u8; 8192];
    for chunk in expected.chunks(buffer.len()) {
        let slice = &mut buffer[..chunk.len()];
        file.read_exact(slice).map_err(|_| FAILED)?;
        if slice != chunk {
            return Ok(false);
        }
    }
    Ok(file.read(&mut buffer[..1]).map_err(|_| FAILED)? == 0)
}

fn copy_snapshot(
    paths: &DesktopStoragePaths,
    id: &str,
    day: &str,
    sealed: Option<&str>,
) -> Result<Value, String> {
    let mut cfg = load(paths)?;
    if !valid_id(id)
        || cfg["id"] != id
        || !local_day_is_valid(day)
        || cfg["encrypted"] != sealed.is_some()
    {
        return Err(FAILED.into());
    }
    let folder = Path::new(cfg["directory"].as_str().ok_or(FAILED)?);
    let real = location(paths, folder)?;
    if real != folder || !matches_copy(&marker(&real, id), id.as_bytes())? {
        return Err(REFUSED.into());
    }
    let plain;
    let data = match sealed {
        Some(text) => {
            validate_size(text.len() as u64)?;
            let encrypted: Value = serde_json::from_str(text).map_err(|_| FAILED)?;
            if !check_envelope(&encrypted) || encrypted["salt"] != cfg["proof"]["salt"] {
                return Err(FAILED.into());
            }
            text
        }
        None => {
            plain = read_text(&paths.primary)?;
            validate_planner_json(&plain)?;
            &plain
        }
    };
    let file = real.join(format!("planner-backup-{day}-{}.json", nanos()));
    write_new_synced(&file, data.as_bytes()).map_err(|_| FAILED)?;
    if !matches_copy(&file, data.as_bytes())? {
        return Err(FAILED.into());
    }
    cfg["last"] = json!(day);
    write_auxiliary(&settings_file(paths), cfg.to_string().as_bytes()).map_err(|_| FAILED)?;
    Ok(public_settings(&cfg))
}

#[tauri::command]
pub fn backup_settings(
    state: State<'_, DesktopStorageState>,
    session: u64,
) -> Result<Value, String> {
    let _guard = state.lock_writer(session)?;
    Ok(public_settings(&load(&state.paths)?))
}

#[tauri::command]
pub async fn backup_choose(
    app: AppHandle,
    state: State<'_, DesktopStorageState>,
    session: u64,
    id: String,
    one_drive: bool,
    proof: Option<Value>,
) -> Result<Value, String> {
    drop(state.lock_writer(session)?);
    let window = app.get_webview_window("main").ok_or(REFUSED)?;
    let title = if one_drive {
        "Select your private local OneDrive backup folder"
    } else {
        "Select a private backup folder"
    };
    let Some(path) = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title(title)
        .blocking_pick_folder()
    else {
        return Ok(Value::Null);
    };
    let folder = path.into_path().map_err(|_| REFUSED)?;
    let _guard = state.lock_writer(session)?;
    configure(&state.paths, &folder, &id, one_drive, proof)
}

#[tauri::command]
pub fn backup_disable(state: State<'_, DesktopStorageState>, session: u64) -> Result<(), String> {
    let _guard = state.lock_writer(session)?;
    remove_if_exists(&settings_file(&state.paths)).map_err(|_| FAILED.to_string())
}

#[tauri::command]
pub fn backup_write(
    state: State<'_, DesktopStorageState>,
    session: u64,
    id: String,
    day: String,
    sealed: Option<String>,
) -> Result<Value, String> {
    let _guard = state.lock_writer(session)?;
    copy_snapshot(&state.paths, &id, &day, sealed.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;
    const ID: &str = "abababababababababababababababab";
    const DAY: &str = "2027-01-01";
    struct Fixture(PathBuf);
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn setup() -> (Fixture, DesktopStoragePaths, PathBuf) {
        let temp = Fixture(std::env::temp_dir().join(format!(
            "planner-copy-{}-{}",
            process::id(),
            nanos()
        )));
        let folder = temp.0.join("choice");
        fs::create_dir_all(&folder).unwrap();
        let paths = DesktopStoragePaths::new(temp.0.join("local"));
        paths.ensure_directories().unwrap();
        (temp, paths, folder)
    }
    #[test]
    fn local_default_and_explicit_snapshots_keep_settings_out_of_data() {
        let (_temp, paths, folder) = setup();
        let data = r#"{"version":2,"projects":[],"tasks":[],"buckets":[],"templates":[],"templateDefinitions":[]}"#;
        write_primary(&paths, data, DAY, true).unwrap();
        assert!(load(&paths).unwrap().is_null());
        assert!(copy_snapshot(&paths, ID, DAY, None).is_err());
        assert!(configure(&paths, &paths.backup_dir, ID, false, None).is_err());
        let status = configure(&paths, &folder, ID, true, None).unwrap();
        assert!(status.get("directory").is_none());
        assert_eq!(copy_snapshot(&paths, ID, DAY, None).unwrap()["last"], DAY);
        copy_snapshot(&paths, ID, DAY, None).unwrap();
        let copies: Vec<_> = fs::read_dir(&folder)
            .unwrap()
            .flatten()
            .filter(|p| p.path().extension().unwrap() == "json")
            .collect();
        assert_eq!(copies.len(), 2);
        for entry in copies {
            assert_eq!(read_text(&entry.path()).unwrap(), data);
        }
        fs::create_dir(folder.join(".git")).unwrap();
        assert!(copy_snapshot(&paths, ID, DAY, None).is_err());
        assert_eq!(read_text(&paths.primary).unwrap(), data);
    }
    #[test]
    fn stale_folder_missing_marker_and_plaintext_downgrade_are_refused() {
        let (_temp, paths, folder) = setup();
        let envelope = json!({"format":"bsp-planner-encrypted","version":1,"iv":"a".repeat(16),"salt":"b".repeat(24),"body":"sample"});
        configure(&paths, &folder, ID, false, Some(envelope.clone())).unwrap();
        assert!(copy_snapshot(&paths, ID, DAY, None).is_err());
        assert!(copy_snapshot(&paths, ID, DAY, Some("{}")).is_err());
        let sealed = envelope.to_string();
        copy_snapshot(&paths, ID, DAY, Some(&sealed)).unwrap();
        fs::write(marker(&folder, ID), "f".repeat(32)).unwrap();
        assert!(copy_snapshot(&paths, ID, DAY, Some(&sealed)).is_err());
        fs::remove_file(marker(&folder, ID)).unwrap();
        assert!(copy_snapshot(&paths, ID, DAY, Some(&sealed)).is_err());
        remove_if_exists(&settings_file(&paths)).unwrap();
        assert!(copy_snapshot(&paths, ID, DAY, Some(&sealed)).is_err());
    }
}
