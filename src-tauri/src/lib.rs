mod a11y_cmd;
#[cfg(target_os = "linux")]
mod bt_agent;
mod admin_cmd;
mod apps_cmd;
mod av_cmd;
mod assistant;
mod confid;
mod config_cmd;
mod audio_cmd;
mod backup_cmd;
mod chiffre;
mod contenu;
mod ctl_cmd;
mod diagnostic;
mod drives_cmd;
mod ecrans;
mod capteurs;
mod enregistrement;
#[cfg(all(test, target_os = "linux"))]
mod essai_coupure;
mod exe_cmd;
mod installer;
mod files_cmd;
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
mod telephone;
mod sysinfo_cmd;
mod trash_cmd;
mod versions;
mod bloqueur;
mod vpn_cmd;
mod web_cmd;
mod affichage;
mod apparence;
mod bureau_x;
mod defaut_cmd;
mod frappe;
mod lecture;
mod niveaux;
mod materiel_cmd;
mod pilotes_cmd;
mod navigateurs;
mod pointeur;
mod presse;
mod protege;
mod retrait;
mod roles;
mod sur;
mod systeme;
mod xwin_cmd;
mod zone_cmd;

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
    if let Some(code) = defaut_cmd::client().or_else(maj_cmd::client).or_else(protege::client) { std::process::exit(code); }
    if let Some(l) = locale_utf8() {
        // Avant tout thread : vaut pour les programmes lancés par Lumen (Terminal, applis, .exe).
        std::env::set_var("LANG", l);
        std::env::remove_var("LC_ALL");
        std::env::remove_var("LC_CTYPE");
    }
    // Session Lumen OS : Lumen a son propre zoom ; l'échelle réglée pour les autres applis ne s'y ajoute pas.
    let session = std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1");
    if session { std::env::set_var("GDK_SCALE", "1"); }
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
        .manage(files_cmd::Copies::default())
        .manage(av_cmd::Av::default())
        .manage(sysinfo_cmd::SysState::default())
        .manage(pty_cmd::PtyState::default())
        .manage(apps_cmd::AppsState::default())
        .manage(web_cmd::WebState::default())
        .manage(coffre::Etat::default())
        .setup(move |app| {
            // Le raccourci peut être déjà pris par une autre appli : Lumen OS démarre quand même.
            // Dans la session, c'est bureau_x.rs qui réserve cette touche, avec les autres raccourcis : elle peut y être changée.
            if !session { let _ = app.global_shortcut().register(summon); }
            confid::ouvrir(app.handle());
            notif_srv::start(app.handle());
            zone_cmd::start(app.handle());
            sites::demarrer(app.handle());
            ecrans::start(app.handle());
            #[cfg(target_os = "linux")]
            if session {
                // GTK l'a lue : les applis lancées ensuite ne doivent pas en hériter.
                std::env::remove_var("GDK_SCALE");
                apparence::independant();
            }
            if let Some(w) = app.get_webview_window("main") {
                roles::donner(&w.as_ref().window(), "main");
                #[cfg(target_os = "linux")]
                roles::surveiller(&w);
                // Session Lumen OS : la fenêtre couvre l'écran sans être « plein écran » (voir xwin_cmd::x::ajuster).
                if session {
                    let _ = w.set_decorations(false);
                    if let Ok(Some(m)) = w.primary_monitor() {
                        let _ = w.set_position(*m.position());
                        let _ = w.set_size(tauri::PhysicalSize::new(m.size().width, m.size().height + 1));
                    }
                // Lancé avec une autre session (--shell) : plein écran sans bordure, comme un vrai bureau.
                } else if std::env::args().any(|a| a == "--shell") {
                    let _ = w.set_decorations(false);
                    let _ = w.set_fullscreen(true);
                }
            }
            bureau_x::start(app.handle());
            // Ce qu'une coupure de courant a pu laisser à moitié copié la dernière fois.
            let p = app.path();
            let dossiers: Vec<_> = [p.home_dir(), p.document_dir(), p.desktop_dir(), p.picture_dir(), p.download_dir(), p.audio_dir(), p.video_dir()].into_iter().flatten().collect();
            std::thread::spawn(move || dossiers.iter().for_each(|d| sur::nettoyer(d)));
            if session { defaut_cmd::ecouter(app.handle()); std::thread::spawn(navigateurs::preparer_tous); }
            // Relancé après un arrêt : verrouillé tout de suite, sans attendre que l'interface soit prête.
            if session && std::env::var("LUMEN_REPRISE").is_ok_and(|v| v == "1") && lock_cmd::account_mode() { lock_cmd::engage(app.handle()); }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            trash_cmd::move_to_trash,
            trash_cmd::fs_remove_definitif,
            trash_cmd::trash_can_list,
            trash_cmd::trash_list,
            trash_cmd::trash_restore,
            trash_cmd::trash_purge,
            trash_cmd::trash_empty,
            drives_cmd::drives,
            drives_cmd::drive_mount,
            drives_cmd::drive_eject, drives_cmd::drive_format, partages_cmd::tel_ouvrir, partages_cmd::tel_fermer,
            capteurs::cameras, capteurs::camera_debut, capteurs::camera_image, capteurs::camera_fin, capteurs::dictee_debut, capteurs::dictee_niveau, capteurs::dictee_fin, capteurs::micro_essai, diagnostic::test_materiel, diagnostic::test_veille,
            files_cmd::dir_details,
            systeme::systeme_lister, systeme::systeme_voir, systeme::systeme_lire,
            files_cmd::fs_write, files_cmd::fs_transfer, files_cmd::fs_transfer_stop, files_cmd::fs_mesure,
            niveaux::niveau_touche, frappe::clavier_zone, frappe::clavier_texte, frappe::clavier_touche, frappe::coller_dans,
            presse::presse_fichiers, presse::presse_vider, presse::presse_secret, presse::presse_suivre,
            backup_cmd::backup_create,
            enregistrement::enregistrer_debut, enregistrement::enregistrer_fin, contenu::contenu_indexer, contenu::contenu_chercher, materiel_cmd::energie_get, materiel_cmd::energie_set, materiel_cmd::disques_sante, materiel_cmd::micrologiciels, materiel_cmd::micrologiciel_maj, pilotes_cmd::pilotes_etat, pilotes_cmd::pilotes_action, backup_cmd::backup_chiffree, backup_cmd::backup_mot_de_passe, backup_cmd::backup_settings,
            backup_cmd::backup_restore,
            audio_cmd::audio_devices,
            audio_cmd::audio_busy,
            audio_cmd::audio_select,
            audio_cmd::mic_set, audio_cmd::sons_applis, audio_cmd::son_appli,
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
            web_cmd::web_lien,
            zone_cmd::zone_liste,
            zone_cmd::zone_activer,
            zone_cmd::zone_menu,
            zone_cmd::zone_choisir,
            notif_srv::notif_clic,
            versions::versions_regler, versions::versions_etat, versions::versions_liste, versions::versions_lire, versions::versions_texte, versions::versions_revenir, versions::versions_copie, versions::versions_disparus, versions::versions_oublier,
            assistant::assistant_etat, assistant::assistant_telecharger, assistant::assistant_suspendre, assistant::assistant_supprimer, assistant::assistant_demander, assistant::assistant_cartes, assistant::assistant_comparer, assistant::assistant_taire,
            confid::confid_regler, confid::confid_etat, confid::confid_effacer, confid::confid_couper, confid::confid_proteger,
            telephone::phone_start, telephone::phone_stop, telephone::phone_ip, telephone::phone_file, telephone::phone_text,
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
            apps_cmd::app_icons, apps_cmd::autostart_liste, apps_cmd::autostart_lancer, retrait::appli_origine, retrait::appli_retirer,
            config_cmd::config_read,
            config_cmd::config_write,
            ctl_cmd::volume_get,
            ctl_cmd::volume_set,
            ctl_cmd::radios,
            ctl_cmd::wifi_set,
            ctl_cmd::wifi_scan,
            ctl_cmd::wifi_connect,
            ctl_cmd::wifi_disconnect, ctl_cmd::wifi_connus, ctl_cmd::wifi_oublier, ctl_cmd::liens, ctl_cmd::changer_compte,
            ctl_cmd::bluetooth_set,
            ctl_cmd::session_info,
            ctl_cmd::reprise,
            ctl_cmd::power,
            ctl_cmd::open_path,
            ctl_cmd::install_system,
            exe_cmd::exe_support,
            exe_cmd::exe_run, exe_cmd::exe_support_set,
            exe_cmd::exe_tool,
            installer::paquet_lire,
            installer::paquet_installer,
            maj_cmd::updates_check,
            maj_cmd::updates_install,
            store_cmd::store_status,
            store_cmd::store_search,
            store_cmd::store_installed,
            store_cmd::store_install,
            store_cmd::store_remove,
            store_cmd::store_launch,
            store_cmd::store_site,
            xwin_cmd::ext_windows,
            xwin_cmd::ext_window_action,
            xwin_cmd::ext_place,
            xwin_cmd::ext_desk,
            xwin_cmd::bureaux_get,
            xwin_cmd::bureaux_set,
            xwin_cmd::lumen_devant,
            lecture::media_touche,
            pointeur::pointeur_set,
            bureau_x::raccourcis_set,
            defaut_cmd::defauts_get,
            defaut_cmd::defaut_set,
            defaut_cmd::ouvrir_avec_liste,
            defaut_cmd::ouvrir_avec,
            defaut_cmd::web_defaut_ouvre,
            defaut_cmd::rapatrier,
            apparence::apparence_set,
            apparence::zoom_conseille,
            xwin_cmd::screen_capture, xwin_cmd::loupe_image,
            xwin_cmd::idle_ms,
            lock_cmd::lock_info,
            lock_cmd::lock_engage,
            lock_cmd::lock_unlock,
            a11y_cmd::screen_reader,
            hw_cmd::brightness_get,
            hw_cmd::brightness_set,
            hw_cmd::bt_list,
            hw_cmd::bt_scan,
            hw_cmd::bt_action,
            hw_cmd::bt_pair,
            hw_cmd::bt_reponse,
            hw_cmd::displays,
            hw_cmd::display_set,
            affichage::ecrans_suivre,
            affichage::ecran_choisir,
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
        // Dans la session, fermer la fenêtre du bureau fermerait tout : seul « Fermer la session » le fait.
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                if w.label() == "main" && std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") { api.prevent_close(); }
            }
        })
        .run(tauri::generate_context!())
        .expect("impossible de démarrer Lumen OS");
}
