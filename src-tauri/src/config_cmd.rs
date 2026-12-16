//! Réglages de Lumen OS dans un fichier JSON du dossier de configuration de l'appli.

use std::path::PathBuf;
use tauri::Manager;

const MAX: usize = 4 * 1024 * 1024;

fn file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("config.json"))
}

/// Contenu du fichier, ou None s'il n'existe pas encore.
#[tauri::command]
pub fn config_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    match std::fs::read_to_string(file(&app)?) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Écrit d'abord un fichier temporaire puis le renomme : une coupure ne laisse jamais un fichier à moitié écrit.
#[tauri::command]
pub fn config_write(app: tauri::AppHandle, data: String) -> Result<(), String> {
    if data.len() > MAX { return Err("réglages trop volumineux".into()); }
    serde_json::from_str::<serde_json::Value>(&data).map_err(|e| e.to_string())?;
    let f = file(&app)?;
    if let Some(d) = f.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())?; }
    let tmp = f.with_extension("json.tmp");
    std::fs::write(&tmp, data).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &f).map_err(|e| e.to_string())
}
