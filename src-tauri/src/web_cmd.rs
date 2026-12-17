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
    let (l2, m3, c3) = (label.clone(), moteur.to_string(), accent.to_string());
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
            if web_url(u.as_str()).is_some() {
                let (a, m, c) = (a3.clone(), m3.clone(), c3.clone());
                tauri::async_runtime::spawn(async move { let _ = ouvrir(&a, u, &m, &c); });
            }
            NewWindowResponse::Deny
        })
        .on_download(move |_, ev| {
            let st = a4.state::<WebState>();
            match ev {
                DownloadEvent::Requested { url, destination } => {
                    let Some(dir) = dossier_telechargements(&a4) else { return false };
                    let _ = std::fs::create_dir_all(&dir);
                    let p = unique(&dir, &nom_propose(&url, destination));
                    *destination = p.clone();
                    st.0.lock().unwrap().insert(url.to_string(), p);
                    true
                }
                DownloadEvent::Finished { url, path, success } => {
                    let p = path.or_else(|| st.0.lock().unwrap().remove(url.as_str())).unwrap_or_default();
                    let nom = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                    let dossier = a4.path().home_dir().ok().and_then(|h| relatif(&h, p.parent()?));
                    let _ = a4.emit_to("main", "web:telecharge", Telecharge { nom, chemin: p.to_string_lossy().into_owned(), ok: success, dossier });
                    true
                }
                _ => true,
            }
        });
    win.add_child(contenu, LogicalPosition::new(0.0, BARRE), LogicalSize::new(size.width, (size.height - BARRE).max(0.0)))?;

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
