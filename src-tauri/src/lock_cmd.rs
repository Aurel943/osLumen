//! Verrouillage de l'écran dans la session Lumen OS (Linux).
//!
//! L'écran de verrouillage est dessiné par l'interface, mais c'est ici qu'il devient sûr :
//! - le mot de passe du compte est vérifié par PAM (comme à l'écran de connexion), pas par l'interface ;
//! - les fenêtres des autres applis sont réduites, et celles qui s'ouvrent pendant le verrouillage aussi ;
//! - Lumen OS passe au-dessus de tout et capture le clavier et la souris : aucune appli ni raccourci
//!   d'Openbox (Alt + Tab…) ne reçoit plus rien tant que l'écran n'est pas déverrouillé.
//!
//! Hors de la session Lumen OS (site, appli sous un autre bureau, Windows, macOS), le système garde son
//! propre verrouillage : ces commandes ne font rien et le code de Lumen reste seul juge.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LockInfo {
    /// Le mot de passe du compte est demandé pour déverrouiller (session Lumen OS installée, PAM disponible).
    pub account: bool,
    /// Identifiant du compte, affiché sous le champ du mot de passe.
    pub login: String,
    /// Nom complet choisi à la création du compte (vide s'il n'y en a pas).
    pub name: String,
}

static LOCKED: AtomicBool = AtomicBool::new(false);
/// Écran verrouillé en ce moment.
pub fn verrouille() -> bool { LOCKED.load(Ordering::SeqCst) }
/// Essais manqués d'affilée, et fin de l'attente imposée après trop d'essais.
static FAILS: AtomicU32 = AtomicU32::new(0);
static WAIT: Mutex<Option<Instant>> = Mutex::new(None);

/// Après tant d'essais manqués, on attend `PAUSE` avant d'accepter un nouvel essai.
pub const MAX_FAILS: u32 = 5;
pub const PAUSE: Duration = Duration::from_secs(30);

pub(crate) fn in_session() -> bool { std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") }

/// Mot de passe du compte exigé : session Lumen OS, hors mode essai (le compte de l'image ISO n'a pas de
/// mot de passe connu), et PAM utilisable.
pub fn account_mode() -> bool {
    #[cfg(target_os = "linux")]
    { in_session() && crate::ctl_cmd::live_installer().is_none() && pam::available() }
    #[cfg(not(target_os = "linux"))]
    { false }
}

/// Décompte des essais : Ok si un essai est permis maintenant, sinon le nombre de secondes à attendre.
pub fn may_try(now: Instant) -> Result<(), u64> {
    let mut w = WAIT.lock().unwrap_or_else(|e| e.into_inner());
    match *w {
        Some(t) if now < t => Err((t - now).as_secs().max(1)),
        Some(_) => { *w = None; Ok(()) }
        None => Ok(()),
    }
}

/// Note un essai : remet le compteur à zéro s'il est bon, impose une pause après `MAX_FAILS` échecs.
pub fn record(ok: bool, now: Instant) {
    if ok { FAILS.store(0, Ordering::SeqCst); return; }
    if FAILS.fetch_add(1, Ordering::SeqCst) + 1 >= MAX_FAILS {
        FAILS.store(0, Ordering::SeqCst);
        *WAIT.lock().unwrap_or_else(|e| e.into_inner()) = Some(now + PAUSE);
    }
}

#[tauri::command]
pub fn lock_info() -> LockInfo {
    LockInfo { account: account_mode(), login: login_name().unwrap_or_default(), name: crate::admin_cmd::my_name() }
}

/// Verrouille : fenêtres des autres applis réduites, Lumen OS au premier plan, clavier et souris capturés.
#[tauri::command]
pub fn lock_engage(app: tauri::AppHandle) {
    engage(&app);
}

pub fn engage(app: &tauri::AppHandle) {
    if !in_session() { return; }
    if LOCKED.swap(true, Ordering::SeqCst) { return; }
    crate::coffre::fermer(app);
    crate::enregistrement::arreter(app);
    crate::capteurs::arreter();
    crate::assistant::fermer();
    #[cfg(target_os = "linux")]
    guard::start(app.clone());
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}

/// Déverrouille. Avec le mot de passe du compte, il est vérifié ici et l'écran reste verrouillé s'il est faux :
/// l'interface ne peut pas lever le verrouillage seule. Sans (code de Lumen ou aucun code), l'interface a vérifié.
#[tauri::command]
pub async fn lock_unlock(app: tauri::AppHandle, password: Option<String>) -> Result<(), String> {
    if account_mode() {
        if let Err(s) = may_try(Instant::now()) { return Err(format!("Trop d’essais : patientez {s} s.")); }
        let pw = password.unwrap_or_default();
        let coffre = pw.clone();
        let ok = tauri::async_runtime::spawn_blocking(move || check_password(&pw)).await.map_err(|e| e.to_string())??;
        record(ok, Instant::now());
        if !ok {
            // Un petit délai, en plus de celui de PAM, freine les essais en série.
            tokio_sleep(Duration::from_millis(800)).await;
            return Err("Mot de passe incorrect.".into());
        }
        crate::coffre::compte_ouvert(&app, coffre);
    }
    release(&app);
    Ok(())
}

pub(crate) async fn tokio_sleep(d: Duration) { let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await; }

fn release(app: &tauri::AppHandle) {
    if !LOCKED.swap(false, Ordering::SeqCst) { return; }
    #[cfg(target_os = "linux")]
    guard::stop(app);
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}

/// Vérifie le mot de passe de l'utilisateur de la session. Err : PAM indisponible.
fn check_password(pw: &str) -> Result<bool, String> {
    #[cfg(target_os = "linux")]
    {
        let user = login_name().ok_or("compte introuvable")?;
        pam::authenticate(&pam::service(), &user, pw)
    }
    #[cfg(not(target_os = "linux"))]
    { let _ = pw; Err("non pris en charge sur ce système".into()) }
}

/// Identifiant du compte qui fait tourner Lumen OS (d'après le système, pas d'après l'environnement).
fn login_name() -> Option<String> {
    #[cfg(unix)]
    unsafe {
        let mut buf = vec![0 as libc::c_char; 4096];
        let mut pwd: libc::passwd = std::mem::zeroed();
        let mut out: *mut libc::passwd = std::ptr::null_mut();
        if libc::getpwuid_r(libc::getuid(), &mut pwd, buf.as_mut_ptr(), buf.len(), &mut out) == 0 && !out.is_null() {
            return Some(std::ffi::CStr::from_ptr(pwd.pw_name).to_string_lossy().into_owned());
        }
        None
    }
    #[cfg(not(unix))]
    { std::env::var("USERNAME").ok() }
}

// ---------------------------------------------------------------- PAM

/// PAM, chargé à l'exécution (libpam.so.0, toujours présente sur Debian et Ubuntu) : pas de dépendance de
/// compilation, et si elle manque, Lumen OS garde son code de verrouillage.
#[cfg(target_os = "linux")]
pub mod pam {
    use std::ffi::{c_char, c_int, c_void, CString};
    use std::sync::OnceLock;

    const PAM_SUCCESS: c_int = 0;
    const PAM_PROMPT_ECHO_OFF: c_int = 1;
    const PAM_PROMPT_ECHO_ON: c_int = 2;
    const PAM_BUF_ERR: c_int = 5;
    const PAM_CONV_ERR: c_int = 19;
    const PAM_NEW_AUTHTOK_REQD: c_int = 12;
    const PAM_TTY: c_int = 3;

    #[repr(C)]
    struct Message { style: c_int, msg: *const c_char }
    #[repr(C)]
    struct Response { resp: *mut c_char, retcode: c_int }
    type ConvFn = extern "C" fn(c_int, *mut *const Message, *mut *mut Response, *mut c_void) -> c_int;
    #[repr(C)]
    struct Conv { conv: ConvFn, data: *mut c_void }

    type Start = unsafe extern "C" fn(*const c_char, *const c_char, *const Conv, *mut *mut c_void) -> c_int;
    type Auth = unsafe extern "C" fn(*mut c_void, c_int) -> c_int;
    type End = unsafe extern "C" fn(*mut c_void, c_int) -> c_int;
    type SetItem = unsafe extern "C" fn(*mut c_void, c_int, *const c_void) -> c_int;

    struct Lib { start: Start, auth: Auth, acct: Auth, end: End, set_item: SetItem }
    // Les pointeurs de fonctions de la bibliothèque restent valables tant que Lumen OS tourne (jamais déchargée).
    unsafe impl Send for Lib {}
    unsafe impl Sync for Lib {}

    fn lib() -> Option<&'static Lib> {
        static L: OnceLock<Option<Lib>> = OnceLock::new();
        L.get_or_init(|| unsafe {
            let h = ["libpam.so.0", "libpam.so"].iter().map(|n| {
                let n = CString::new(*n).unwrap();
                libc::dlopen(n.as_ptr(), libc::RTLD_NOW | libc::RTLD_LOCAL)
            }).find(|h| !h.is_null())?;
            let sym = |n: &str| { let c = CString::new(n).unwrap(); let p = libc::dlsym(h, c.as_ptr()); (!p.is_null()).then_some(p) };
            Some(Lib {
                start: std::mem::transmute::<*mut c_void, Start>(sym("pam_start")?),
                auth: std::mem::transmute::<*mut c_void, Auth>(sym("pam_authenticate")?),
                acct: std::mem::transmute::<*mut c_void, Auth>(sym("pam_acct_mgmt")?),
                end: std::mem::transmute::<*mut c_void, End>(sym("pam_end")?),
                set_item: std::mem::transmute::<*mut c_void, SetItem>(sym("pam_set_item")?),
            })
        }).as_ref()
    }

    pub fn available() -> bool { lib().is_some() }

    /// Service PAM : celui livré par le paquet (/etc/pam.d/lumen-os), sinon celui de la connexion.
    pub fn service() -> String {
        if std::path::Path::new("/etc/pam.d/lumen-os").exists() { "lumen-os".into() } else { "login".into() }
    }

    /// Répond aux questions de PAM : le mot de passe aux questions masquées, rien aux autres.
    extern "C" fn conv(n: c_int, msgs: *mut *const Message, resp: *mut *mut Response, data: *mut c_void) -> c_int {
        if n <= 0 || msgs.is_null() || resp.is_null() { return PAM_CONV_ERR; }
        unsafe {
            // PAM libère les réponses avec free() : elles doivent venir de malloc.
            let out = libc::calloc(n as usize, std::mem::size_of::<Response>()) as *mut Response;
            if out.is_null() { return PAM_BUF_ERR; }
            let pw = data as *const c_char;
            for i in 0..n as usize {
                let m = *msgs.add(i);
                let style = if m.is_null() { 0 } else { (*m).style };
                if style == PAM_PROMPT_ECHO_OFF || style == PAM_PROMPT_ECHO_ON {
                    (*out.add(i)).resp = libc::strdup(pw);
                }
            }
            *resp = out;
        }
        PAM_SUCCESS
    }

    /// Ok(true) : mot de passe correct ; Ok(false) : refusé ; Err : PAM indisponible.
    pub fn authenticate(service: &str, user: &str, password: &str) -> Result<bool, String> {
        let l = lib().ok_or("PAM indisponible")?;
        let (svc, usr) = (CString::new(service).map_err(|e| e.to_string())?, CString::new(user).map_err(|e| e.to_string())?);
        // Un mot de passe avec un caractère nul ne peut pas être juste.
        let Ok(pw) = CString::new(password) else { return Ok(false) };
        let c = Conv { conv, data: pw.as_ptr() as *mut c_void };
        let mut h: *mut c_void = std::ptr::null_mut();
        unsafe {
            if (l.start)(svc.as_ptr(), usr.as_ptr(), &c, &mut h) != PAM_SUCCESS || h.is_null() { return Err("PAM n’a pas démarré".into()); }
            if let Some(d) = std::env::var_os("DISPLAY").and_then(|d| CString::new(d.into_encoded_bytes()).ok()) {
                (l.set_item)(h, PAM_TTY, d.as_ptr() as *const c_void);
            }
            let mut r = (l.auth)(h, 0);
            // Compte expiré ou bloqué : refusé. Mot de passe à changer bientôt : on déverrouille quand même.
            if r == PAM_SUCCESS { let a = (l.acct)(h, 0); if a != PAM_SUCCESS && a != PAM_NEW_AUTHTOK_REQD { r = a; } }
            (l.end)(h, r);
            Ok(r == PAM_SUCCESS)
        }
    }
}

// ---------------------------------------------------------------- garde (X11 + GTK)

#[cfg(target_os = "linux")]
mod guard {
    use super::LOCKED;
    use crate::xwin_cmd::{ext_list, ext_act};
    use std::sync::atomic::Ordering;
    use std::sync::Mutex;
    use std::time::Duration;
    use tauri::Manager;

    /// Fenêtres réduites par le verrouillage (dans l'ordre), et celle qui avait le clavier : rendues au déverrouillage.
    static HIDDEN: Mutex<(Vec<u32>, Option<u32>)> = Mutex::new((Vec::new(), None));

    /// Numéro du verrouillage en cours.
    static TOUR: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

    fn main_window(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> { app.get_webview_window("main") }

    /// Capture clavier et souris pour la fenêtre de Lumen OS : les autres applis et Openbox ne reçoivent plus rien.
    fn grab(app: &tauri::AppHandle, on: bool) {
        let Some(w) = main_window(app) else { return };
        let w2 = w.clone();
        let _ = w.run_on_main_thread(move || {
            use gtk::prelude::*;
            // Déverrouillé avant que cette demande soit traitée : ne pas reprendre le clavier.
            if on && !LOCKED.load(Ordering::SeqCst) { return; }
            let Ok(gw) = w2.gtk_window() else { return };
            let Some(seat) = gtk::gdk::Display::default().and_then(|d| d.default_seat()) else { return };
            if !on { seat.ungrab(); return; }
            if let Some(win) = gw.window() {
                // owner_events : les événements destinés à Lumen OS lui restent remis (champ du mot de passe).
                let _ = seat.grab(&win, gtk::gdk::SeatCapabilities::ALL, true, None, None, None);
            }
        });
    }

    fn hide_others() {
        let wins = ext_list();
        let mut h = HIDDEN.lock().unwrap_or_else(|e| e.into_inner());
        // Déverrouillé pendant la lecture de la liste : `stop` a déjà rendu les fenêtres, aucune ne doit être réduite après.
        if !LOCKED.load(Ordering::SeqCst) { return; }
        for w in wins.iter().filter(|w| !w.hidden) {
            if w.active { h.1 = Some(w.id); }
            if !h.0.contains(&w.id) { h.0.push(w.id); }
            let _ = ext_act(w.id, "minimize");
        }
    }

    pub fn start(app: tauri::AppHandle) {
        if let Some(w) = main_window(&app) {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
        crate::xwin_cmd::x::verrou(true);
        let tour = TOUR.fetch_add(1, Ordering::SeqCst) + 1;
        // Les autres fenêtres de Lumen OS (outils du Navigateur…) sont cachées elles aussi.
        for (label, w) in app.webview_windows() { if label != "main" && !label.starts_with("fond-") { let _ = w.hide(); } }
        std::thread::spawn(move || {
            // Tant que l'écran est verrouillé : les fenêtres qui apparaissent sont réduites, et la capture est
            // reprise si elle a échoué (une autre appli tenait déjà le clavier, un menu ouvert…).
            // Reverrouillé aussitôt : une seule boucle à la fois, la plus récente.
            while LOCKED.load(Ordering::SeqCst) && TOUR.load(Ordering::SeqCst) == tour {
                hide_others();
                // Coin de l'écran de Lumen OS ; inconnu : l'écran principal.
                let coin = main_window(&app).and_then(|w| w.current_monitor().ok().flatten()).map(|m| (m.position().x, m.position().y))
                    .or_else(|| crate::xwin_cmd::x::ecrans().first().map(|r| (r.x, r.y)));
                crate::xwin_cmd::x::voiler(coin.or(Some((0, 0))));
                // Déverrouillé entre-temps : `stop` est déjà passé, ne rien laisser.
                if !LOCKED.load(Ordering::SeqCst) { crate::xwin_cmd::x::voiler(None); break; }
                grab(&app, true);
                std::thread::sleep(Duration::from_millis(600));
            }
        });
    }

    pub fn stop(app: &tauri::AppHandle) {
        grab(app, false);
        // Dans la session, Lumen OS est le bureau : sous les fenêtres des applis.
        crate::xwin_cmd::x::verrou(false);
        crate::xwin_cmd::x::voiler(None);
        // Les fenêtres rendues ne doivent pas passer pour un choix de la personne : l'ordre d'avant est gardé.
        crate::bureau_x::silence(Duration::from_millis(900));
        for (label, w) in app.webview_windows() { if label != "main" && !label.starts_with("fond-") { let _ = w.show(); } }
        let (ids, active) = std::mem::take(&mut *HIDDEN.lock().unwrap_or_else(|e| e.into_inner()));
        let alive: Vec<u32> = ext_list().iter().map(|w| w.id).collect();
        // Rendues dans leur ordre, celle qui avait le clavier en dernier pour qu'elle le retrouve.
        for id in ids.iter().filter(|i| Some(**i) != active).chain(active.iter()) {
            if alive.contains(id) { let _ = ext_act(*id, "activate"); }
        }
        if active.is_none() { if let Some(w) = main_window(app) { let _ = w.set_focus(); } }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pause_apres_trop_d_essais() {
        let t0 = Instant::now();
        assert!(may_try(t0).is_ok());
        for _ in 0..MAX_FAILS - 1 { record(false, t0); }
        assert!(may_try(t0).is_ok(), "encore permis avant le dernier essai");
        record(false, t0);
        let wait = may_try(t0 + Duration::from_secs(1)).unwrap_err();
        assert!((28..=30).contains(&wait), "{wait}");
        assert!(may_try(t0 + PAUSE + Duration::from_secs(1)).is_ok());
        // Un bon essai remet le compteur à zéro.
        for _ in 0..MAX_FAILS - 1 { record(false, t0); }
        record(true, t0);
        record(false, t0);
        assert!(may_try(t0).is_ok());
    }

    #[test]
    fn hors_session_rien_n_est_exige() {
        std::env::remove_var("LUMEN_SESSION");
        assert!(!account_mode());
        assert!(!lock_info().account);
    }

    #[cfg(unix)]
    #[test]
    fn compte_trouve() {
        assert!(login_name().is_some_and(|n| !n.is_empty()));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn faux_mot_de_passe_refuse() {
        // Sans PAM sur la machine de test, rien à vérifier.
        if !pam::available() { return; }
        let user = login_name().unwrap();
        if let Ok(ok) = pam::authenticate(&pam::service(), &user, "certainement-pas-le-bon-\u{1F512}") { assert!(!ok); }
    }

    /// Vrai mot de passe accepté, faux refusé : LUMEN_PAM_USER et LUMEN_PAM_PASS désignent un compte de test.
    #[cfg(target_os = "linux")]
    #[test]
    #[ignore = "demande un compte de test (LUMEN_PAM_USER, LUMEN_PAM_PASS)"]
    fn vrai_mot_de_passe_accepte() {
        let (u, p) = (std::env::var("LUMEN_PAM_USER").unwrap(), std::env::var("LUMEN_PAM_PASS").unwrap());
        assert_eq!(pam::authenticate(&pam::service(), &u, &p), Ok(true));
        assert_eq!(pam::authenticate(&pam::service(), &u, &format!("{p}x")), Ok(false));
        assert_eq!(pam::authenticate(&pam::service(), &u, ""), Ok(false));
    }
}
