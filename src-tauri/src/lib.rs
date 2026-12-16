mod trash_cmd;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![trash_cmd::move_to_trash])
        .run(tauri::generate_context!())
        .expect("impossible de démarrer Lumen OS");
}
