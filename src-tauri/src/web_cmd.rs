//! Navigateur de Lumen OS. Chaque fenêtre native contient l'interface de Lumen (barre.html : onglets,
//! barre d'adresse, favoris, pages « Nouvel onglet », Historique, Favoris, Téléchargements) et une vue
//! web par onglet. Les pages web n'ont aucun accès aux commandes de Lumen OS : leurs seuls messages
//! sont des raccourcis clavier et l'état du son, envoyés vers une adresse lumen-nav:// signée par un jeton secret.
//! Navigation privée, bloqueur de publicités (bloqueur.rs), mode lecture, suggestions de recherche,
//! onglets épinglés, zoom par site et restauration de la dernière session.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::window::WindowBuilder;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, Webview, WebviewUrl, WindowEvent};

use crate::{bloqueur, coffre, sites};

/// Hauteur par défaut de l'interface (onglets + barre d'adresse) ; la barre donne la vraie avec web_hauteur.
const HAUT: f64 = 82.0;

/// Taille de l'affichage choisie dans Paramètres, en % : barre, pages et menus du Navigateur la suivent.
static ECHELLE: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(100);
fn ech() -> f64 { ECHELLE.load(Ordering::Relaxed) as f64 / 100.0 }
/// Change la taille des fenêtres ouvertes et des prochaines.
pub fn echelle(app: &AppHandle, pct: u32) {
    if ECHELLE.swap(pct, Ordering::Relaxed) == pct { return; }
    let l: Vec<(String, Vec<(u32, f64)>)> = app.state::<WebState>().fen.lock().unwrap().iter().map(|(w, f)| (w.clone(), f.onglets.iter().filter(|o| o.vue).map(|o| (o.id, o.zoom)).collect())).collect();
    for (w, onglets) in l {
        if let Some(b) = app.get_webview(&format!("{w}-bar")) { let _ = b.set_zoom(ech()); let _ = b.eval(format!("document.documentElement.style.setProperty('--z', '{}')", ech())); }
        for (id, z) in onglets { if let Some(v) = app.get_webview(&vue_label(&w, id)) { let _ = v.set_zoom(z * ech()); } }
        disposer(app, &w);
    }
}
const ZOOMS: [f64; 9] = [0.5, 0.67, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0];
static SEQ: AtomicU32 = AtomicU32::new(0);
static ONGLET: AtomicU32 = AtomicU32::new(0);

// ---------- Données enregistrées : favoris, historique, téléchargements ----------

#[derive(Clone, Serialize, Deserialize)]
pub struct Lien { pub url: String, pub titre: String }
#[derive(Clone, Serialize, Deserialize)]
pub struct Visite { pub url: String, pub titre: String, pub t: u64 }
#[derive(Clone, Serialize, Deserialize)]
pub struct Fichier { pub nom: String, pub url: String, pub t: u64, pub ok: bool, pub fichier: Option<String>, pub dossier: Option<String> }

/// Réglages du Navigateur (page « Réglages »).
#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Reglages { pub bloqueur: bool, pub exceptions: Vec<String>, pub suggestions: bool, pub moteur: Option<String>, /** Mode développeur : bouton </> et console capturée dès le chargement. */ pub dev: bool, /** Sites dangereux connus bloqués. */ pub dangers: bool }
impl Default for Reglages {
    fn default() -> Self { Reglages { bloqueur: true, exceptions: vec![], suggestions: true, moteur: None, dev: false, dangers: true } }
}

/// Onglet de la dernière fenêtre, pour « Restaurer la session ».
#[derive(Clone, Serialize, Deserialize)]
pub struct OngletSession { pub url: String, pub titre: String, #[serde(default)] pub epingle: bool }

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Donnees {
    pub favoris: Vec<Lien>, pub historique: Vec<Visite>, pub telechargements: Vec<Fichier>, pub barre_favoris: bool,
    pub reglages: Reglages, pub zooms: HashMap<String, f64>, pub session: Vec<OngletSession>,
}

const MAX_HISTO: usize = 3000;
const MAX_DL: usize = 200;

impl Donnees {
    /// Visite d'une page : en tête de l'historique (une page rechargée ne crée pas de doublon).
    pub fn visiter(&mut self, url: &str, titre: &str, t: u64) {
        if !(url.starts_with("http://") || url.starts_with("https://")) { return; }
        if let Some(v) = self.historique.first_mut().filter(|v| v.url == url) { v.t = t; if !titre.is_empty() { v.titre = titre.into(); } return; }
        self.historique.insert(0, Visite { url: url.into(), titre: titre.into(), t });
        self.historique.truncate(MAX_HISTO);
    }
    /// Titre connu après le chargement : celui de la dernière visite de cette adresse.
    pub fn titrer(&mut self, url: &str, titre: &str) -> bool {
        match self.historique.iter_mut().take(20).find(|v| v.url == url) {
            Some(v) if v.titre != titre => { v.titre = titre.into(); true }
            _ => false,
        }
    }
    /// Ajoute ou retire un site des exceptions du bloqueur ; renvoie vrai si le bloqueur y est maintenant actif.
    pub fn basculer_exception(&mut self, site: &str) -> bool {
        let r = &mut self.reglages.exceptions;
        if let Some(i) = r.iter().position(|s| s == site) { r.remove(i); return true; }
        r.push(site.into());
        false
    }
    /// Ajoute ou retire un favori ; renvoie vrai s'il est maintenant présent.
    pub fn basculer_favori(&mut self, url: &str, titre: &str) -> bool {
        if let Some(i) = self.favoris.iter().position(|f| f.url == url) { self.favoris.remove(i); return false; }
        self.favoris.push(Lien { url: url.into(), titre: if titre.is_empty() { url.into() } else { titre.into() } });
        true
    }
}

/// Site d'une adresse web (sans « www. »), pour le zoom et le bloqueur.
pub fn site_de(u: &str) -> Option<String> {
    let u = web_url(u)?;
    let h = u.host_str()?.to_ascii_lowercase();
    Some(h.strip_prefix("www.").map(str::to_string).unwrap_or(h))
}

fn maintenant() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

fn fichier_donnees(app: &AppHandle) -> Option<PathBuf> { app.path().app_data_dir().ok().map(|d| d.join("navigateur.json")) }

/// État du Navigateur : fenêtres, téléchargements en cours, données enregistrées.
#[derive(Default)]
pub struct WebState {
    dl: Mutex<Vec<(String, PathBuf)>>,
    fen: Mutex<HashMap<String, Fen>>,
    donnees: Mutex<Option<Donnees>>,
}

/// Réglage « sites dangereux bloqués » du Navigateur, pour l'appli Sécurité.
pub fn dangers_bloques(app: &AppHandle) -> bool { avec_donnees(app, |d| d.reglages.dangers, true) }
fn avec_donnees<T>(app: &AppHandle, f: impl FnOnce(&mut Donnees) -> T, enregistrer: bool) -> T {
    let st = app.state::<WebState>();
    let mut g = st.donnees.lock().unwrap();
    if g.is_none() {
        let d = fichier_donnees(app).map(|p| crate::sur::lire_ou_defaut(&p)).unwrap_or_default();
        *g = Some(d);
    }
    let r = f(g.as_mut().unwrap());
    if enregistrer {
        if let Some(p) = fichier_donnees(app) { let _ = crate::sur::ecrire_json(&p, g.as_ref().unwrap()); }
    }
    r
}

/// Prévient toutes les fenêtres du Navigateur (favoris, historique ou téléchargements modifiés).
fn diffuser_donnees(app: &AppHandle) {
    let d = avec_donnees(app, |d| d.clone(), false);
    let labels: Vec<String> = app.state::<WebState>().fen.lock().unwrap().keys().cloned().collect();
    for l in labels { let _ = app.emit_to(format!("{l}-bar").as_str(), "web:donnees", &d); }
}

// ---------- Fenêtres et onglets ----------

struct Onglet {
    id: u32, titre: String, url: String,
    /** Page de Lumen (accueil, historique, favoris, telechargements, reglages) ; None : page web. */ interne: Option<String>,
    chargement: bool, vue: bool, zoom: f64, epingle: bool, /** La page joue du son. */ son: bool, muet: bool,
    /** La page demande un identifiant ou un mot de passe. */ mdp: bool, /** Adresse dangereuse arrêtée (page interne « danger »). */ bloque: String,
}

impl Onglet {
    fn nouveau(id: u32, interne: Option<String>) -> Self {
        Onglet { id, titre: interne.as_deref().map(titre_interne).unwrap_or_default().into(), url: String::new(), interne, chargement: false, vue: false, zoom: 1.0, epingle: false, son: false, muet: false, mdp: false, bloque: String::new() }
    }
}

struct Fen {
    onglets: Vec<Onglet>, actif: u32, haut: f64, fermes: Vec<String>, jeton: String, moteur: String, accent: String, theme: String,
    /** Navigation privée : ni historique, ni session, ni cookies gardés. */ prive: bool,
    /** Liste de suggestions ouverte : la barre occupe toute la fenêtre. */ liste: bool,
    /** Mode appareil : largeur et hauteur d'écran simulées (en pixels CSS). */ appareil: Option<(f64, f64)>,
    /** Mot de passe tapé dans une page, en attente de « Enregistrer ? ». */ attente: Option<coffre::Entree>,
    /** Lien vers une appli (« discord:… »), en attente de « Ouvrir avec… ? », et moment du dernier refus. */ lien: Option<String>, refus: Option<std::time::Instant>,
}

#[derive(Clone, Serialize)]
struct OngletVu { id: u32, titre: String, url: String, interne: Option<String>, chargement: bool, zoom: f64, epingle: bool, son: bool, muet: bool,
    /** Bouton « Mots de passe » : None, caché ; sinon, nombre de comptes connus pour ce site. */ cle: Option<usize>, bloque: String }
/// Proposition d'ouvrir un lien dans son appli ; `appli` : None si aucune n'est installée pour lui.
#[derive(Clone, Serialize)]
struct LienAppli { site: String, appli: Option<String>, protocole: String }
/// Proposition d'enregistrer un mot de passe (sans le mot de passe lui-même).
#[derive(Clone, Serialize)]
struct Proposition { site: String, user: String, maj: bool }
#[derive(Clone, Serialize)]
struct EtatFen { onglets: Vec<OngletVu>, actif: u32, prive: bool, appareil: Option<[f64; 2]> }

#[derive(Clone, Serialize)]
struct Fenetre { label: String, title: String }
#[derive(Clone, Serialize)]
struct Focus { label: String, focus: bool }
#[derive(Clone, Serialize)]
struct Telecharge { nom: String, chemin: String, ok: bool, dossier: Option<Vec<String>> }
#[derive(Clone, Serialize)]
struct Dl { etat: &'static str, nom: String, url: String, fichier: Option<String>, dossier: Option<String> }

/// Seules les pages web ordinaires s'ouvrent (pas de fichiers locaux ni de schémas d'applis).
pub fn web_url(s: &str) -> Option<Url> {
    let u = Url::parse(s.trim()).ok()?;
    matches!(u.scheme(), "http" | "https").then_some(u)
}

/// Nom de fichier libre dans le dossier : « photo.jpg », puis « photo (2).jpg »…
pub fn unique(dir: &Path, name: &str) -> PathBuf { libre(dir, name, &[]) }
/// Comme `unique`, en évitant aussi les noms promis à des téléchargements en cours, dont le fichier n'existe pas encore.
fn libre(dir: &Path, name: &str, promis: &[PathBuf]) -> PathBuf {
    // Un nom de fichier ne peut pas dépasser 255 octets ; il faut la place de « (2) » et de l'extension.
    let (tige, fin) = match name.rfind('.') { Some(i) if i > 0 && name.len() - i <= 20 => name.split_at(i), _ => (name, "") };
    let name = &format!("{}{fin}", crate::sur::tronquer(tige, 200));
    let pris = |p: &PathBuf| p.symlink_metadata().is_ok() || promis.contains(p);
    // Marques de sens d'écriture : « facture[RLO]fdp.exe » s'afficherait « factureexe.pdf ».
    let sens = |c: &char| matches!(c, '\u{200e}' | '\u{200f}' | '\u{061c}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}');
    let clean: String = name.chars().filter(|c| !sens(c)).map(|c| if "/\\:*?\"<>|".contains(c) || c.is_control() { '_' } else { c }).collect();
    let clean = clean.trim().trim_start_matches('.');
    let clean = if clean.is_empty() { "telechargement" } else { clean };
    let p = dir.join(clean);
    if !pris(&p) { return p; }
    let (stem, ext) = match clean.rfind('.') {
        Some(i) if i > 0 => (&clean[..i], &clean[i..]),
        _ => (clean, ""),
    };
    (2..).map(|n| dir.join(format!("{stem} ({n}){ext}"))).find(|p| !pris(p)).unwrap()
}

fn nom_propose(url: &Url, dest: &Path) -> String {
    if let Some(n) = dest.file_name().and_then(|n| n.to_str()).filter(|n| !n.is_empty()) { return n.to_string(); }
    url.path_segments().and_then(|mut s| s.next_back()).filter(|s| !s.is_empty()).unwrap_or("telechargement").to_string()
}

/// Chemin de dir sous home, en noms de dossiers (None s'il est ailleurs).
pub fn relatif(home: &Path, dir: &Path) -> Option<Vec<String>> {
    dir.strip_prefix(home).ok()?.components().map(|c| c.as_os_str().to_str().map(str::to_string)).collect()
}
fn rel_txt(home: &Path, p: &Path) -> Option<String> { relatif(home, p).filter(|v| !v.is_empty()).map(|v| v.join("/")) }

fn dossier_telechargements(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(d) = app.path().download_dir() { return Some(d); }
    let h = app.path().home_dir().ok()?;
    let fr = h.join("Téléchargements");
    Some(if fr.is_dir() || !h.join("Downloads").is_dir() { fr } else { h.join("Downloads") })
}

/// Adresse d'un fichier à télécharger (installateur, archive…) : on la charge dans l'onglet actuel, pas dans un nouveau.
pub fn est_fichier(u: &Url) -> bool {
    const EXT: [&str; 14] = ["dmg", "pkg", "exe", "msi", "zip", "7z", "rar", "tar", "gz", "xz", "deb", "rpm", "appimage", "iso"];
    u.path().rsplit('/').next().and_then(|n| n.rsplit_once('.')).is_some_and(|(_, e)| EXT.contains(&e.to_ascii_lowercase().as_str()))
}

/// Safari annoncé sur macOS : sans lui, des sites (Google…) prennent la vue web pour une appli intégrée et refusent certaines pages.
#[cfg(target_os = "macos")]
const UA_MAC: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

/// Raccourci clavier pressé dans une page web : l'action correspondante du Navigateur.
pub fn raccourci(jeton: &str, u: &Url) -> Option<String> {
    if u.scheme() != "lumen-nav" || u.host_str() != Some(jeton) { return None; }
    let a = u.path().trim_start_matches('/');
    const OK: [&str; 24] = ["inspecter", "appareil", "imprimer", "fenetre", "prive", "historique", "telechargements", "nouveau", "fermer", "rouvrir", "suivant", "precedent", "adresse", "chercher",
        "zoom+", "zoom-", "zoom0", "favori", "reload", "back", "forward", "lecture", "son1", "son0"];
    OK.contains(&a).then(|| a.to_string())
}

/// Script injecté dans chaque page : raccourcis du Navigateur, son joué, mode muet, mode lecture
/// et outils de développement (F12). `dev` : la console est capturée dès le chargement.
fn script_page(jeton: &str, dev: bool) -> String {
    format!("(()=>{{const T={jeton:?},DEV={dev};\n{}\n{}}})();", include_str!("page.js"), include_str!("dev.js"))
}

/// Jeton secret d'une fenêtre : les pages ne le connaissent pas et ne peuvent donc pas imiter un raccourci.
fn jeton() -> String {
    use std::hash::{BuildHasher, Hasher};
    static N: AtomicU64 = AtomicU64::new(0);
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u64(maintenant());
    h.write_u64(N.fetch_add(1, Ordering::Relaxed));
    let a = h.finish();
    let mut h2 = std::collections::hash_map::RandomState::new().build_hasher();
    h2.write_u64(a);
    format!("k{a:016x}{:016x}", h2.finish())
}

fn vue_label(win: &str, id: u32) -> String { format!("{win}-t{id}") }
/// Une fenêtre de navigation privée a-t-elle le clavier ? Ce qui y est copié n'entre pas dans l'historique du presse-papiers.
#[cfg(target_os = "linux")]
pub fn prive_devant(app: &AppHandle) -> bool {
    let l: Vec<String> = app.state::<WebState>().fen.lock().unwrap().iter().filter(|(_, f)| f.prive).map(|(l, _)| l.clone()).collect();
    l.iter().any(|l| app.get_window(l).is_some_and(|w| w.is_focused().unwrap_or(false)))
}
fn win_de(wv: &Webview) -> String { wv.window().label().to_string() }

/// Connexion chiffrée, ou page de cet ordinateur : les mots de passe ne sont proposés que là.
fn sure(u: &str) -> bool { Url::parse(u).is_ok_and(|u| u.scheme() == "https" || matches!(u.host_str(), Some("localhost" | "127.0.0.1"))) }

fn etat(app: &AppHandle, f: &Fen) -> EtatFen {
    EtatFen {
        onglets: f.onglets.iter().map(|o| OngletVu { id: o.id, titre: o.titre.clone(), url: o.url.clone(), interne: o.interne.clone(), chargement: o.chargement, zoom: o.zoom, epingle: o.epingle, son: o.son, muet: o.muet,
            cle: (o.mdp && o.interne.is_none() && sure(&o.url)).then(|| coffre::avec(app, |c, _| Ok(c.pour(&o.url).len())).unwrap_or(0)), bloque: o.bloque.clone() }).collect(),
        actif: f.actif,
        prive: f.prive,
        appareil: f.appareil.map(|(l, h)| [l, h]),
    }
}

fn titre_interne(p: &str) -> &'static str {
    match p { "historique" => "Historique", "favoris" => "Favoris", "telechargements" => "Téléchargements", "reglages" => "Réglages du navigateur", "danger" => "Site dangereux bloqué", _ => "Nouvel onglet" }
}

/// Envoie l'état des onglets à la barre, met à jour le titre de la fenêtre et la barre des tâches de Lumen.
fn publier(app: &AppHandle, win: &str) {
    let st = app.state::<WebState>();
    let Some((e, titre)) = st.fen.lock().unwrap().get(win).map(|f| {
        let t = f.onglets.iter().find(|o| o.id == f.actif).map(|o| if o.titre.is_empty() { o.url.clone() } else { o.titre.clone() }).unwrap_or_default();
        (etat(app, f), t)
    }) else { return };
    let _ = app.emit_to(format!("{win}-bar").as_str(), "web:onglets", &e);
    let titre = if titre.is_empty() { "Navigateur".to_string() } else { titre };
    let titre = if e.prive { format!("{titre} — Navigation privée") } else { titre };
    if let Some(w) = app.get_window(win) { let _ = w.set_title(&titre); }
    let _ = app.emit_to("main", "web:fenetre", Fenetre { label: win.into(), title: titre });
}

/// Place la barre et l'onglet actif ; les autres vues sont cachées. Une page de Lumen occupe toute la fenêtre.
fn disposer(app: &AppHandle, win: &str) {
    let Some(w) = app.get_window(win) else { return };
    let (Ok(s), Ok(k)) = (w.inner_size(), w.scale_factor()) else { return };
    let s = s.to_logical::<f64>(k);
    let st = app.state::<WebState>();
    let Some((haut, actif, vues, appareil)) = st.fen.lock().unwrap().get(win).map(|f| {
        let a = f.onglets.iter().find(|o| o.id == f.actif);
        // Liste de suggestions ouverte : la barre passe devant la page (cachée le temps de la liste).
        let actif = a.filter(|o| o.vue && o.interne.is_none() && !f.liste).map(|o| o.id);
        (f.haut * ech(), actif, f.onglets.iter().filter(|o| o.vue).map(|o| o.id).collect::<Vec<_>>(), f.appareil)
    }) else { return };
    if let Some(b) = app.get_webview(&format!("{win}-bar")) {
        // Mode appareil : la barre dessine le fond autour de l'écran simulé.
        let _ = b.set_size(LogicalSize::new(s.width, if actif.is_some() && appareil.is_none() { haut } else { s.height }));
    }
    for id in vues {
        let Some(v) = app.get_webview(&vue_label(win, id)) else { continue };
        if Some(id) == actif {
            if let Some((l, h)) = appareil {
                let (pos, taille, z) = ecran_simule(s.width, s.height, haut, l, h);
                let _ = v.set_position(pos);
                let _ = v.set_size(taille);
                let _ = v.set_zoom(z);
            } else {
                let _ = v.set_position(LogicalPosition::new(0.0, haut));
                let _ = v.set_size(LogicalSize::new(s.width, (s.height - haut).max(0.0)));
            }
            let _ = v.show();
        } else {
            let _ = v.hide();
        }
    }
}

/// Mode appareil : place et échelle de l'écran simulé (l × h pixels CSS), centré sous la barre et réduit s'il ne tient pas.
fn ecran_simule(largeur: f64, hauteur: f64, haut: f64, l: f64, h: f64) -> (LogicalPosition<f64>, LogicalSize<f64>, f64) {
    const MARGE: f64 = 16.0;
    let (dl, dh) = ((largeur - 2.0 * MARGE).max(50.0), (hauteur - haut - 2.0 * MARGE).max(50.0));
    let z = (dl / l).min(dh / h).min(1.0).max(0.1);
    let (w, hh) = ((l * z).round(), (h * z).round());
    (LogicalPosition::new(((largeur - w) / 2.0).round(), haut + MARGE), LogicalSize::new(w, hh), z)
}

/// Active (taille donnée) ou quitte le mode appareil ; en le quittant, chaque page retrouve son zoom.
fn regler_appareil(app: &AppHandle, win: &str, taille: Option<(f64, f64)>) {
    let taille = taille.map(|(l, h)| (l.clamp(200.0, 4000.0).round(), h.clamp(200.0, 4000.0).round()));
    let Some(zooms) = avec_fen(app, win, |f| { f.appareil = taille; f.onglets.iter().filter(|o| o.vue).map(|o| (o.id, o.zoom)).collect::<Vec<_>>() }) else { return };
    if taille.is_none() {
        for (id, z) in zooms { if let Some(v) = app.get_webview(&vue_label(win, id)) { let _ = v.set_zoom(z * ech()); } }
    }
    publier(app, win);
    disposer(app, win);
}

/// Donne le clavier à la barre (le focus peut être resté dans la page d'un onglet caché), puis la prévient.
fn focus_barre(app: &AppHandle, bar: &str, evt: &str) {
    if let Some(b) = app.get_webview(bar) { let _ = b.set_focus(); }
    let _ = app.emit_to(bar, evt, ());
}

/// Donne le clavier à l'onglet affiché : sa page, ou la barre pour une page de Lumen.
fn focus_actif(app: &AppHandle, win: &str) {
    match vue_active(app, win) {
        Some((_, v)) => { let _ = v.set_focus(); }
        None => { if let Some(b) = app.get_webview(&format!("{win}-bar")) { let _ = b.set_focus(); } }
    }
}

fn avec_fen<T>(app: &AppHandle, win: &str, f: impl FnOnce(&mut Fen) -> T) -> Option<T> {
    app.state::<WebState>().fen.lock().unwrap().get_mut(win).map(f)
}

fn modifier_onglet(app: &AppHandle, win: &str, id: u32, f: impl FnOnce(&mut Onglet)) {
    avec_fen(app, win, |fen| if let Some(o) = fen.onglets.iter_mut().find(|o| o.id == id) { f(o) });
}

/// Règles actuelles du bloqueur.
fn regles(app: &AppHandle) -> bloqueur::Regles {
    avec_donnees(app, |d| bloqueur::Regles::nouvelles(d.reglages.bloqueur, &d.reglages.exceptions), false)
}
fn dossier_bloqueur(app: &AppHandle) -> PathBuf { app.path().app_cache_dir().unwrap_or_default().join("bloqueur") }

/// Applique les règles du bloqueur à toutes les pages ouvertes (après un changement de réglage).
fn reappliquer_bloqueur(app: &AppHandle) {
    let r = regles(app);
    let labels: Vec<String> = app.state::<WebState>().fen.lock().unwrap().iter()
        .flat_map(|(w, f)| f.onglets.iter().filter(|o| o.vue).map(|o| vue_label(w, o.id)).collect::<Vec<_>>()).collect();
    for l in labels { if let Some(v) = app.get_webview(&l) { bloqueur::appliquer(&v, r.clone(), dossier_bloqueur(app)); } }
}

/// Zoom enregistré pour le site d'une adresse (1 par défaut).
fn zoom_site(app: &AppHandle, url: &str) -> f64 {
    site_de(url).and_then(|s| avec_donnees(app, |d| d.zooms.get(&s).copied(), false)).unwrap_or(1.0)
}

/// Onglets de la fenêtre gardés pour « Restaurer la session » (pas en navigation privée, pas une fenêtre sans page web).
fn garder_session(app: &AppHandle, win: &str) {
    let Some(s) = avec_fen(app, win, |f| {
        if f.prive { return None; }
        let v: Vec<OngletSession> = f.onglets.iter().filter(|o| o.interne.is_none() && web_url(&o.url).is_some())
            .map(|o| OngletSession { url: o.url.clone(), titre: o.titre.clone(), epingle: o.epingle }).collect();
        (!v.is_empty()).then_some(v)
    }).flatten() else { return };
    avec_donnees(app, |d| d.session = s, true);
}

/// Crée la vue web d'un onglet (au premier chargement d'une adresse).
fn creer_vue(app: &AppHandle, win: &str, id: u32, url: Url) -> tauri::Result<()> {
    let Some(w) = app.get_window(win) else { return Ok(()) };
    let Some((jeton, prive)) = avec_fen(app, win, |f| (f.jeton.clone(), f.prive)) else { return Ok(()) };
    let label = vue_label(win, id);
    let bar = format!("{win}-bar");
    let (a1, a2, a3, a4, a5) = (app.clone(), app.clone(), app.clone(), app.clone(), app.clone());
    let (w1, w2, w3, w5) = (win.to_string(), win.to_string(), win.to_string(), win.to_string());
    let j5 = jeton.clone();
    let z = if prive { 1.0 } else { zoom_site(app, url.as_str()) };
    let dev = avec_donnees(app, |d| d.reglages.dev, false);
    modifier_onglet(app, win, id, |o| { o.vue = true; o.interne = None; o.url = url.to_string(); o.chargement = true; o.zoom = z; });
    let vue = WebviewBuilder::new(&label, WebviewUrl::External(url))
        .initialization_script(script_page(&jeton, dev))
        .incognito(prive)
        .on_navigation(move |u| {
            if let Some(a) = raccourci(&j5, u) {
                let (app, win) = (a5.clone(), w5.clone());
                if let Some(b) = a.strip_prefix("son") {
                    // La page commence ou arrête de jouer du son : icône de haut-parleur sur l'onglet.
                    let son = b == "1";
                    tauri::async_runtime::spawn(async move {
                        let mut change = false;
                        modifier_onglet(&app, &win, id, |o| { change = o.son != son; o.son = son; });
                        if change { publier(&app, &win); }
                    });
                } else {
                    tauri::async_runtime::spawn(async move { action(&app, &win, &a) });
                }
                return false;
            }
            // Site dangereux connu : arrêté avant tout échange, y compris au milieu d'une redirection.
            if let Some(h) = u.host_str().filter(|_| matches!(u.scheme(), "http" | "https")) {
                if sites::dangereux(h) && avec_donnees(&a5, |d| d.reglages.dangers, false) {
                    let (app, win, u) = (a5.clone(), w5.clone(), u.to_string());
                    tauri::async_runtime::spawn(async move { bloquer(&app, &win, id, u) });
                    return false;
                }
            }
            if vers_appli(&a5, &w5, id, u) { return false; }
            matches!(u.scheme(), "http" | "https" | "about" | "blob" | "data")
        })
        .on_page_load(move |wv, p| {
            let fini = p.event() == PageLoadEvent::Finished;
            let url = p.url().to_string();
            let prive = avec_fen(&a1, &w1, |f| f.prive).unwrap_or(true);
            let mut muet = false;
            modifier_onglet(&a1, &w1, id, |o| { o.chargement = !fini; o.url = url.clone(); if !fini { o.son = false; o.mdp = false; } muet = o.muet; });
            if !fini && !prive {
                // Zoom choisi pour ce site.
                let z = zoom_site(&a1, &url);
                let mut avant = 1.0;
                modifier_onglet(&a1, &w1, id, |o| { avant = o.zoom; o.zoom = z; });
                if (avant - z).abs() > 0.001 { let _ = wv.set_zoom(z * ech()); }
                // Mode appareil : la page garde l'échelle de l'écran simulé.
                if avec_fen(&a1, &w1, |f| f.appareil.is_some()).unwrap_or(false) { disposer(&a1, &w1); }
            }
            if fini {
                if muet { let _ = wv.eval("window.__lumenMuet&&__lumenMuet(true)"); }
                if !prive {
                    let titre = avec_fen(&a1, &w1, |f| f.onglets.iter().find(|o| o.id == id).map(|o| o.titre.clone())).flatten().unwrap_or_default();
                    avec_donnees(&a1, |d| d.visiter(&url, &titre, maintenant()), true);
                    garder_session(&a1, &w1);
                }
            }
            publier(&a1, &w1);
        })
        .on_document_title_changed(move |wv, t| {
            let url = wv.url().map(|u| u.to_string()).unwrap_or_default();
            let t = t.trim().to_string();
            let prive = avec_fen(&a2, &w2, |f| f.prive).unwrap_or(true);
            modifier_onglet(&a2, &w2, id, |o| { o.titre = t.clone(); if !url.is_empty() { o.url = url.clone(); } });
            if !prive && !t.is_empty() && avec_donnees(&a2, |d| d.titrer(&url, &t), false) {
                avec_donnees(&a2, |_| (), true);
            }
            publier(&a2, &w2);
        })
        // Lien « nouvel onglet » : un onglet à côté de l'actuel (un fichier se télécharge depuis l'onglet actuel).
        .on_new_window(move |u, _| {
            let (app, win) = (a3.clone(), w3.clone());
            if est_fichier(&u) {
                if let Some(v) = app.get_webview(&vue_label(&win, id)) { let _ = v.navigate(u); }
            } else if vers_appli(&app, &win, id, &u) {
                // La question est posée dans la barre du Navigateur.
            } else if web_url(u.as_str()).is_some() {
                tauri::async_runtime::spawn(async move { let _ = nouvel_onglet(&app, &win, Some(u), true); });
            }
            NewWindowResponse::Deny
        })
        .on_download(move |_, ev| telechargement(&a4, &bar, prive, ev));
    #[cfg(target_os = "macos")]
    let vue = vue.user_agent(UA_MAC);
    let v = w.add_child(vue, LogicalPosition::new(0.0, HAUT * ech()), LogicalSize::new(10.0, 10.0))?;
    if (z * ech() - 1.0).abs() > 0.001 { let _ = v.set_zoom(z * ech()); }
    bloqueur::appliquer(&v, regles(app), dossier_bloqueur(app));
    bloqueur::utf8_par_defaut(&v);
    #[cfg(target_os = "linux")]
    mots_de_passe(app, win, id, &v);
    // WebKitGTK ignore une page qu'il ne sait pas afficher (.dmg, .exe, .zip…) au lieu de la télécharger, contrairement à macOS et Windows.
    #[cfg(target_os = "linux")]
    let _ = v.with_webview(|pw| {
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
    Ok(())
}

/// Lien fait pour une appli (Discord, Zoom, Spotify, courriel…) : la page ne l'ouvre jamais seule, la personne choisit
/// dans la barre du Navigateur. Vrai si c'en est un.
fn vers_appli(app: &AppHandle, win: &str, id: u32, u: &Url) -> bool {
    let Some(protocole) = crate::defaut_cmd::protocole(u.as_str()) else { return false };
    if !crate::lock_cmd::in_session() { return false; }
    // Un onglet caché n'interrompt pas ; une page qui insiste juste après un refus non plus.
    let demander = avec_fen(app, win, |f| f.actif == id && f.lien.is_none() && f.refus.is_none_or(|t| t.elapsed().as_secs() >= 5)).unwrap_or(false);
    if !demander { return true; }
    let (app, win, u) = (app.clone(), win.to_string(), u.to_string());
    tauri::async_runtime::spawn_blocking(move || {
        let appli = crate::defaut_cmd::appli_du_lien(&u);
        let site = avec_fen(&app, &win, |f| {
            if appli.is_some() { f.lien = Some(u); }
            f.onglets.iter().find(|o| o.id == id).and_then(|o| site_de(&o.url)).unwrap_or_default()
        }).unwrap_or_default();
        let _ = app.emit_to(format!("{win}-bar").as_str(), "web:lien", LienAppli { site, appli, protocole });
    });
    true
}

/// Réponse à « Ouvrir avec… ? ».
#[tauri::command]
pub async fn web_lien(app: AppHandle, webview: Webview, oui: bool) -> Result<(), String> {
    let Some(u) = avec_fen(&app, &win_de(&webview), |f| { if !oui { f.refus = Some(std::time::Instant::now()); } f.lien.take() }).flatten() else { return Ok(()) };
    if !oui { return Ok(()); }
    tauri::async_runtime::spawn_blocking(move || crate::defaut_cmd::ouvrir_lien(&u)).await.map_err(|e| e.to_string())?
}

fn telechargement(app: &AppHandle, bar: &str, prive: bool, ev: DownloadEvent<'_>) -> bool {
    let st = app.state::<WebState>();
    let home = app.path().home_dir().unwrap_or_default();
    match ev {
        DownloadEvent::Requested { url, destination } => {
            let dir = dossier_telechargements(app).unwrap_or_else(|| home.clone());
            let _ = std::fs::create_dir_all(&dir);
            let mut dl = st.dl.lock().unwrap();
            let promis: Vec<PathBuf> = dl.iter().map(|d| d.1.clone()).collect();
            let p = libre(&dir, &nom_propose(&url, destination), &promis);
            dl.push((url.to_string(), p.clone()));
            drop(dl);
            *destination = p.clone();
            let nom = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let _ = app.emit_to(bar, "web:dl", Dl { etat: "en_cours", nom, url: url.to_string(), fichier: None, dossier: None });
            true
        }
        DownloadEvent::Finished { url, path, success } => {
            let path = path.filter(|p| !p.as_os_str().is_empty());
            let prevu = {
                let mut dl = st.dl.lock().unwrap();
                // Deux téléchargements de la même adresse : le chemin dit lequel vient de finir.
                let i = path.as_ref().and_then(|p| dl.iter().position(|d| d.1 == *p)).or_else(|| dl.iter().position(|d| d.0 == url.as_str()));
                i.map(|i| dl.remove(i).1)
            };
            // macOS ne redonne pas le chemin : celui choisi au départ.
            let p = path.or(prevu).unwrap_or_default();
            let nom = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let ok = success && p.is_file();
            let fichier = if ok { rel_txt(&home, &p) } else { None };
            let dossier_txt = p.parent().and_then(|d| rel_txt(&home, d));
            let _ = app.emit_to(bar, "web:dl", Dl { etat: if ok { "fini" } else { "echec" }, nom: nom.clone(), url: url.to_string(), fichier: fichier.clone(), dossier: dossier_txt.clone() });
            if !prive {
                avec_donnees(app, |d| {
                    d.telechargements.insert(0, Fichier { nom: nom.clone(), url: url.to_string(), t: maintenant(), ok, fichier, dossier: dossier_txt });
                    d.telechargements.truncate(MAX_DL);
                }, true);
                diffuser_donnees(app);
            }
            let dossier = p.parent().and_then(|d| relatif(&home, d));
            let _ = app.emit_to("main", "web:telecharge", Telecharge { nom, chemin: p.to_string_lossy().into_owned(), ok, dossier });
            true
        }
        _ => true,
    }
}

/// Nouvel onglet : page web (url) ou « Nouvel onglet » de Lumen ; placé après l'onglet actif.
fn nouvel_onglet(app: &AppHandle, win: &str, url: Option<Url>, activer: bool) -> tauri::Result<u32> {
    let id = ONGLET.fetch_add(1, Ordering::Relaxed) + 1;
    avec_fen(app, win, |f| {
        let i = f.onglets.iter().position(|o| o.id == f.actif).map_or(f.onglets.len(), |i| i + 1);
        // Après l'onglet actif, mais jamais parmi les onglets épinglés.
        let i = i.max(f.onglets.iter().take_while(|o| o.epingle).count());
        f.onglets.insert(i, Onglet::nouveau(id, url.is_none().then(|| "accueil".to_string())));
        if activer { f.actif = id; }
    });
    if let Some(u) = url { creer_vue(app, win, id, u)?; }
    publier(app, win);
    disposer(app, win);
    Ok(id)
}

/// Affiche l'avertissement à la place de la page, qui n'est pas chargée.
fn bloquer(app: &AppHandle, win: &str, id: u32, url: String) {
    modifier_onglet(app, win, id, |o| { o.interne = Some("danger".into()); o.titre = titre_interne("danger").into(); o.bloque = url; o.chargement = false; });
    publier(app, win);
    disposer(app, win);
    focus_actif(app, win);
}

/// Avertissement « site dangereux » : revenir en lieu sûr, ou continuer malgré tout (jusqu'à la fermeture de Lumen).
fn apres_danger(app: &AppHandle, win: &str, continuer: bool) {
    let Some((id, url)) = avec_fen(app, win, |f| f.onglets.iter().find(|o| o.id == f.actif && o.interne.as_deref() == Some("danger")).map(|o| (o.id, o.bloque.clone()))).flatten() else { return };
    let Some(v) = app.get_webview(&vue_label(win, id)) else { return };
    // La page d'avant est toujours là, sauf si l'onglet s'est ouvert directement sur le site dangereux.
    let avant = v.url().map(|u| u.to_string()).ok().filter(|u| web_url(u).is_some() && *u != url);
    if continuer {
        let Some(h) = Url::parse(&url).ok().and_then(|u| u.host_str().map(str::to_string)) else { return };
        sites::permettre(&h);
        modifier_onglet(app, win, id, |o| { o.interne = None; o.titre.clear(); o.bloque.clear(); });
        // Le site bloqué pouvait n'être qu'un cadre de la page : on recharge alors la page entière.
        let j = serde_json::to_string(&url).unwrap_or_default();
        let r = match (&avant, web_url(&url)) {
            (Some(_), _) => v.eval(format!("[...document.querySelectorAll('iframe,frame,embed,object')].some(f=>(f.src||f.data)==={j})?location.reload():location.assign({j})")),
            (None, Some(u)) => v.navigate(u),
            _ => Ok(()),
        };
        if r.is_err() { return; }
    } else if let Some(u) = avant {
        modifier_onglet(app, win, id, |o| { o.interne = None; o.titre.clear(); o.bloque.clear(); o.url = u; });
    } else {
        let _ = nouvel_onglet(app, win, None, true);
        fermer_onglet(app, win, id);
        return;
    }
    publier(app, win);
    disposer(app, win);
    focus_actif(app, win);
}

// ---------- Mots de passe ----------

/// Nom du monde où vit `mdp.js`, invisible pour les pages.
#[cfg(target_os = "linux")]
const MONDE: &str = "lumen";

/// Branche `mdp.js` à une vue : la page demande un mot de passe, ou vient d'en envoyer un.
#[cfg(target_os = "linux")]
fn mots_de_passe(app: &AppHandle, win: &str, id: u32, v: &Webview) {
    let (app, win) = (app.clone(), win.to_string());
    let _ = v.with_webview(move |pw| {
        use webkit2gtk::{UserContentInjectedFrames, UserContentManagerExt, UserScript, UserScriptInjectionTime, WebViewExt};
        let wv = pw.inner();
        let Some(m) = wv.user_content_manager() else { return };
        // Page principale seulement : un cadre d'un autre site ne reçoit jamais de mot de passe.
        m.add_script(&UserScript::for_world(include_str!("mdp.js"), UserContentInjectedFrames::TopFrame, UserScriptInjectionTime::Start, MONDE, &[], &[]));
        let vue = webkit2gtk::glib::object::ObjectExt::downgrade(&wv);
        m.connect_script_message_received(Some(MONDE), move |_, r| {
            let Some(msg) = r.js_value().and_then(|x| serde_json::from_str::<serde_json::Value>(&x.to_string()).ok()) else { return };
            // Adresse du document lui-même, lue par `mdp.js` hors de portée de la page ; celle de la vue web doit
            // désigner le même site.
            let Some(url) = msg["h"].as_str().map(str::to_string) else { return };
            if msg["k"] == "envoi" && vue.upgrade().and_then(|w| w.uri()).and_then(|x| coffre::site(&x)) != coffre::site(&url) { return; }
            let (app, win) = (app.clone(), win.clone());
            tauri::async_runtime::spawn(async move { message_mdp(&app, &win, id, &url, &msg) });
        });
        m.register_script_message_handler_in_world(MONDE, MONDE);
    });
}

#[cfg(target_os = "linux")]
fn message_mdp(app: &AppHandle, win: &str, id: u32, url: &str, m: &serde_json::Value) {
    match m["k"].as_str() {
        Some("champ") => { modifier_onglet(app, win, id, |o| o.mdp = m["oui"] == true); publier(app, win); }
        Some("envoi") if sure(url) && avec_fen(app, win, |f| !f.prive) == Some(true) => {
            let (u, p) = (m["u"].as_str().unwrap_or_default(), m["p"].as_str().unwrap_or_default());
            let (Some(site), Ok(Some(maj))) = (coffre::site(url), coffre::avec(app, |c, _| Ok(c.proposer(url, u, p)))) else { return };
            avec_fen(app, win, |f| f.attente = Some(coffre::Entree { site: site.clone(), user: u.into(), password: p.into(), ..Default::default() }));
            let _ = app.emit_to(format!("{win}-bar").as_str(), "web:mdp", Proposition { site, user: u.into(), maj });
        }
        _ => {}
    }
}

/// Le coffre s'est ouvert, fermé ou a changé : boutons à jour dans toutes les fenêtres.
pub fn coffre_change(app: &AppHandle) {
    let Some(st) = app.try_state::<WebState>() else { return };
    let l: Vec<String> = st.fen.lock().unwrap().keys().cloned().collect();
    for w in l { publier(app, &w); }
}

/// Remplit la page active avec un compte du coffre (« ID ») ou un mot de passe tout neuf (« + »).
fn remplir(app: &AppHandle, win: &str, id: &str) {
    let Some((_, v)) = vue_active(app, win) else { return };
    // Site relu dans le moteur au dernier moment : la page a pu changer depuis l'ouverture du menu.
    let Some(url) = v.url().ok().map(|u| u.to_string()).filter(|u| sure(u)) else { return };
    let (u, p, neuf) = if id == "+" {
        let Ok(p) = coffre::inventer() else { return };
        (String::new(), p, true)
    } else {
        let Ok(Some(e)) = coffre::avec(app, |c, _| Ok(c.pour(&url).into_iter().find(|e| e.id == id))) else { return };
        (e.user, e.password, false)
    };
    #[cfg(target_os = "linux")]
    {
        let (Ok(u), Ok(p)) = (serde_json::to_string(&u), serde_json::to_string(&p)) else { return };
        let Some(Ok(attendu)) = coffre::site(&url).map(|s| serde_json::to_string(&s)) else { return };
        let _ = v.with_webview(move |pw| {
            use webkit2gtk::WebViewExt;
            let w = pw.inner();
            // `lumenRemplir` vérifie aussi le site du document où il écrit.
            if w.uri().and_then(|x| coffre::site(&x)) != coffre::site(&url) { return; }
            w.evaluate_javascript(&format!("lumenRemplir({attendu},{u},{p},{neuf})"), Some(MONDE), None, webkit2gtk::gio::Cancellable::NONE, |_| {});
        });
        let _ = v.set_focus();
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (u, p, neuf, v);
}

/// Bouton « Mots de passe » de la barre d'adresse.
#[tauri::command]
pub async fn web_menu_mdp(app: AppHandle, webview: Webview, x: f64, y: f64) -> Result<(), String> {
    let win = win_de(&webview);
    let (url, _) = page_active(&app, &win).ok_or("Aucune page")?;
    let (ouvert, l) = coffre::avec(&app, |c, _| Ok((c.est_ouvert(), c.pour(&url))))?;
    let m = Menu::new(&app).map_err(err)?;
    let ligne = |id: &str, t: String, actif: bool| MenuItem::with_id(&app, id, t, actif, None::<&str>).and_then(|i| m.append(&i)).map_err(err);
    if !ouvert { ligne("nav:rien", "Coffre des mots de passe fermé".into(), false)?; }
    else if l.is_empty() { ligne("nav:rien", format!("Aucun mot de passe pour {}", coffre::site(&url).unwrap_or_default()), false)?; }
    for e in l.iter().take(12) { ligne(&format!("mdp:{}", e.id), if e.user.is_empty() { "Sans identifiant".into() } else { e.user.replace('&', "&&") }, true)?; }
    if ouvert { ligne("mdp:+", "Proposer un mot de passe sûr".into(), true)?; }
    ligne("nav:mots_de_passe", if ouvert { "Gérer les mots de passe…".into() } else { "Ouvrir le coffre…".into() }, true)?;
    webview.window().popup_menu_at(&m, LogicalPosition::new(x * ech(), y * ech())).map_err(err)
}

/// Réponse à « Enregistrer ce mot de passe ? » : oui, non (plus tard) ou jamais (pour ce site).
#[tauri::command]
pub async fn web_mdp(app: AppHandle, webview: Webview, choix: String) -> Result<(), String> {
    let Some(e) = avec_fen(&app, &win_de(&webview), |f| f.attente.take()).flatten() else { return Ok(()) };
    match choix.as_str() {
        "oui" => { coffre::avec(&app, |c, p| c.garder(p, e))?; coffre_change(&app); let _ = app.emit_to("main", "coffre", ()); }
        "jamais" => coffre::avec(&app, |c, p| c.jamais(p, &e.site))?,
        _ => {}
    }
    Ok(())
}

fn page_interne(app: &AppHandle, win: &str, page: &str) {
    // Réutilise l'onglet actif s'il est vide (« Nouvel onglet » ou autre page de Lumen), sinon en ouvre un.
    let reutiliser = avec_fen(app, win, |f| f.onglets.iter().find(|o| o.id == f.actif).is_some_and(|o| o.interne.is_some() && !o.vue)).unwrap_or(false);
    if !reutiliser { let _ = nouvel_onglet(app, win, None, true); }
    avec_fen(app, win, |f| {
        let a = f.actif;
        if let Some(o) = f.onglets.iter_mut().find(|o| o.id == a) { o.interne = Some(page.into()); o.titre = titre_interne(page).into(); }
    });
    publier(app, win);
    disposer(app, win);
    focus_actif(app, win);
}

fn fermer_onglet(app: &AppHandle, win: &str, id: u32) {
    let reste = avec_fen(app, win, |f| {
        let Some(i) = f.onglets.iter().position(|o| o.id == id) else { return f.onglets.len() };
        let o = f.onglets.remove(i);
        if o.interne.is_none() && !o.url.is_empty() { f.fermes.push(o.url.clone()); if f.fermes.len() > 25 { f.fermes.remove(0); } }
        if f.actif == id {
            if let Some(n) = f.onglets.get(i).or_else(|| i.checked_sub(1).and_then(|j| f.onglets.get(j))) { f.actif = n.id; }
        }
        f.onglets.len()
    }).unwrap_or(0);
    if let Some(v) = app.get_webview(&vue_label(win, id)) { let _ = v.close(); }
    if reste == 0 {
        if let Some(w) = app.get_window(win) { let _ = w.close(); }
        return;
    }
    garder_session(app, win);
    publier(app, win);
    disposer(app, win);
    focus_actif(app, win);
}

fn vue_active(app: &AppHandle, win: &str) -> Option<(u32, Webview)> {
    let id = avec_fen(app, win, |f| f.onglets.iter().find(|o| o.id == f.actif).filter(|o| o.vue && o.interne.is_none()).map(|o| o.id)).flatten()?;
    app.get_webview(&vue_label(win, id)).map(|v| (id, v))
}

fn zoomer(app: &AppHandle, win: &str, sens: i32) {
    let Some((id, v)) = vue_active(app, win) else { return };
    // En mode appareil, l'échelle suit la taille de l'écran simulé.
    if avec_fen(app, win, |f| f.appareil.is_some()).unwrap_or(false) { return; }
    let z = avec_fen(app, win, |f| f.onglets.iter().find(|o| o.id == id).map_or(1.0, |o| o.zoom)).unwrap_or(1.0);
    let i = ZOOMS.iter().position(|x| (*x - z).abs() < 0.001).unwrap_or(4) as i32;
    let n = if sens == 0 { 1.0 } else { ZOOMS[(i + sens).clamp(0, ZOOMS.len() as i32 - 1) as usize] };
    let _ = v.set_zoom(n * ech());
    let mut url = String::new();
    modifier_onglet(app, win, id, |o| { o.zoom = n; url = o.url.clone(); });
    // Le zoom est retenu pour tout le site (sauf en navigation privée).
    if let (Some(s), false) = (site_de(&url), avec_fen(app, win, |f| f.prive).unwrap_or(true)) {
        avec_donnees(app, |d| { if (n - 1.0).abs() < 0.001 { d.zooms.remove(&s); } else { d.zooms.insert(s, n); } }, true);
    }
    publier(app, win);
}

/// Onglet actif : adresse et titre de sa page web.
fn page_active(app: &AppHandle, win: &str) -> Option<(String, String)> {
    avec_fen(app, win, |f| f.onglets.iter().find(|o| o.id == f.actif).filter(|o| o.interne.is_none() && o.vue).map(|o| (o.url.clone(), o.titre.clone()))).flatten()
}

/// Coupe ou rétablit le son d'un onglet.
fn basculer_muet(app: &AppHandle, win: &str, id: u32) {
    let mut muet = false;
    modifier_onglet(app, win, id, |o| { o.muet = !o.muet; muet = o.muet; });
    if let Some(v) = app.get_webview(&vue_label(win, id)) { let _ = v.eval(&format!("window.__lumenMuet&&__lumenMuet({muet})")); }
    publier(app, win);
}

/// Épingle un onglet (placé avec les autres onglets épinglés, au début) ou le détache.
fn basculer_epingle(app: &AppHandle, win: &str, id: u32) {
    avec_fen(app, win, |f| {
        let Some(i) = f.onglets.iter().position(|o| o.id == id) else { return };
        let mut o = f.onglets.remove(i);
        o.epingle = !o.epingle;
        let j = f.onglets.iter().take_while(|o| o.epingle).count();
        f.onglets.insert(j, o);
    });
    garder_session(app, win);
    publier(app, win);
}

/// Rouvre les onglets de la dernière session dans cette fenêtre (à la place d'un « Nouvel onglet » vide).
fn restaurer(app: &AppHandle, win: &str) {
    let s = avec_donnees(app, |d| d.session.clone(), false);
    if s.is_empty() { return; }
    let vide = avec_fen(app, win, |f| f.onglets.iter().find(|o| o.id == f.actif).filter(|o| o.interne.is_some() && !o.vue).map(|o| o.id)).flatten();
    let mut premier = None;
    for o in s {
        let Some(u) = web_url(&o.url) else { continue };
        if let Ok(id) = nouvel_onglet(app, win, Some(u), premier.is_none()) {
            premier.get_or_insert(id);
            if o.epingle { basculer_epingle(app, win, id); }
            modifier_onglet(app, win, id, |x| if x.titre.is_empty() { x.titre = o.titre.clone() });
        }
    }
    if let Some(id) = vide { fermer_onglet(app, win, id); }
    if let Some(id) = premier { avec_fen(app, win, |f| f.actif = id); }
    publier(app, win); disposer(app, win); focus_actif(app, win);
}

/// Action du Navigateur (raccourci, menu ou bouton de la barre).
fn action(app: &AppHandle, win: &str, a: &str) {
    let bar = format!("{win}-bar");
    match a {
        "nouveau" => { let _ = nouvel_onglet(app, win, None, true); focus_barre(app, &bar, "web:focus-adresse"); }
        "fenetre" | "prive" => {
            let (m, c, t) = avec_fen(app, win, |f| (f.moteur.clone(), f.accent.clone(), f.theme.clone())).unwrap_or_default();
            let _ = ouvrir(app, None, &m, &c, &t, a == "prive");
        }
        "inspecter" => {
            // Inspecteur web du moteur (WebKit sur macOS et Linux, WebView2 sur Windows) : débogueur, points d'arrêt, chronologies.
            if let Some((_, v)) = vue_active(app, win) { if v.is_devtools_open() { v.close_devtools(); } else { v.open_devtools(); } }
        }
        "appareil" => {
            let actif = avec_fen(app, win, |f| f.appareil.is_some()).unwrap_or(false);
            regler_appareil(app, win, if actif { None } else { Some((390.0, 844.0)) });
        }
        a if a.starts_with("dev:") => {
            // Outils de développement de Lumen, dans la page (console, éléments, réseau…).
            let c = &a[4..];
            if c.chars().all(|x| x.is_ascii_lowercase()) {
                if let Some((_, v)) = vue_active(app, win) { let _ = v.eval(format!("window.__lumenDev&&__lumenDev({c:?})")); let _ = v.set_focus(); }
            }
        }
        "lecture" => { if let Some((_, v)) = vue_active(app, win) { let _ = v.eval("window.__lumenLecture&&__lumenLecture()"); let _ = v.set_focus(); } }
        "traduire" => {
            // Traduction en français par Google Traduction, dans l'onglet actuel.
            if let Some((u, _)) = page_active(app, win) {
                let mut t = Url::parse("https://translate.google.com/translate?sl=auto&tl=fr").unwrap();
                t.query_pairs_mut().append_pair("u", &u);
                if let Some((_, v)) = vue_active(app, win) { let _ = v.navigate(t); }
            }
        }
        "restaurer" => restaurer(app, win),
        "bloqueur_site" => {
            if let Some(s) = page_active(app, win).and_then(|(u, _)| site_de(&u)) {
                avec_donnees(app, |d| { d.basculer_exception(&s); }, true);
                diffuser_donnees(app);
                reappliquer_bloqueur(app);
                if let Some((_, v)) = vue_active(app, win) { let _ = v.reload(); }
            }
        }
        "bloqueur" => {
            avec_donnees(app, |d| d.reglages.bloqueur = !d.reglages.bloqueur, true);
            diffuser_donnees(app);
            reappliquer_bloqueur(app);
            if let Some((_, v)) = vue_active(app, win) { let _ = v.reload(); }
        }
        "muet" => { if let Some((id, _)) = vue_active(app, win) { basculer_muet(app, win, id); } }
        "fermer" => { if let Some(id) = avec_fen(app, win, |f| f.actif) { fermer_onglet(app, win, id); } }
        "rouvrir" => {
            if let Some(u) = avec_fen(app, win, |f| f.fermes.pop()).flatten().and_then(|u| web_url(&u)) { let _ = nouvel_onglet(app, win, Some(u), true); }
        }
        "suivant" | "precedent" => {
            avec_fen(app, win, |f| {
                let n = f.onglets.len(); if n == 0 { return; }
                let i = f.onglets.iter().position(|o| o.id == f.actif).unwrap_or(0);
                f.actif = f.onglets[if a == "suivant" { (i + 1) % n } else { (i + n - 1) % n }].id;
            });
            publier(app, win); disposer(app, win); focus_actif(app, win);
        }
        "adresse" => { focus_barre(app, &bar, "web:focus-adresse"); }
        "chercher" => { if vue_active(app, win).is_some() { focus_barre(app, &bar, "web:chercher"); } }
        "favori" => {
            let lien = avec_fen(app, win, |f| f.onglets.iter().find(|o| o.id == f.actif).filter(|o| o.interne.is_none()).map(|o| (o.url.clone(), o.titre.clone()))).flatten();
            if let Some((u, t)) = lien.filter(|(u, _)| web_url(u).is_some()) { avec_donnees(app, |d| { d.basculer_favori(&u, &t); }, true); diffuser_donnees(app); }
        }
        "zoom+" => zoomer(app, win, 1),
        "zoom-" => zoomer(app, win, -1),
        "zoom0" => zoomer(app, win, 0),
        "danger_retour" | "danger_continuer" => apres_danger(app, win, a == "danger_continuer"),
        "mots_de_passe" => {
            let _ = app.emit_to("main", "web:appli", "passwords");
            if let Some(w) = app.get_window("main") { let _ = w.set_focus(); }
        }
        "accueil" => page_interne(app, win, "accueil"),
        "historique" | "favoris" | "telechargements" | "reglages" => page_interne(app, win, a),
        "mode_dev" => {
            avec_donnees(app, |d| d.reglages.dev = !d.reglages.dev, true);
            diffuser_donnees(app);
        }
        "barre_favoris" => { avec_donnees(app, |d| d.barre_favoris = !d.barre_favoris, true); diffuser_donnees(app); }
        "effacer_historique" => { avec_donnees(app, |d| d.historique.clear(), true); diffuser_donnees(app); }
        "effacer_telechargements" => { avec_donnees(app, |d| d.telechargements.clear(), true); diffuser_donnees(app); }
        "externe" => {
            if let Some(u) = avec_fen(app, win, |f| f.onglets.iter().find(|o| o.id == f.actif).map(|o| o.url.clone())).flatten() { let _ = ouvrir_externe(&u); }
        }
        _ => {
            let Some((_, v)) = vue_active(app, win) else { return };
            let _ = match a {
                "back" => v.eval("history.back()"),
                "forward" => v.eval("history.forward()"),
                "reload" => v.reload(),
                "stop" => v.eval("window.stop()"),
                "imprimer" => v.print(),
                _ => Ok(()),
            };
        }
    }
}

/// Ouvre une fenêtre du Navigateur : une page web, ou la page « Nouvel onglet ».
fn ouvrir(app: &AppHandle, url: Option<Url>, moteur: &str, accent: &str, theme: &str, prive: bool) -> tauri::Result<String> {
    let label = format!("web{}", SEQ.fetch_add(1, Ordering::Relaxed) + 1);
    let titre = if prive { "Navigation privée" } else { "Navigateur" };
    let win = WindowBuilder::new(app, &label).title(titre).inner_size(1200.0 * ech(), 800.0 * ech()).min_inner_size(520.0 * ech(), 360.0 * ech()).build()?;
    crate::roles::donner(&win, &label);
    app.state::<WebState>().fen.lock().unwrap().insert(label.clone(), Fen {
        onglets: vec![], actif: 0, haut: HAUT, fermes: vec![], jeton: jeton(), moteur: moteur.into(), accent: accent.into(), theme: theme.into(), prive, liste: false, attente: None, lien: None, refus: None, appareil: None,
    });
    let size = win.inner_size()?.to_logical::<f64>(win.scale_factor()?);
    let reglages = serde_json::json!({ "moteur": moteur, "accent": accent, "theme": theme, "prive": prive, "bloqueur": bloqueur::DISPONIBLE, "zoom": ech() });
    let barre = WebviewBuilder::new(format!("{label}-bar"), WebviewUrl::App("barre.html".into()))
        .initialization_script(format!("window.__LUMEN_WEB = {reglages};"))
        .devtools(false);
    let barre = win.add_child(barre, LogicalPosition::new(0.0, 0.0), LogicalSize::new(size.width, size.height))?;
    if ech() != 1.0 { let _ = barre.set_zoom(ech()); }

    let (a5, l3) = (app.clone(), label.clone());
    win.on_window_event(move |ev| match ev {
        WindowEvent::Resized(_) => disposer(&a5, &l3),
        WindowEvent::Focused(f) => { let _ = a5.emit_to("main", "web:focus", Focus { label: l3.clone(), focus: *f }); }
        WindowEvent::Destroyed => {
            a5.state::<WebState>().fen.lock().unwrap().remove(&l3);
            let _ = a5.emit_to("main", "web:fermee", l3.clone());
        }
        _ => {}
    });
    let (a6, l6) = (app.clone(), label.clone());
    win.on_menu_event(move |_, e| {
        let id = e.id().0.clone();
        let (app, win) = (a6.clone(), l6.clone());
        tauri::async_runtime::spawn(async move { menu_choisi(&app, &win, &id) });
    });
    nouvel_onglet(app, &label, url, true)?;
    // Ouverte à la demande d'une autre appli (« Se connecter » de Spotify…), elle resterait derrière celle-ci : Openbox
    // laisse devant la fenêtre où la personne vient de cliquer.
    #[cfg(target_os = "linux")]
    if crate::lock_cmd::in_session() {
        let l = label.clone();
        std::thread::spawn(move || for _ in 0..20 {
            std::thread::sleep(std::time::Duration::from_millis(100));
            if crate::xwin_cmd::x::devant(&l) { break; }
        });
    }
    Ok(label)
}

fn menu_choisi(app: &AppHandle, win: &str, id: &str) {
    if let Some(a) = id.strip_prefix("nav:") { action(app, win, a); return; }
    if let Some(e) = id.strip_prefix("mdp:") { remplir(app, win, e); return; }
    let Some((a, n)) = id.strip_prefix("tab:").and_then(|r| r.split_once(':')) else { return };
    let Ok(n) = n.parse::<u32>() else { return };
    match a {
        "fermer" => fermer_onglet(app, win, n),
        "autres" => {
            let ids = avec_fen(app, win, |f| f.onglets.iter().filter(|o| o.id != n && !o.epingle).map(|o| o.id).collect::<Vec<_>>()).unwrap_or_default();
            avec_fen(app, win, |f| f.actif = n);
            for i in ids { fermer_onglet(app, win, i); }
        }
        "recharger" => { if let Some(v) = app.get_webview(&vue_label(win, n)) { let _ = v.reload(); } }
        "epingler" => basculer_epingle(app, win, n),
        "muet" => basculer_muet(app, win, n),
        "dupliquer" => {
            let u = avec_fen(app, win, |f| f.onglets.iter().find(|o| o.id == n).map(|o| o.url.clone())).flatten();
            if let Some(u) = u.and_then(|u| web_url(&u)) { let _ = nouvel_onglet(app, win, Some(u), true); }
        }
        _ => {}
    }
}

fn ouvrir_externe(url: &str) -> Result<(), String> {
    let url = web_url(url).ok_or("Adresse non prise en charge")?;
    let prog = match std::env::consts::OS { "windows" => "explorer", "macos" => "open", _ => "xdg-open" };
    std::process::Command::new(prog).arg(url.as_str()).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null())
        .spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn err(e: impl std::fmt::Display) -> String { e.to_string() }

// ---------- Commandes ----------

/// Ouvre une fenêtre du Navigateur (adresse donnée, ou page « Nouvel onglet »).
#[tauri::command]
pub async fn web_open(app: AppHandle, url: Option<String>, moteur: String, accent: String, theme: Option<String>, prive: Option<bool>) -> Result<String, String> {
    let url = match url.filter(|u| !u.is_empty()) { Some(u) => Some(web_url(&u).ok_or("Adresse non prise en charge")?), None => None };
    ouvrir(&app, url, &moteur, &accent, theme.as_deref().unwrap_or("auto"), prive.unwrap_or(false)).map_err(err)
}

/// Barre d'adresse : aller à une adresse dans l'onglet actif (une page de Lumen devient une page web).
#[tauri::command]
pub async fn web_go(app: AppHandle, webview: Webview, url: String) -> Result<(), String> {
    let url = web_url(&url).ok_or("Adresse non prise en charge")?;
    let win = win_de(&webview);
    let (id, vue) = avec_fen(&app, &win, |f| f.onglets.iter().find(|o| o.id == f.actif).map(|o| (o.id, o.vue))).flatten().ok_or("Fenêtre fermée")?;
    match app.get_webview(&vue_label(&win, id)).filter(|_| vue) {
        Some(v) => {
            modifier_onglet(&app, &win, id, |o| { o.interne = None; o.bloque.clear(); o.url = url.to_string(); });
            v.navigate(url).map_err(err)?;
        }
        None => creer_vue(&app, &win, id, url).map_err(err)?,
    }
    publier(&app, &win);
    disposer(&app, &win);
    Ok(())
}

/// Barre : onglets et actions (nouveau, activer, fermer, précédent, zoom, historique…).
#[tauri::command]
pub async fn web_action(app: AppHandle, webview: Webview, action: String, id: Option<u32>, url: Option<String>) -> Result<(), String> {
    let win = win_de(&webview);
    match (action.as_str(), id) {
        ("activer", Some(id)) => { avec_fen(&app, &win, |f| if f.onglets.iter().any(|o| o.id == id) { f.actif = id; }); publier(&app, &win); disposer(&app, &win); focus_actif(&app, &win); }
        ("fermer", Some(id)) => fermer_onglet(&app, &win, id),
        ("muet", Some(id)) => basculer_muet(&app, &win, id),
        ("epingler", Some(id)) => basculer_epingle(&app, &win, id),
        ("ouvrir", _) => {
            // Lien d'une page de Lumen (favori, historique) dans un nouvel onglet.
            let u = url.as_deref().and_then(web_url).ok_or("Adresse non prise en charge")?;
            nouvel_onglet(&app, &win, Some(u), true).map_err(err)?;
        }
        ("deplacer", Some(id)) => {
            // url : identifiant de l'onglet devant lequel le placer (vide : à la fin).
            let avant = url.and_then(|u| u.parse::<u32>().ok());
            avec_fen(&app, &win, |f| {
                if let Some(i) = f.onglets.iter().position(|o| o.id == id) {
                    let o = f.onglets.remove(i);
                    let j = avant.and_then(|a| f.onglets.iter().position(|o| o.id == a)).unwrap_or(f.onglets.len());
                    // Les onglets épinglés restent devant les autres.
                    let k = f.onglets.iter().take_while(|o| o.epingle).count();
                    f.onglets.insert(if o.epingle { j.min(k) } else { j.max(k) }, o);
                }
            });
            garder_session(&app, &win);
            publier(&app, &win);
        }
        (a, _) => self::action(&app, &win, a),
    }
    Ok(())
}

/// Rechercher dans la page (texte vide : efface la sélection).
#[tauri::command]
pub async fn web_chercher(app: AppHandle, webview: Webview, texte: String, arriere: bool) -> Result<(), String> {
    let (_, v) = vue_active(&app, &win_de(&webview)).ok_or("Aucune page")?;
    let js = if texte.is_empty() { "getSelection().removeAllRanges()".to_string() }
        else { format!("window.find({}, false, {arriere}, true, false, false, false)", serde_json::to_string(&texte).map_err(err)?) };
    v.eval(&js).map_err(err)
}

/// Hauteur de l'interface (onglets, barre d'adresse, barre des favoris, recherche dans la page).
#[tauri::command]
pub async fn web_hauteur(app: AppHandle, webview: Webview, haut: f64) -> Result<(), String> {
    let win = win_de(&webview);
    avec_fen(&app, &win, |f| f.haut = haut.clamp(40.0, 220.0));
    disposer(&app, &win);
    Ok(())
}

/// État de la fenêtre et données, pour la barre qui s'ouvre.
#[tauri::command]
pub async fn web_etat(app: AppHandle, webview: Webview) -> Result<serde_json::Value, String> {
    let e = app.state::<WebState>().fen.lock().unwrap().get(&win_de(&webview)).map(|f| etat(&app, f)).ok_or("Fenêtre fermée")?;
    let d = avec_donnees(&app, |d| d.clone(), false);
    Ok(serde_json::json!({ "fenetre": e, "donnees": d }))
}

/// Liste de suggestions de la barre d'adresse ouverte ou fermée : la barre passe devant la page.
#[tauri::command]
pub async fn web_liste(app: AppHandle, webview: Webview, ouverte: bool) -> Result<(), String> {
    let win = win_de(&webview);
    if avec_fen(&app, &win, |f| std::mem::replace(&mut f.liste, ouverte) != ouverte) == Some(true) { disposer(&app, &win); }
    Ok(())
}

/// Adresse des suggestions du moteur (format OpenSearch : [texte, [suggestions…]]).
fn adresse_suggestions(moteur: &str, q: &str) -> Url {
    let base = match moteur {
        "bing" => "https://api.bing.com/osjson.aspx?query=",
        "duckduckgo" | "qwant" => "https://duckduckgo.com/ac/?type=list&q=",
        "ecosia" => "https://ac.ecosia.org/autocomplete?type=list&q=",
        _ => "https://suggestqueries.google.com/complete/search?client=firefox&hl=fr&q=",
    };
    let mut u = Url::parse(base).unwrap();
    let paires: Vec<(String, String)> = u.query_pairs().filter(|(k, _)| k != "q" && k != "query").map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    let cle = if moteur == "bing" { "query" } else { "q" };
    u.query_pairs_mut().clear().extend_pairs(paires).append_pair(cle, q);
    u
}

/// Lit une réponse OpenSearch : les suggestions, sans le texte tapé lui-même.
pub fn lire_suggestions(corps: &str, q: &str) -> Vec<String> {
    let v: serde_json::Value = serde_json::from_str(corps).unwrap_or_default();
    v.get(1).and_then(|l| l.as_array()).map(|l| l.iter().filter_map(|x| x.as_str()).filter(|x| !x.eq_ignore_ascii_case(q.trim())).take(6).map(str::to_string).collect()).unwrap_or_default()
}

/// Suggestions de recherche du moteur choisi (rien en navigation privée ou si l'option est désactivée).
#[tauri::command]
pub async fn web_suggestions(app: AppHandle, webview: Webview, texte: String) -> Result<Vec<String>, String> {
    let q = texte.trim();
    if q.is_empty() || q.chars().count() > 200 { return Ok(vec![]); }
    let Some((prive, moteur)) = avec_fen(&app, &win_de(&webview), |f| (f.prive, f.moteur.clone())) else { return Ok(vec![]) };
    let (actif, choisi) = avec_donnees(&app, |d| (d.reglages.suggestions, d.reglages.moteur.clone()), false);
    if prive || !actif { return Ok(vec![]); }
    // Comme le module de mise à jour : rustls a besoin d'un fournisseur de chiffrement.
    #[allow(deprecated)]
    if rustls::crypto::CryptoProvider::get_default().is_none() { let _ = rustls::crypto::ring::default_provider().install_default(); }
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_millis(2500)).build().map_err(err)?;
    let r = client.get(adresse_suggestions(choisi.as_deref().unwrap_or(&moteur), q)).send().await.map_err(err)?;
    let corps = r.text().await.map_err(err)?;
    Ok(lire_suggestions(&corps, q))
}

/// Change un réglage du Navigateur : moteur, suggestions, bloqueur, exception du bloqueur.
#[tauri::command]
pub async fn web_reglage(app: AppHandle, cle: String, valeur: serde_json::Value) -> Result<(), String> {
    let mut bloq = false;
    avec_donnees(&app, |d| {
        let r = &mut d.reglages;
        match cle.as_str() {
            "moteur" => r.moteur = valeur.as_str().filter(|m| !m.is_empty()).map(str::to_string),
            "suggestions" => r.suggestions = valeur.as_bool().unwrap_or(true),
            "dangers" => r.dangers = valeur.as_bool().unwrap_or(true),
            "dev" => r.dev = valeur.as_bool().unwrap_or(false),
            "bloqueur" => { r.bloqueur = valeur.as_bool().unwrap_or(true); bloq = true; }
            "exception" => { if let Some(s) = valeur.as_str() { d.basculer_exception(s); bloq = true; } }
            _ => {}
        }
    }, true);
    diffuser_donnees(&app);
    if bloq { reappliquer_bloqueur(&app); }
    Ok(())
}

/// Menu du bouclier (bloqueur de publicités et de traqueurs) de la barre d'adresse.
#[tauri::command]
pub async fn web_menu_bouclier(app: AppHandle, webview: Webview, x: f64, y: f64) -> Result<(), String> {
    let win = win_de(&webview);
    let site = page_active(&app, &win).and_then(|(u, _)| site_de(&u));
    let (actif, exc) = avec_donnees(&app, |d| (d.reglages.bloqueur, site.as_ref().is_some_and(|s| d.reglages.exceptions.contains(s))), false);
    let ok = bloqueur::DISPONIBLE;
    let titre = if ok { "Bloquer les publicités et les traqueurs" } else { "Bloqueur non disponible sur Windows pour l’instant" };
    let i1 = MenuItem::with_id(&app, "nav:rien", titre, false, None::<&str>).map_err(err)?;
    let i2 = CheckMenuItem::with_id(&app, "nav:bloqueur_site", format!("Sur {}", site.as_deref().unwrap_or("ce site")), ok && actif && site.is_some(), actif && !exc, None::<&str>).map_err(err)?;
    let i3 = CheckMenuItem::with_id(&app, "nav:bloqueur", "Sur tous les sites", ok, actif, None::<&str>).map_err(err)?;
    let s1 = PredefinedMenuItem::separator(&app).map_err(err)?;
    let i4 = MenuItem::with_id(&app, "nav:reglages", "Réglages du navigateur…", true, None::<&str>).map_err(err)?;
    let m = Menu::with_items(&app, &[&i1, &i2, &i3, &s1, &i4]).map_err(err)?;
    webview.window().popup_menu_at(&m, LogicalPosition::new(x * ech(), y * ech())).map_err(err)
}

/// Ajoute ou retire un favori (étoile de la barre d'adresse).
#[tauri::command]
pub async fn web_favori(app: AppHandle, url: String, titre: String) -> Result<bool, String> {
    web_url(&url).ok_or("Adresse non prise en charge")?;
    let r = avec_donnees(&app, |d| d.basculer_favori(&url, &titre), true);
    diffuser_donnees(&app);
    Ok(r)
}

/// Retire une entrée de l'historique.
#[tauri::command]
pub async fn web_oublier(app: AppHandle, url: String) -> Result<(), String> {
    avec_donnees(&app, |d| d.historique.retain(|v| v.url != url), true);
    diffuser_donnees(&app);
    Ok(())
}

/// Menu « ⋯ » (natif) de la barre d'adresse.
#[tauri::command]
pub async fn web_menu(app: AppHandle, webview: Webview, x: f64, y: f64) -> Result<(), String> {
    let win = win_de(&webview);
    let (zoom, web, muet) = avec_fen(&app, &win, |f| f.onglets.iter().find(|o| o.id == f.actif).map(|o| (o.zoom, o.interne.is_none() && o.vue, o.muet))).flatten().unwrap_or((1.0, false, false));
    let (barre, session) = avec_donnees(&app, |d| (d.barre_favoris, !d.session.is_empty()), false);
    let mod_ = if cfg!(target_os = "macos") { "Cmd" } else { "Ctrl" };
    let it = |id: &str, t: &str, ok: bool, acc: Option<&str>| {
        let acc = acc.map(|a| format!("{mod_}+{a}"));
        MenuItem::with_id(&app, format!("nav:{id}"), t, ok, acc.as_deref())
    };
    let sep = || PredefinedMenuItem::separator(&app);
    let zoom_txt = format!("Taille réelle ({} %)", (zoom * 100.0).round());
    let items: Vec<Box<dyn IsMenuItem<tauri::Wry>>> = vec![
        Box::new(it("nouveau", "Nouvel onglet", true, Some("T")).map_err(err)?),
        Box::new(it("fenetre", "Nouvelle fenêtre", true, Some("N")).map_err(err)?),
        Box::new(it("prive", "Nouvelle fenêtre de navigation privée", true, Some("Shift+N")).map_err(err)?),
        Box::new(it("rouvrir", "Rouvrir l’onglet fermé", true, Some("Shift+T")).map_err(err)?),
        Box::new(it("restaurer", "Restaurer la session précédente", session, None).map_err(err)?),
        Box::new(sep().map_err(err)?),
        Box::new(it("historique", "Historique", true, None).map_err(err)?),
        Box::new(it("favoris", "Favoris", true, None).map_err(err)?),
        Box::new(it("telechargements", "Téléchargements", true, None).map_err(err)?),
        Box::new(CheckMenuItem::with_id(&app, "nav:barre_favoris", "Barre des favoris", true, barre, None::<&str>).map_err(err)?),
        Box::new(sep().map_err(err)?),
        Box::new(it("zoom-", "Zoom arrière", web, Some("-")).map_err(err)?),
        Box::new(it("zoom0", &zoom_txt, web, Some("0")).map_err(err)?),
        Box::new(it("zoom+", "Zoom avant", web, Some("=")).map_err(err)?),
        Box::new(sep().map_err(err)?),
        Box::new(it("chercher", "Rechercher dans la page…", web, Some("F")).map_err(err)?),
        Box::new(MenuItem::with_id(&app, "nav:lecture", "Mode lecture", web, Some("F9")).map_err(err)?),
        Box::new(it("traduire", "Traduire la page en français", web, None).map_err(err)?),
        Box::new(it("muet", if muet { "Rétablir le son de l’onglet" } else { "Couper le son de l’onglet" }, web, None).map_err(err)?),
        Box::new(it("imprimer", "Imprimer…", web, Some("P")).map_err(err)?),
        Box::new(it("externe", "Ouvrir dans le navigateur de l’ordinateur", web, None).map_err(err)?),
        Box::new(sep().map_err(err)?),
        Box::new(menu_dev(&app, &win, "Outils de développement").map_err(err)?),
        Box::new(it("reglages", "Réglages du navigateur", true, None).map_err(err)?),
    ];
    let refs: Vec<&dyn IsMenuItem<tauri::Wry>> = items.iter().map(|b| b.as_ref()).collect();
    let menu = Menu::with_items(&app, &refs).map_err(err)?;
    webview.window().popup_menu_at(&menu, LogicalPosition::new(x * ech(), y * ech())).map_err(err)
}

/// Outils de développement : panneau de Lumen (dans la page), Inspecteur web du moteur et mode appareil.
fn menu_dev(app: &AppHandle, win: &str, titre: &str) -> tauri::Result<Submenu<tauri::Wry>> {
    let web = vue_active(app, win).is_some();
    let appareil = avec_fen(app, win, |f| f.appareil.is_some()).unwrap_or(false);
    let dev = avec_donnees(app, |d| d.reglages.dev, false);
    let (m, alt) = if cfg!(target_os = "macos") { ("Cmd", "Alt") } else { ("Ctrl", "Shift") };
    let it = |id: &str, t: &str, acc: Option<String>| MenuItem::with_id(app, format!("nav:{id}"), t, web, acc.as_deref());
    let sep = || PredefinedMenuItem::separator(app);
    let a = |k: &str| Some(format!("{m}+{alt}+{k}"));
    Submenu::with_items(app, titre, true, &[
        &it("dev:panneau", "Panneau développeur", Some("F12".into()))?,
        &it("dev:console", "Console JavaScript", a("J"))?,
        &it("dev:viser", "Sélectionner un élément", Some(format!("{m}+Shift+C")))?,
        &it("dev:elements", "Éléments et styles CSS", None)?,
        &it("dev:reseau", "Réseau", None)?,
        &it("dev:performances", "Performances", None)?,
        &it("dev:stockage", "Stockage : cookies et données", None)?,
        &it("dev:audit", "Audit : référencement, accessibilité", None)?,
        &it("dev:source", "Code source de la page", Some(if cfg!(target_os = "macos") { "Cmd+Alt+U".into() } else { "Ctrl+U".into() }))?,
        &sep()?,
        &CheckMenuItem::with_id(app, "nav:appareil", "Mode appareil (téléphone, tablette)", web, appareil, Some(format!("{m}+{alt}+M")))?,
        &CheckMenuItem::with_id(app, "nav:dev:contours", "Contours des éléments", web, false, None::<&str>)?,
        &CheckMenuItem::with_id(app, "nav:dev:edition", "Modifier le texte de la page", web, false, None::<&str>)?,
        &CheckMenuItem::with_id(app, "nav:dev:sanscss", "Désactiver les styles CSS", web, false, None::<&str>)?,
        &sep()?,
        &it("inspecter", "Inspecteur web avancé (débogueur)", a("I"))?,
        &CheckMenuItem::with_id(app, "nav:mode_dev", "Mode développeur", true, dev, None::<&str>)?,
    ])
}

/// Bouton </> de la barre (mode développeur) : les outils de développement.
#[tauri::command]
pub async fn web_menu_dev(app: AppHandle, webview: Webview, x: f64, y: f64) -> Result<(), String> {
    let win = win_de(&webview);
    let s = menu_dev(&app, &win, "Outils de développement").map_err(err)?;
    let items = s.items().map_err(err)?;
    let refs: Vec<&dyn IsMenuItem<tauri::Wry>> = items.iter().map(|i| i as &dyn IsMenuItem<tauri::Wry>).collect();
    let menu = Menu::with_items(&app, &refs).map_err(err)?;
    webview.window().popup_menu_at(&menu, LogicalPosition::new(x * ech(), y * ech())).map_err(err)
}

/// Mode appareil : taille de l'écran simulé (sans taille : quitter le mode appareil).
#[tauri::command]
pub async fn web_appareil(app: AppHandle, webview: Webview, largeur: Option<f64>, hauteur: Option<f64>) -> Result<(), String> {
    regler_appareil(&app, &win_de(&webview), largeur.zip(hauteur));
    Ok(())
}

/// Menu (natif) d'un onglet : actualiser, dupliquer, fermer, fermer les autres.
#[tauri::command]
pub async fn web_menu_onglet(app: AppHandle, webview: Webview, id: u32, x: f64, y: f64) -> Result<(), String> {
    let (web, epingle, muet) = avec_fen(&app, &win_de(&webview), |f| f.onglets.iter().find(|o| o.id == id).map(|o| (o.interne.is_none() && o.vue, o.epingle, o.muet))).flatten().unwrap_or((false, false, false));
    let it = |a: &str, t: &str, ok: bool| MenuItem::with_id(&app, format!("tab:{a}:{id}"), t, ok, None::<&str>);
    let (i1, i2, i5, i6) = (it("recharger", "Actualiser", web).map_err(err)?, it("dupliquer", "Dupliquer l’onglet", web).map_err(err)?,
        it("epingler", if epingle { "Détacher l’onglet" } else { "Épingler l’onglet" }, true).map_err(err)?,
        it("muet", if muet { "Rétablir le son" } else { "Couper le son" }, web).map_err(err)?);
    let (s, i3, i4) = (PredefinedMenuItem::separator(&app).map_err(err)?, it("fermer", "Fermer l’onglet", true).map_err(err)?, it("autres", "Fermer les autres onglets", true).map_err(err)?);
    let m = Menu::with_items(&app, &[&i1, &i2, &i5, &i6, &s, &i3, &i4]).map_err(err)?;
    webview.window().popup_menu_at(&m, LogicalPosition::new(x * ech(), y * ech())).map_err(err)
}

/// Échec dans Lumen OS : la même adresse s'ouvre dans le navigateur habituel de l'ordinateur.
#[tauri::command]
pub fn web_externe(url: String) -> Result<(), String> { ouvrir_externe(&url) }

/// Barre des tâches de Lumen OS : afficher, réduire ou fermer une fenêtre du Navigateur.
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
    .map_err(err)
}

#[cfg(test)]
mod tests {
    #[test]
    fn ecran_appareil() {
        // Un téléphone tient dans une grande fenêtre : taille réelle, centré sous la barre.
        let (p, t, z) = super::ecran_simule(1200.0, 1100.0, 120.0, 390.0, 844.0);
        assert_eq!((z, t.width, t.height, p.x, p.y), (1.0, 390.0, 844.0, 405.0, 136.0));
        // Fenêtre trop petite : l'écran est réduit, la page garde 390 pixels CSS de large (zoom).
        let (_, t, z) = super::ecran_simule(800.0, 700.0, 100.0, 390.0, 844.0);
        assert!((z - 568.0 / 844.0).abs() < 1e-9);
        assert_eq!((t.width, t.height), (262.0, 568.0));
    }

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
    fn raccourcis_signes() {
        let u = |s: &str| Url::parse(s).unwrap();
        assert_eq!(raccourci("k1", &u("lumen-nav://k1/nouveau")).as_deref(), Some("nouveau"));
        assert_eq!(raccourci("k1", &u("lumen-nav://k1/zoom+")).as_deref(), Some("zoom+"));
        assert!(raccourci("k1", &u("lumen-nav://k2/nouveau")).is_none(), "mauvais jeton");
        assert!(raccourci("k1", &u("lumen-nav://k1/effacer_historique")).is_none(), "action non autorisée");
        assert!(raccourci("k1", &u("lumen-nav://k1/bloqueur")).is_none(), "une page ne peut pas couper le bloqueur");
        assert_eq!(raccourci("k1", &u("lumen-nav://k1/son1")).as_deref(), Some("son1"));
        assert!(raccourci("k1", &u("https://k1/nouveau")).is_none());
        assert!(script_page("k1", false).contains("const T=\"k1\",DEV=false"));
        assert!(script_page("k1", true).contains("__lumenDev"));
        assert_eq!(raccourci("k1", &u("lumen-nav://k1/inspecter")).as_deref(), Some("inspecter"));
        assert!(raccourci("k1", &u("lumen-nav://k1/mode_dev")).is_none(), "une page ne peut pas changer les réglages");
        let (a, b) = (jeton(), jeton());
        assert_ne!(a, b);
        assert_eq!(a.len(), 33);
        assert!(raccourci(&a, &u(&format!("lumen-nav://{a}/fermer"))).is_some());
    }

    #[test]
    fn historique_et_favoris() {
        let mut d = Donnees::default();
        d.visiter("https://a.fr/", "A", 1);
        d.visiter("https://a.fr/", "", 2);
        d.visiter("about:blank", "", 3);
        d.visiter("https://b.fr/", "", 4);
        assert_eq!(d.historique.len(), 2);
        assert_eq!(d.historique[1].t, 2);
        assert_eq!(d.historique[1].titre, "A");
        assert!(d.titrer("https://b.fr/", "B"));
        assert!(!d.titrer("https://b.fr/", "B"));
        assert_eq!(d.historique[0].titre, "B");
        assert!(d.basculer_favori("https://a.fr/", "A"));
        assert!(!d.basculer_favori("https://a.fr/", "A"));
        assert!(d.favoris.is_empty());
        let j: Donnees = serde_json::from_str(r#"{"favoris":[{"url":"https://x.fr/","titre":"X"}]}"#).unwrap();
        assert_eq!(j.favoris.len(), 1);
        assert!(!j.barre_favoris);
    }

    #[test]
    fn sites_et_suggestions() {
        assert_eq!(site_de("https://www.LeMonde.fr/a?b").as_deref(), Some("lemonde.fr"));
        assert_eq!(site_de("file:///x"), None);
        assert_eq!(lire_suggestions(r#"["chat",["chat","chat noir","chaton"]]"#, "chat"), vec!["chat noir", "chaton"]);
        assert!(lire_suggestions("<html>", "x").is_empty());
        let u = adresse_suggestions("google", "café & thé");
        assert!(u.as_str().starts_with("https://suggestqueries.google.com/complete/search?client=firefox&hl=fr&q=caf"));
        assert_eq!(u.query_pairs().find(|(k, _)| k == "q").unwrap().1, "café & thé");
        assert_eq!(adresse_suggestions("bing", "x").query_pairs().find(|(k, _)| k == "query").unwrap().1, "x");
        let mut d = Donnees::default();
        assert!(d.reglages.bloqueur && d.reglages.suggestions);
        assert!(!d.basculer_exception("a.fr"));
        assert!(d.basculer_exception("a.fr"));
        let j: Donnees = serde_json::from_str(r#"{"reglages":{"suggestions":false}}"#).unwrap();
        assert!(j.reglages.bloqueur && !j.reglages.suggestions);
    }

    #[test]
    fn fichiers_a_telecharger() {
        let u = |s: &str| Url::parse(s).unwrap();
        assert!(est_fichier(&u("https://dl.google.com/chrome/mac/universal/stable/GGRO/googlechrome.dmg")));
        assert!(est_fichier(&u("https://exemple.fr/a/Setup.EXE?x=1")));
        assert!(!est_fichier(&u("https://exemple.fr/page.html")));
        assert!(!est_fichier(&u("https://www.google.com/intl/fr/chrome/")));
    }

    #[test]
    fn dossier_relatif() {
        let h = Path::new("/home/u");
        assert_eq!(relatif(h, Path::new("/home/u/Téléchargements")), Some(vec!["Téléchargements".to_string()]));
        assert_eq!(relatif(h, Path::new("/tmp")), None);
        assert_eq!(rel_txt(h, Path::new("/home/u/A/b.txt")).as_deref(), Some("A/b.txt"));
    }

    #[test]
    fn deux_telechargements_du_meme_nom() {
        let d = tempfile::tempdir().unwrap();
        // Le premier n'est pas fini : son fichier n'existe pas encore.
        let un = libre(d.path(), "facture.pdf", &[]);
        assert_eq!(libre(d.path(), "facture.pdf", &[un.clone()]), d.path().join("facture (2).pdf"));
        assert_eq!(libre(d.path(), "facture.pdf", &[un, d.path().join("facture (2).pdf")]), d.path().join("facture (3).pdf"));
        // Un nom trop long garde son extension et peut être écrit.
        let p = libre(d.path(), &format!("{}.jpg", "é".repeat(200)), &[]);
        std::fs::write(&p, "").unwrap();
        assert!(p.to_string_lossy().ends_with(".jpg"));
        std::fs::write(libre(d.path(), &format!("{}.jpg", "é".repeat(200)), &[]), "").unwrap();
    }

    #[test]
    fn noms_uniques() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(unique(d.path(), "photo.jpg"), d.path().join("photo.jpg"));
        std::fs::write(d.path().join("photo.jpg"), b"").unwrap();
        assert_eq!(unique(d.path(), "photo.jpg"), d.path().join("photo (2).jpg"));
        assert_eq!(unique(d.path(), "../a/b:c"), d.path().join("_a_b_c"));
        assert_eq!(unique(d.path(), ".."), d.path().join("telechargement"));
        assert_eq!(unique(d.path(), "facture\u{202e}fdp.exe"), d.path().join("facturefdp.exe"), "un programme ne peut pas passer pour un PDF");
    }
}
