//! Accessibilité dans la session Lumen OS (Linux) : lecteur d'écran Orca, qui lit l'interface de Lumen
//! (exposée par le moteur web) et celle des autres applis. Ailleurs, le système a son propre lecteur d'écran.

use std::process::{Command, Stdio};

/// État du lecteur d'écran : None s'il n'est pas disponible ici (hors session Linux, Orca absent).
#[tauri::command]
pub fn screen_reader(on: Option<bool>) -> Result<Option<bool>, String> {
    #[cfg(target_os = "linux")]
    {
        if !std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") || crate::exe_cmd::which("orca").is_none() { return Ok(None); }
        let running = || Command::new("pgrep").args(["-u", &uid(), "-x", "orca"]).stdout(Stdio::null()).status().is_ok_and(|s| s.success());
        match on {
            Some(true) if !running() => {
                let mut c = Command::new("orca");
                c.arg("--replace").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
                let mut child = c.spawn().map_err(|e| format!("lancement d’Orca impossible ({e})"))?;
                std::thread::spawn(move || { let _ = child.wait(); });
                Ok(Some(true))
            }
            Some(false) => {
                let _ = Command::new("pkill").args(["-u", &uid(), "-x", "orca"]).status();
                Ok(Some(false))
            }
            _ => Ok(Some(running())),
        }
    }
    #[cfg(not(target_os = "linux"))]
    { let _ = on; Ok(None) }
}

#[cfg(target_os = "linux")]
fn uid() -> String { unsafe { libc::getuid() }.to_string() }
