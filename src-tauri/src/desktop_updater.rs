use serde_json::json;
use tauri::{AppHandle, Window};

const PRIVATE_UPDATE_MESSAGE: &str = "In-app updates are disabled for private development. Install a locally verified build manually; do not put repository credentials in this application.";

fn main_window(window: &Window) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Unsupported window.".into())
    }
}

fn private_update_status(current_version: &str) -> String {
    json!({
        "configured": false,
        "available": false,
        "currentVersion": current_version,
        "message": PRIVATE_UPDATE_MESSAGE,
    })
    .to_string()
}

fn reject_private_update() -> Result<(), String> {
    Err(PRIVATE_UPDATE_MESSAGE.into())
}

// Keep the existing IPC names so stale frontend callers fail closed. These
// commands do not read signing configuration, contact a server, or start a process.
#[tauri::command]
pub async fn desktop_update_check(window: Window, app: AppHandle) -> Result<String, String> {
    main_window(&window)?;
    Ok(private_update_status(
        &app.package_info().version.to_string(),
    ))
}

#[tauri::command]
pub async fn desktop_update_install(
    window: Window,
    serialized: String,
    timestamp: String,
    session: u64,
) -> Result<(), String> {
    main_window(&window)?;
    let _ = (serialized, timestamp, session);
    reject_private_update()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_status_never_advertises_an_update() {
        let status: serde_json::Value =
            serde_json::from_str(&private_update_status("1.2.0")).unwrap();
        assert_eq!(status["configured"], false);
        assert_eq!(status["available"], false);
        assert_eq!(status["currentVersion"], "1.2.0");
    }

    #[test]
    fn installation_is_always_rejected() {
        assert_eq!(reject_private_update(), Err(PRIVATE_UPDATE_MESSAGE.into()));
    }
}
