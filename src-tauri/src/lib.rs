mod a11y_cmd;
mod admin_cmd;
mod apps_cmd;
mod av_cmd;
mod config_cmd;
mod audio_cmd;
mod backup_cmd;
mod ctl_cmd;
mod drives_cmd;
mod ecrans;
mod exe_cmd;
mod files_cmd;
mod habillage;
mod hw_cmd;
mod lock_cmd;
mod maj_cmd;
mod notif_srv;
mod pty_cmd;
mod region_cmd;
mod coffre;
mod media_srv;
mod partages_cmd;
mod retour_cmd;
mod scan_cmd;
mod secu_cmd;
mod sites;
mod store_cmd;
mod sysinfo_cmd;
mod trash_cmd;
mod bloqueur;
mod vpn_cmd;
mod web_cmd;
mod xwin_cmd;

use tauri::Manager;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// Locale UTF-8 à donner aux programmes lancés quand la session n'en a pas : sans elle, le Terminal
/// et les applis lancées depuis Lumen affichent « ?? » ou « Ã© » à la place des accents.
pub(crate) fn locale_utf8() -> Option<&'static str> {
    if cfg!(windows) {
        return None;
    }
    let utf8 = ["LC_ALL", "LC_CTYPE", "LANG"].iter().find_map(|k| std::env::var(k).ok().filter(|v| !v.is_empty()));
    match utf8 {
        Some(v) if v.to_ascii_lowercase().replace('-', "").contains("utf8") => None,
        _ if cfg!(target_os = "macos") => Some("fr_FR.UTF-8"),
        _ => Some("C.UTF-8"),
    }
}

pub fn run() {
    if let Some(l) = locale_utf8() {
        // Avant tout thread : vaut pour les programmes lancés par Lumen (Terminal, applis, .exe).
        std::env::set_var("LANG", l);
        std::env::remove_var("LC_ALL");
        std::env::remove_var("LC_CTYPE");
    }
    // Raccourci global : Ctrl + Alt + Espace ramène Lumen OS au premier plan, même depuis une autre appli.
    let summon = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space);
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().args(["--shell"]).build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, sc, ev| {
                    if sc == &summon && ev.state() == ShortcutState::Pressed {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                            let _ = tauri::Emitter::emit(&w, "lumen:summon", ());
                        }
                    }
                })
                .build(),
        )
        .manage(av_cmd::Av::default())
        .manage(sysinfo_cmd::SysState::default())
        .manage(pty_cmd::PtyState::default())
        .manage(apps_cmd::AppsState::default())
        .manage(web_cmd::WebState::default())
        .manage(coffre::Etat::default())
        .setup(move |app| {
            // Le raccourci peut être déjà pris par une autre appli : Lumen OS démarre quand même.
            let _ = app.global_shortcut().register(summon);
            notif_srv::start(app.handle());
            sites::demarrer(app.handle());
            ecrans::start(app.handle());
            // Lancé avec la session (--shell) : plein écran sans bordure, comme un vrai bureau.
            if std::env::args().any(|a| a == "--shell") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.set_decorations(false);
                    let _ = w.set_fullscreen(true);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            trash_cmd::move_to_trash,
            trash_cmd::trash_can_list,
            trash_cmd::trash_list,
            trash_cmd::trash_restore,
            trash_cmd::trash_purge,
            trash_cmd::trash_empty,
            drives_cmd::drives,
            drives_cmd::drive_mount,
            drives_cmd::drive_eject,
            files_cmd::dir_details,
            files_cmd::fs_transfer,
            backup_cmd::backup_create,
            backup_cmd::backup_settings,
            backup_cmd::backup_restore,
            audio_cmd::audio_devices,
            audio_cmd::audio_busy,
            audio_cmd::audio_select,
            audio_cmd::mic_set,
            region_cmd::region_get,
            region_cmd::keyboard_set,
            region_cmd::system_region_set,
            admin_cmd::admin_info,
            admin_cmd::admin_do,
            admin_cmd::admin_services,
            admin_cmd::admin_storage,
            admin_cmd::admin_journal,
            admin_cmd::password_change,
            vpn_cmd::vpn_list,
            vpn_cmd::vpn_import,
            vpn_cmd::vpn_set,
            vpn_cmd::vpn_remove,
            scan_cmd::scan_list,
            scan_cmd::scan_options,
            scan_cmd::scan_run,
            scan_cmd::scan_page,
            scan_cmd::scan_stop,
            partages_cmd::share_connect,
            partages_cmd::share_disconnect,
            partages_cmd::share_discover,
            partages_cmd::share_remove,
            coffre::vault_status,
            coffre::vault_create,
            coffre::vault_open,
            coffre::vault_close,
            coffre::vault_list,
            coffre::vault_reveal,
            coffre::vault_save,
            coffre::vault_remove,
            coffre::vault_import,
            coffre::vault_export,
            web_cmd::web_menu_mdp,
            web_cmd::web_mdp,
            media_srv::media_open,
            media_srv::media_close,
            retour_cmd::rollback_info,
            retour_cmd::rollback_do,
            secu_cmd::protections,
            av_cmd::av_status,
            av_cmd::av_scan,
            av_cmd::av_cancel,
            av_cmd::av_isolate,
            av_cmd::av_restore,
            av_cmd::av_purge,
            av_cmd::av_watch,
            hw_cmd::screen_off,
            hw_cmd::night_set,
            sysinfo_cmd::system_info,
            sysinfo_cmd::kill_process,
            pty_cmd::pty_spawn,
            pty_cmd::pty_write,
            pty_cmd::pty_resize,
            pty_cmd::pty_kill,
            apps_cmd::list_apps,
            apps_cmd::launch_app,
            config_cmd::config_read,
            config_cmd::config_write,
            ctl_cmd::volume_get,
            ctl_cmd::volume_set,
            ctl_cmd::radios,
            ctl_cmd::wifi_set,
            ctl_cmd::wifi_scan,
            ctl_cmd::wifi_connect,
            ctl_cmd::wifi_disconnect,
            ctl_cmd::bluetooth_set,
            ctl_cmd::session_info,
            ctl_cmd::power,
            ctl_cmd::open_path,
            ctl_cmd::install_system,
            exe_cmd::exe_support,
            exe_cmd::exe_run,
            exe_cmd::exe_tool,
            maj_cmd::updates_check,
            maj_cmd::updates_install,
            store_cmd::store_status,
            store_cmd::store_search,
            store_cmd::store_installed,
            store_cmd::store_install,
            store_cmd::store_remove,
            store_cmd::store_launch,
            xwin_cmd::ext_windows,
            xwin_cmd::ext_window_action,
            xwin_cmd::screen_capture,
            xwin_cmd::idle_ms,
            lock_cmd::lock_info,
            lock_cmd::lock_engage,
            lock_cmd::lock_unlock,
            a11y_cmd::screen_reader,
            habillage::habiller,
            hw_cmd::brightness_get,
            hw_cmd::brightness_set,
            hw_cmd::bt_list,
            hw_cmd::bt_scan,
            hw_cmd::bt_action,
            hw_cmd::displays,
            hw_cmd::display_set,
            hw_cmd::printers,
            hw_cmd::printer_setup,
            web_cmd::web_open,
            web_cmd::web_go,
            web_cmd::web_action,
            web_cmd::web_chercher,
            web_cmd::web_hauteur,
            web_cmd::web_etat, web_cmd::web_liste, web_cmd::web_suggestions, web_cmd::web_reglage, web_cmd::web_menu_bouclier, web_cmd::web_menu_dev, web_cmd::web_appareil,
            web_cmd::web_favori,
            web_cmd::web_oublier,
            web_cmd::web_menu,
            web_cmd::web_menu_onglet,
            web_cmd::web_window,
            web_cmd::web_externe
        ])
        .run(tauri::generate_context!())
        .expect("impossible de démarrer Lumen OS");
}
