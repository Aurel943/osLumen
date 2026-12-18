//! Navigateur de Lumen OS : une fenêtre native avec la barre d'adresse de Lumen (barre.html)
//! au-dessus de la page web. La page n'a aucun accès aux commandes de Lumen OS.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::window::WindowBuilder;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl, WindowEvent};

/// Hauteur de la barre d'adresse, en points.
const BARRE: f64 = 44.0;
static SEQ: AtomicU32 = AtomicU32::new(0);

/// Téléchargements en cours : adresse → fichier choisi (macOS ne redonne pas le chemin à la fin).
#[derive(Default)]
pub struct WebState(Mutex<HashMap<String, PathBuf>>);

#[derive(Clone, Serialize)]
struct Etat { url: String, chargement: bool }
#[derive(Clone, Serialize)]
struct Fenetre { label: String, title: String }
#[derive(Clone, Serialize)]
struct Focus { label: String, focus: bool }
/// Téléchargement affiché dans la barre d'adresse de la fenêtre qui l'a lancé.
#[derive(Clone, Serialize)]
struct Dl { etat: &'static str, nom: String, url: String, /** Chemins relatifs au dossier personnel, pour « Ouvrir » et « Afficher ». */ fichier: Option<String>, dossier: Option<String> }
#[derive(Clone, Serialize)]
struct Telecharge { nom: String, chemin: String, ok: bool, /** Dossier, relatif au dossier personnel (pour Fichiers). */ dossier: Option<Vec<String>> }

/// Seules les pages web ordinaires s'ouvrent (pas de fichiers locaux ni de schémas d'applis).
pub fn web_url(s: &str) -> Option<Url> {
    let u = Url::parse(s.trim()).ok()?;
    matches!(u.scheme(), "http" | "https").then_some(u)
}

/// Nom de fichier libre dans le dossier : « photo.jpg », puis « photo (2).jpg »…
pub fn unique(dir: &Path, name: &str) -> PathBuf {
    let clean: String = name.chars().map(|c| if "/\\:*?\"<>|".contains(c) || c.is_control() { '_' } else { c }).collect();
    let clean = clean.trim().trim_start_matches('.');
    let clean = if clean.is_empty() { "telechargement" } else { clean };
    let p = dir.join(clean);
    if !p.exists() { return p; }
    let (stem, ext) = match clean.rfind('.') {
        Some(i) if i > 0 => (&clean[..i], &clean[i..]),
        _ => (clean, ""),
    };
    (2..).map(|n| dir.join(format!("{stem} ({n}){ext}"))).find(|p| !p.exists()).unwrap()
}

/// Nom proposé pour un téléchargement : celui du moteur web, sinon la fin de l'adresse.
fn nom_propose(url: &Url, dest: &Path) -> String {
    if let Some(n) = dest.file_name().and_then(|n| n.to_str()).filter(|n| !n.is_empty()) { return n.to_string(); }
    url.path_segments().and_then(|mut s| s.next_back()).filter(|s| !s.is_empty()).unwrap_or("telechargement").to_string()
}

/// Chemin de dir sous home, en noms de dossiers (None s'il est ailleurs).
pub fn relatif(home: &Path, dir: &Path) -> Option<Vec<String>> {
    dir.strip_prefix(home).ok()?.components().map(|c| c.as_os_str().to_str().map(str::to_string)).collect()
}

/// Dossier Téléchargements du système ; sans réglage XDG (Linux), « Téléchargements » ou « Downloads » du dossier personnel.
fn dossier_telechargements(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(d) = app.path().download_dir() { return Some(d); }
    let h = app.path().home_dir().ok()?;
    let fr = h.join("Téléchargements");
    Some(if fr.is_dir() || !h.join("Downloads").is_dir() { fr } else { h.join("Downloads") })
}

/// Adresse d'un fichier à télécharger (installateur, archive…) : on la charge dans la même fenêtre, pas dans une nouvelle.
pub fn est_fichier(u: &Url) -> bool {
    const EXT: [&str; 14] = ["dmg", "pkg", "exe", "msi", "zip", "7z", "rar", "tar", "gz", "xz", "deb", "rpm", "appimage", "iso"];
    u.path().rsplit('/').next().and_then(|n| n.rsplit_once('.')).is_some_and(|(_, e)| EXT.contains(&e.to_ascii_lowercase().as_str()))
}

/// Navigateur de Safari annoncé sur macOS : sans lui, des sites (Google…) prennent la vue web pour une appli intégrée et refusent certaines pages.
#[cfg(target_os = "macos")]
const UA_MAC: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

fn rel_txt(home: &Path, p: &Path) -> Option<String> { relatif(home, p).filter(|v| !v.is_empty()).map(|v| v.join("/")) }

fn page(app: &AppHandle, win: &str) -> Option<tauri::Webview> { app.get_webview(&format!("{win}-page")) }

/// Ouvre une fenêtre du navigateur sur l'adresse donnée.
#[tauri::command]
pub async fn web_open(app: AppHandle, url: String, moteur: String, accent: String) -> Result<String, String> {
    let url = web_url(&url).ok_or("Adresse non prise en charge")?;
    ouvrir(&app, url, &moteur, &accent).map_err(|e| e.to_string())
}

fn ouvrir(app: &AppHandle, url: Url, moteur: &str, accent: &str) -> tauri::Result<String> {
    let label = format!("web{}", SEQ.fetch_add(1, Ordering::Relaxed) + 1);
    let win = WindowBuilder::new(app, &label)
        .title("Navigateur")
        .inner_size(1180.0, 780.0)
        .min_inner_size(480.0, 320.0)
        .build()?;
    let size = win.inner_size()?.to_logical::<f64>(win.scale_factor()?);

    let reglages = serde_json::json!({ "moteur": moteur, "accent": accent });
    let barre = WebviewBuilder::new(format!("{label}-bar"), WebviewUrl::App("barre.html".into()))
        .initialization_script(format!("window.__LUMEN_WEB = {reglages};"));
    win.add_child(barre, LogicalPosition::new(0.0, 0.0), LogicalSize::new(size.width, BARRE))?;

    let bar = format!("{label}-bar");
    let (a1, a2, a3, a4) = (app.clone(), app.clone(), app.clone(), app.clone());
    let (b1, b2) = (bar.clone(), bar.clone());
    let (l2, m3, c3, l4) = (label.clone(), moteur.to_string(), accent.to_string(), format!("{label}-page"));
    let b3 = bar.clone();
    let contenu = WebviewBuilder::new(format!("{label}-page"), WebviewUrl::External(url))
        .on_navigation(|u| matches!(u.scheme(), "http" | "https" | "about" | "blob" | "data"))
        .on_page_load(move |_, p| {
            let _ = a1.emit_to(b1.as_str(), "web:etat", Etat { url: p.url().to_string(), chargement: p.event() == PageLoadEvent::Started });
        })
        .on_document_title_changed(move |wv, t| {
            let title = if t.trim().is_empty() { "Navigateur".to_string() } else { t };
            let _ = wv.window().set_title(&title);
            let _ = a2.emit_to("main", "web:fenetre", Fenetre { label: l2.clone(), title });
            // Les sites qui changent d'adresse sans recharger la page (recherche, vidéos…).
            if let Ok(u) = wv.url() { let _ = a2.emit_to(b2.as_str(), "web:etat", Etat { url: u.to_string(), chargement: false }); }
        })
        // Lien « nouvel onglet » : une nouvelle fenêtre du navigateur.
        .on_new_window(move |u, _| {
            // Bouton « Télécharger » qui vise une nouvelle fenêtre : le fichier se télécharge sans ouvrir de fenêtre vide.
            if est_fichier(&u) {
                if let Some(p) = a3.get_webview(&l4) { let _ = p.navigate(u); }
            } else if web_url(u.as_str()).is_some() {
                let (a, m, c) = (a3.clone(), m3.clone(), c3.clone());
                tauri::async_runtime::spawn(async move { let _ = ouvrir(&a, u, &m, &c); });
            }
            NewWindowResponse::Deny
        })
        .on_download(move |_, ev| {
            let st = a4.state::<WebState>();
            let home = a4.path().home_dir().unwrap_or_default();
            match ev {
                DownloadEvent::Requested { url, destination } => {
                    let dir = dossier_telechargements(&a4).unwrap_or_else(|| home.clone());
                    let _ = std::fs::create_dir_all(&dir);
                    let p = unique(&dir, &nom_propose(&url, destination));
                    *destination = p.clone();
                    let nom = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                    let _ = a4.emit_to(b3.as_str(), "web:dl", Dl { etat: "en_cours", nom, url: url.to_string(), fichier: None, dossier: None });
                    st.0.lock().unwrap().insert(url.to_string(), p);
                    true
                }
                DownloadEvent::Finished { url, path, success } => {
                    let prevu = st.0.lock().unwrap().remove(url.as_str());
                    // macOS ne redonne pas le chemin : celui choisi au départ.
                    let p = path.filter(|p| !p.as_os_str().is_empty()).or(prevu).unwrap_or_default();
                    let nom = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                    let ok = success && p.is_file();
                    let dossier = p.parent().and_then(|d| relatif(&home, d));
                    let _ = a4.emit_to(b3.as_str(), "web:dl", Dl {
                        etat: if ok { "fini" } else { "echec" }, nom: nom.clone(), url: url.to_string(),
                        fichier: if ok { rel_txt(&home, &p) } else { None }, dossier: p.parent().and_then(|d| rel_txt(&home, d)),
                    });
                    let _ = a4.emit_to("main", "web:telecharge", Telecharge { nom, chemin: p.to_string_lossy().into_owned(), ok, dossier });
                    true
                }
                _ => true,
            }
        });
    #[cfg(target_os = "macos")]
    let contenu = contenu.user_agent(UA_MAC);
    let _page = win.add_child(contenu, LogicalPosition::new(0.0, BARRE), LogicalSize::new(size.width, (size.height - BARRE).max(0.0)))?;
    // WebKitGTK ignore une page qu'il ne sait pas afficher (.dmg, .exe, .zip…) au lieu de la télécharger, contrairement à macOS et Windows.
    #[cfg(target_os = "linux")]
    let _ = _page.with_webview(|pw| {
        use webkit2gtk::glib::object::Cast;
        use webkit2gtk::{PolicyDecisionExt, PolicyDecisionType, ResponsePolicyDecision, ResponsePolicyDecisionExt, WebViewExt};
        pw.inner().connect_decide_policy(|_, d, t| {
            if t != PolicyDecisionType::Response { return false; }
            match d.downcast_ref::<ResponsePolicyDecision>() {
                Some(r) if !r.is_mime_type_supported() => { d.download(); true }
                _ => false,
            }
        });
    });

    let (w2, l3, a5) = (win.clone(), label.clone(), app.clone());
    win.on_window_event(move |ev| match ev {
        WindowEvent::Resized(s) => {
            let k = w2.scale_factor().unwrap_or(1.0);
            let s = s.to_logical::<f64>(k);
            if let Some(b) = a5.get_webview(&format!("{l3}-bar")) { let _ = b.set_size(LogicalSize::new(s.width, BARRE)); }
            if let Some(p) = a5.get_webview(&format!("{l3}-page")) {
                let _ = p.set_position(LogicalPosition::new(0.0, BARRE));
                let _ = p.set_size(LogicalSize::new(s.width, (s.height - BARRE).max(0.0)));
            }
        }
        WindowEvent::Focused(f) => { let _ = a5.emit_to("main", "web:focus", Focus { label: l3.clone(), focus: *f }); }
        WindowEvent::Destroyed => { let _ = a5.emit_to("main", "web:fermee", l3.clone()); }
        _ => {}
    });
    let _ = app.emit_to("main", "web:fenetre", Fenetre { label: label.clone(), title: "Navigateur".into() });
    Ok(label)
}

/// Barre d'adresse : aller à une adresse (déjà complétée par la barre).
#[tauri::command]
pub fn web_go(app: AppHandle, webview: tauri::Webview, url: String) -> Result<(), String> {
    let url = web_url(&url).ok_or("Adresse non prise en charge")?;
    let p = page(&app, webview.window().label()).ok_or("Fenêtre fermée")?;
    p.navigate(url).map_err(|e| e.to_string())
}

/// Barre d'adresse : précédent, suivant, actualiser, arrêter.
#[tauri::command]
pub fn web_cmd(app: AppHandle, webview: tauri::Webview, action: String) -> Result<(), String> {
    let p = page(&app, webview.window().label()).ok_or("Fenêtre fermée")?;
    match action.as_str() {
        "back" => p.eval("history.back()"),
        "forward" => p.eval("history.forward()"),
        "reload" => p.reload(),
        "stop" => p.eval("window.stop()"),
        _ => return Err("Action inconnue".into()),
    }
    .map_err(|e| e.to_string())
}

/// Adresse actuelle de la page, pour la barre qui vient de s'ouvrir.
#[tauri::command]
pub fn web_url_actuelle(app: AppHandle, webview: tauri::Webview) -> Option<String> {
    page(&app, webview.window().label())?.url().ok().map(|u| u.to_string())
}

/// Échec dans Lumen OS : la même adresse s'ouvre dans le navigateur habituel de l'ordinateur.
#[tauri::command]
pub fn web_externe(url: String) -> Result<(), String> {
    let url = web_url(&url).ok_or("Adresse non prise en charge")?;
    let prog = match std::env::consts::OS { "windows" => "explorer", "macos" => "open", _ => "xdg-open" };
    std::process::Command::new(prog).arg(url.as_str()).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null())
        .spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Barre des tâches de Lumen OS : afficher, réduire ou fermer une fenêtre du navigateur.
#[tauri::command]
pub fn web_window(app: AppHandle, label: String, action: String) -> Result<(), String> {
    if !label.starts_with("web") { return Err("Fenêtre inconnue".into()); }
    let w = app.get_window(&label).ok_or("Fenêtre fermée")?;
    match action.as_str() {
        "show" => w.unminimize().and_then(|_| w.show()).and_then(|_| w.set_focus()),
        "minimize" => w.minimize(),
        "close" => w.close(),
        _ => return Err("Action inconnue".into()),
    }
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adresses_acceptees() {
        assert!(web_url("https://exemple.fr/a?b=c").is_some());
        assert!(web_url(" http://localhost:8080 ").is_some());
        for s in ["file:///etc/passwd", "javascript:alert(1)", "tauri://localhost", "exemple.fr", ""] {
            assert!(web_url(s).is_none(), "{s}");
        }
    }

    #[test]
    fn fichiers_a_telecharger() {
        let u = |s: &str| Url::parse(s).unwrap();
        assert!(est_fichier(&u("https://dl.google.com/chrome/mac/universal/stable/GGRO/googlechrome.dmg")));
        assert!(est_fichier(&u("https://exemple.fr/a/Setup.EXE?x=1")));
        assert!(!est_fichier(&u("https://exemple.fr/page.html")));
        assert!(!est_fichier(&u("https://exemple.fr/")));
        assert!(!est_fichier(&u("https://www.google.com/intl/fr/chrome/")));
    }

    #[test]
    fn dossier_relatif() {
        let h = Path::new("/home/u");
        assert_eq!(relatif(h, Path::new("/home/u/Téléchargements")), Some(vec!["Téléchargements".to_string()]));
        assert_eq!(relatif(h, h), Some(vec![]));
        assert_eq!(relatif(h, Path::new("/tmp")), None);
    }

    #[test]
    fn noms_uniques() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(unique(d.path(), "photo.jpg"), d.path().join("photo.jpg"));
        std::fs::write(d.path().join("photo.jpg"), b"").unwrap();
        assert_eq!(unique(d.path(), "photo.jpg"), d.path().join("photo (2).jpg"));
        assert_eq!(unique(d.path(), "../a/b:c"), d.path().join("_a_b_c"));
        assert_eq!(unique(d.path(), ".."), d.path().join("telechargement"));
        std::fs::write(d.path().join("LISEZMOI"), b"").unwrap();
        assert_eq!(unique(d.path(), "LISEZMOI"), d.path().join("LISEZMOI (2)"));
    }
}
