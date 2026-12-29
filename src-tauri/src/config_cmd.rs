//! Réglages de Lumen OS dans un fichier JSON du dossier de configuration de l'appli.

use crate::sur::{ecrire, lire_json, Lu};
use std::path::PathBuf;
use tauri::Manager;

const MAX: usize = 64 * 1024 * 1024;
static TOUR: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("config.json"))
}

/// Contenu du fichier, ou None s'il n'existe pas encore. Abîmé, il est mis de côté et le dernier état lisible revient.
#[tauri::command]
pub fn config_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    match lire_json::<serde_json::Map<String, serde_json::Value>>(&file(&app)?) {
        Lu::Bon(v) | Lu::Abime(Some(v)) => serde_json::to_string(&v).map(Some).map_err(|e| e.to_string()),
        Lu::Rien | Lu::Abime(None) => Ok(None),
        Lu::Illisible(e) => Err(e),
    }
}

/// Remplace les réglages d'un seul coup : une coupure ne laisse jamais un fichier à moitié écrit.
#[tauri::command]
pub async fn config_write(app: tauri::AppHandle, data: String) -> Result<(), String> {
    if data.len() > MAX { return Err("réglages trop volumineux".into()); }
    serde_json::from_str::<serde_json::Value>(&data).map_err(|e| e.to_string())?;
    let f = file(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        // Une écriture à la fois ; l’interface attend la fin de l’une avant de demander la suivante.
        let _g = TOUR.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(d) = f.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())?; }
        ecrire(&f, data.as_bytes(), Some(0o600)).map_err(|e| crate::files_cmd::io_text(&e))
    }).await.map_err(|e| e.to_string())?
}
