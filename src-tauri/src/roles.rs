//! Nom donné à chaque fenêtre de Lumen OS auprès du serveur X (WM_WINDOW_ROLE : « main », « fond », « web1 »…),
//! pour les reconnaître parmi toutes les fenêtres ; et reprise après un plantage de la vue web.

/// Donne son rôle à une fenêtre.
pub fn donner(w: &tauri::Window, role: &str) {
    #[cfg(target_os = "linux")]
    {
        let (w2, role) = (w.clone(), role.to_string());
        let _ = w.run_on_main_thread(move || { use gtk::prelude::*; if let Ok(g) = w2.gtk_window() { g.set_role(&role); } });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (w, role);
}

/// La page qui dessine le bureau s'est arrêtée (mémoire pleine, défaut du moteur web) : on la recharge aussitôt.
/// Elle revient verrouillée, et rouvre ses fenêtres ; les autres applis n'ont pas bougé. Au-delà de trois fois par
/// minute, on quitte : lumen-os-session relance alors toute l'appli dans des conditions plus sûres.
#[cfg(target_os = "linux")]
pub fn surveiller(w: &tauri::WebviewWindow) {
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    static ARRETS: Mutex<Vec<Instant>> = Mutex::new(Vec::new());
    let app = tauri::Manager::app_handle(w).clone();
    let _ = w.with_webview(move |v| {
        use webkit2gtk::WebViewExt;
        v.inner().connect_web_process_terminated(move |v, _| {
            let n = { let mut a = ARRETS.lock().unwrap_or_else(|e| e.into_inner()); a.retain(|t| t.elapsed() < Duration::from_secs(60)); a.push(Instant::now()); a.len() };
            eprintln!("lumen-os : la page du bureau s'est arrêtée ({n})");
            crate::lock_cmd::engage(&app);
            RELANCE.store(true, std::sync::atomic::Ordering::SeqCst);
            if n > 3 { std::process::exit(70); }
            v.reload();
        });
    });
}

/// Lumen OS vient de repartir après un arrêt inattendu (page rechargée, ou appli relancée par lumen-os-session).
static RELANCE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// Vrai une seule fois après une reprise : l'interface l'explique à la personne.
pub fn reprise() -> bool {
    use std::sync::atomic::{AtomicBool, Ordering};
    static ENV: AtomicBool = AtomicBool::new(true);
    let env = ENV.swap(false, Ordering::SeqCst) && std::env::var("LUMEN_REPRISE").is_ok_and(|v| v == "1");
    RELANCE.swap(false, Ordering::SeqCst) || env
}
