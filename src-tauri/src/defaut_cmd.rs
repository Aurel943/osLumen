//! Applis par défaut (session Linux) : quelle appli ouvre quel type de fichier ou de lien, pour Lumen OS et pour
//! toutes les autres applis (norme freedesktop, fichier « mimeapps.list »). Et l'inverse : une autre appli qui ouvre
//! un fichier ou un lien le confie à Lumen OS, par « lumen-os --ouvrir » et une prise locale réservée à la session.

use crate::apps_cmd::{linux_dirs, unescape_value};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Entrée de Lumen OS (linux/lumen-os-ouvrir.desktop).
pub const LUMEN: &str = "lumen-os-ouvrir.desktop";

/// Catégories de Paramètres : le premier type sert à trouver les applis capables, tous sont changés ensemble.
const CATEGORIES: [(&str, &[&str]); 11] = [
    ("web", &["x-scheme-handler/https", "x-scheme-handler/http", "text/html", "application/xhtml+xml"]),
    ("mail", &["x-scheme-handler/mailto"]),
    ("dossier", &["inode/directory"]),
    ("pdf", &["application/pdf"]),
    ("image", &["image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/svg+xml"]),
    ("audio", &["audio/mpeg", "audio/ogg", "audio/flac", "audio/x-wav", "audio/mp4", "audio/aac", "audio/x-vorbis+ogg", "audio/x-opus+ogg"]),
    ("video", &["video/mp4", "video/webm", "video/x-matroska", "video/quicktime", "video/x-msvideo", "video/mpeg", "video/ogg"]),
    ("texte", &["text/plain", "text/markdown"]),
    ("doc", &["application/vnd.oasis.opendocument.text", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword"]),
    ("tableur", &["application/vnd.oasis.opendocument.spreadsheet", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel"]),
    ("agenda", &["text/calendar"]),
];

#[derive(Clone, Debug, PartialEq)]
pub struct Appli { pub id: String, pub nom: String, pub exec: String, pub mimes: Vec<String> }

/// Entrée d'une appli : contrairement au menu Démarrer, celles qui ne servent qu'à ouvrir des fichiers comptent aussi.
pub fn lire_entree(id: &str, t: &str) -> Option<Appli> {
    let (mut dedans, mut v) = (false, HashMap::new());
    for l in t.lines().map(str::trim) {
        if l.starts_with('[') { dedans = l == "[Desktop Entry]"; continue; }
        if let (true, Some((k, x))) = (dedans, l.split_once('=')) { v.entry(k.trim().to_string()).or_insert_with(|| x.trim().to_string()); }
    }
    if v.get("Type").map(String::as_str) != Some("Application") || v.get("Hidden").is_some_and(|h| h == "true") || v.get("Terminal").is_some_and(|h| h == "true") { return None; }
    let mimes: Vec<String> = v.get("MimeType")?.split(';').map(str::trim).filter(|s| !s.is_empty()).map(String::from).collect();
    Some(Appli { id: id.into(), nom: v.get("Name[fr]").or_else(|| v.get("Name"))?.clone(), exec: unescape_value(v.get("Exec")?), mimes })
}

fn applis() -> Vec<Appli> {
    let mut vus = std::collections::HashSet::new();
    let mut out = Vec::new();
    for d in linux_dirs() {
        for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
            let id = e.file_name().to_string_lossy().into_owned();
            if !id.ends_with(".desktop") || !vus.insert(id.clone()) { continue; }
            if let Some(a) = std::fs::read_to_string(e.path()).ok().and_then(|t| lire_entree(&id, &t)) {
                let prog = crate::apps_cmd::split_exec(&a.exec);
                if prog.first().is_some_and(|p| p.starts_with('/') && Path::new(p).is_file() || crate::exe_cmd::which(p).is_some()) { out.push(a); }
            }
        }
    }
    out.sort_by_key(|a| a.nom.to_lowercase());
    out
}

/// Choix d'un fichier mimeapps.list, section [Default Applications].
pub fn lire_choix(t: &str) -> HashMap<String, Vec<String>> {
    let mut dedans = false;
    let mut m = HashMap::new();
    for l in t.lines().map(str::trim) {
        if l.starts_with('[') { dedans = l == "[Default Applications]"; continue; }
        if let (true, Some((k, v))) = (dedans, l.split_once('=')) {
            m.entry(k.trim().to_string()).or_insert_with(|| v.split(';').map(str::trim).filter(|s| !s.is_empty()).map(String::from).collect());
        }
    }
    m
}

/// Change l'appli de plusieurs types sans toucher au reste du fichier.
pub fn fixer(t: &str, types: &[&str], id: &str) -> String {
    let mut out: Vec<String> = Vec::new();
    let mut dedans = false;
    let mut place = None;
    for l in t.lines() {
        let n = l.trim();
        if n.starts_with('[') { dedans = n == "[Default Applications]"; if dedans && place.is_none() { place = Some(out.len() + 1); } }
        else if dedans && n.split_once('=').is_some_and(|(k, _)| types.contains(&k.trim())) { continue; }
        out.push(l.to_string());
    }
    let i = place.unwrap_or_else(|| { if out.last().is_some_and(|l| !l.is_empty()) { out.push(String::new()); } out.push("[Default Applications]".into()); out.len() });
    for (n, k) in types.iter().enumerate() { out.insert(i + n, format!("{k}={id}")); }
    out.join("\n") + "\n"
}

fn config() -> PathBuf {
    std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".config")).join("mimeapps.list")
}
/// Choix de la personne, puis ceux livrés avec Lumen OS.
fn choix() -> Vec<HashMap<String, Vec<String>>> {
    [config(), "/usr/share/applications/lumen-mimeapps.list".into()].iter().filter_map(|p| std::fs::read_to_string(p).ok()).map(|t| lire_choix(&t)).collect()
}
/// Appli choisie pour un type : la première encore installée.
fn actuelle(c: &[HashMap<String, Vec<String>>], l: &[Appli], mime: &str) -> Option<String> {
    c.iter().filter_map(|m| m.get(mime)).flatten().find(|id| l.iter().any(|a| &a.id == *id)).cloned()
}

#[derive(Serialize)]
pub struct Choisie { id: String, nom: String }
#[derive(Serialize)]
pub struct Categorie { cle: String, /** « lumen » pour Lumen OS, vide si rien n'est choisi. */ actuel: String, applis: Vec<Choisie> }

fn propre(id: String) -> String { if id == LUMEN { "lumen".into() } else { id } }

/// Applis par défaut, par catégorie ; rien hors de la session Lumen OS.
#[tauri::command]
pub async fn defauts_get() -> Vec<Categorie> {
    if !std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") { return vec![]; }
    tauri::async_runtime::spawn_blocking(|| {
        let (l, c) = (applis(), choix());
        CATEGORIES.iter().map(|(cle, types)| {
            let applis: Vec<Choisie> = l.iter().filter(|a| a.mimes.iter().any(|m| m == types[0])).map(|a| Choisie { id: propre(a.id.clone()), nom: a.nom.clone() }).collect();
            // Aucun choix fait, une seule appli capable : c'est elle qui s'ouvre.
            let seule = if applis.len() == 1 { applis[0].id.clone() } else { String::new() };
            Categorie { cle: cle.to_string(), actuel: actuelle(&c, &l, types[0]).map(propre).unwrap_or(seule), applis }
        }).filter(|c| !c.applis.is_empty()).collect()
    }).await.unwrap_or_default()
}

fn changer(types: &[&str], id: &str) -> Result<(), String> {
    let id = if id == "lumen" { LUMEN } else { id };
    if !applis().iter().any(|a| a.id == id) { return Err("Cette appli n’est plus installée.".into()); }
    let p = config();
    let t = match std::fs::read_to_string(&p) { Ok(t) => t, Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(), Err(e) => return Err(format!("Réglage impossible à lire : {e}")) };
    if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); }
    crate::sur::ecrire(&p, fixer(&t, types, id).as_bytes(), None).map_err(|e| format!("Réglage impossible à enregistrer : {}", crate::files_cmd::io_text(&e)))
}

#[tauri::command]
pub async fn defaut_set(cle: String, id: String) -> Result<(), String> {
    let (_, types) = CATEGORIES.iter().find(|(c, _)| *c == cle).ok_or("catégorie inconnue")?;
    tauri::async_runtime::spawn_blocking(move || changer(types, &id)).await.map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------- ouvrir avec…

/// Type d'un fichier d'après son nom et la base du système (/usr/share/mime/globs2 : « poids:type:motif »).
pub fn type_de(nom: &str, globs: &str) -> Option<String> {
    let n = nom.to_lowercase();
    let mut mieux: Option<(u32, usize, &str)> = None;
    for l in globs.lines().filter(|l| !l.starts_with('#')) {
        let mut c = l.splitn(4, ':');
        let (Some(p), Some(t), Some(g)) = (c.next(), c.next(), c.next()) else { continue };
        let ok = match g.strip_prefix('*') { Some(s) => !s.contains(['*', '[', '?']) && n.ends_with(&s.to_lowercase()), None => n == g.to_lowercase() };
        let p: u32 = p.parse().unwrap_or(0);
        if ok && mieux.is_none_or(|(q, k, _)| (p, g.len()) > (q, k)) { mieux = Some((p, g.len(), t)); }
    }
    mieux.map(|m| m.2.to_string())
}

/// Le type et ceux dont il dérive : un script s'ouvre aussi avec un éditeur de texte.
fn famille(t: &str) -> Vec<String> {
    let sous = std::fs::read_to_string("/usr/share/mime/subclasses").unwrap_or_default();
    let mut v = vec![t.to_string()];
    let mut i = 0;
    while i < v.len() && v.len() < 12 {
        for l in sous.lines() { if let Some((a, b)) = l.split_once(' ') { if a == v[i] && !v.iter().any(|x| x == b) { v.push(b.into()); } } }
        i += 1;
    }
    if t.starts_with("text/") && !v.iter().any(|x| x == "text/plain") { v.push("text/plain".into()); }
    v
}
fn mime_fichier(p: &Path) -> Option<String> {
    if p.is_dir() { return Some("inode/directory".into()); }
    type_de(&p.file_name()?.to_string_lossy(), &std::fs::read_to_string("/usr/share/mime/globs2").unwrap_or_default())
}

/// Ligne de commande d'une appli pour ce fichier : %f, %F, %u et %U sont remplacés, ou le chemin est ajouté à la fin.
pub fn commande(exec: &str, cible: &str) -> Vec<String> {
    let avec = crate::apps_cmd::split_exec(&exec.replace("%%", "\u{1}").replace("%f", "\u{2}").replace("%F", "\u{2}").replace("%u", "\u{2}").replace("%U", "\u{2}"));
    let mut mis = false;
    let mut v: Vec<String> = avec.iter().map(|a| { if a.contains('\u{2}') { mis = true; } a.replace('\u{2}', cible).replace('\u{1}', "%") }).collect();
    // « @@u %U @@ » : marques de Flatpak, à laisser en place autour du fichier.
    if !mis { v.push(cible.into()); }
    v
}

#[derive(Serialize)]
pub struct Ouvrir { applis: Vec<Choisie>, actuel: String, /** Type reconnu : « toujours ouvrir avec » est possible. */ connu: bool }

#[tauri::command]
pub async fn ouvrir_avec_liste(app: tauri::AppHandle, path: String) -> Result<Ouvrir, String> {
    let p = crate::files_cmd::resolve(&app, &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let m = mime_fichier(&p);
        let f = m.as_deref().map(famille).unwrap_or_default();
        let (l, c) = (applis(), choix());
        let rang = |a: &Appli| f.iter().position(|t| a.mimes.contains(t));
        let mut v: Vec<(usize, &Appli)> = l.iter().filter_map(|a| rang(a).map(|r| (r, a))).collect();
        v.sort_by_key(|(r, _)| *r);
        Ouvrir { connu: m.is_some(), actuel: m.and_then(|m| actuelle(&c, &l, &m)).map(propre).unwrap_or_default(),
            applis: v.into_iter().map(|(_, a)| Choisie { id: propre(a.id.clone()), nom: a.nom.clone() }).collect() }
    }).await.map_err(|e| e.to_string())
}

/// Ouvre un fichier avec une appli installée ; `toujours` : elle devient celle de ce type de fichier.
#[tauri::command]
pub async fn ouvrir_avec(app: tauri::AppHandle, path: String, id: String, toujours: bool) -> Result<(), String> {
    let p = crate::files_cmd::resolve(&app, &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        if toujours {
            let m = mime_fichier(&p).ok_or("Ce type de fichier n’est pas connu de l’ordinateur.")?;
            // Un type d'une catégorie de Paramètres entraîne toute la catégorie : tous les sons, toutes les images…
            let seul = [m.as_str()];
            let types = CATEGORIES.iter().find(|(_, t)| t.contains(&m.as_str())).map(|(_, t)| *t).unwrap_or(&seul);
            changer(types, &id)?;
        }
        if id == "lumen" { return Ok(()); }
        let a = applis().into_iter().find(|a| a.id == id).ok_or("Cette appli n’est plus installée.")?;
        lancer(&a, &p.to_string_lossy())
    }).await.map_err(|e| e.to_string())?
}

/// Ouvre un fichier avec l'appli choisie pour son type ; faux si aucune ne l'est.
pub fn ouvrir_defaut(p: &Path) -> bool {
    let l = applis();
    mime_fichier(p).and_then(|m| actuelle(&choix(), &l, &m)).and_then(|id| l.iter().find(|a| a.id == id && id != LUMEN)).is_some_and(|a| lancer(a, &p.to_string_lossy()).is_ok())
}

fn lancer(a: &Appli, cible: &str) -> Result<(), String> {
    let mut c = crate::confid::commande(a.id.trim_end_matches(".desktop"), &commande(&a.exec, cible));
    if let Some(h) = std::env::var_os("HOME") { c.current_dir(h); }
    crate::exe_cmd::spawn(c)
}

/// Protocole d'un lien fait pour une appli (« discord:… », « zoommtg:… », « mailto:… »). None : adresse web, fichier, ou
/// protocole interne d'un moteur web, que jamais une page ne doit pouvoir confier à une autre appli.
pub fn protocole(url: &str) -> Option<String> {
    let p = url.split_once(':')?.0.to_ascii_lowercase();
    let forme = p.len() <= 40 && p.starts_with(|c: char| c.is_ascii_alphabetic()) && p.chars().all(|c| c.is_ascii_alphanumeric() || "+-.".contains(c));
    const INTERNES: [&str; 20] = ["http", "https", "file", "ftp", "about", "data", "blob", "javascript", "vbscript", "ws", "wss", "tauri", "asset", "ipc", "webkit", "resource", "view-source", "chrome", "intent", "lumen-nav"];
    (forme && url.len() <= 8192 && !url.chars().any(char::is_control) && !INTERNES.contains(&p.as_str())).then_some(p)
}
/// Appli installée qui ouvre ce protocole : celle qui est choisie, sinon la première.
fn pour_protocole(p: &str) -> Option<Appli> {
    let (m, l) = (format!("x-scheme-handler/{p}"), applis());
    let id = actuelle(&choix(), &l, &m);
    l.into_iter().filter(|a| a.id != LUMEN && a.mimes.contains(&m)).min_by_key(|a| id.as_ref() != Some(&a.id))
}
/// Nom de l'appli qui ouvrirait ce lien.
pub fn appli_du_lien(url: &str) -> Option<String> { pour_protocole(&protocole(url)?).map(|a| a.nom) }
/// Ouvre le lien avec son appli.
pub fn ouvrir_lien(url: &str) -> Result<(), String> {
    let a = protocole(url).and_then(|p| pour_protocole(&p)).ok_or("aucune appli installée n’ouvre ce lien")?;
    lancer(&a, url)
}

/// Ouvre une adresse web avec le navigateur choisi ; faux si c'est celui de Lumen OS, ou s'il n'y en a pas d'autre.
#[tauri::command]
pub async fn web_defaut_ouvre(url: String) -> bool {
    if !std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") { return false; }
    let vide = url.is_empty();
    if !vide && !["http://", "https://"].iter().any(|p| url.starts_with(p)) { return false; }
    tauri::async_runtime::spawn_blocking(move || {
        let l = applis();
        let Some(id) = actuelle(&choix(), &l, "x-scheme-handler/https").filter(|i| i != LUMEN) else { return false };
        let Some(a) = l.iter().find(|a| a.id == id) else { return false };
        if !vide { return lancer(a, &url).is_ok(); }
        // Sans adresse : une nouvelle fenêtre, comme depuis le menu Démarrer.
        crate::exe_cmd::spawn(crate::confid::commande(a.id.trim_end_matches(".desktop"), &crate::apps_cmd::split_exec(&a.exec))).is_ok()
    }).await.unwrap_or(false)
}

// ---------------------------------------------------------------- lumen-os --ouvrir

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "type", content = "valeur", rename_all = "lowercase")]
pub enum Cible { Web(String), /** Chemin depuis le dossier personnel. */ Fichier(Vec<String>), Ailleurs(String), Refus(String) }

pub(crate) fn decoder(s: &str) -> String {
    let (b, mut o, mut i) = (s.as_bytes(), Vec::new(), 0);
    while i < b.len() {
        let h = (b[i] == b'%').then(|| s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())).flatten();
        match h { Some(v) => { o.push(v); i += 3; } None => { o.push(b[i]); i += 1; } }
    }
    String::from_utf8_lossy(&o).into_owned()
}

/// Ce qu'une autre appli demande d'ouvrir : page web ou fichier. Jamais un programme.
pub fn cible(a: &str, home: &Path) -> Cible {
    let bas = a.to_ascii_lowercase();
    if bas.starts_with("http://") || bas.starts_with("https://") { return Cible::Web(a.into()); }
    let p = if bas.starts_with("file://") { decoder(a[7..].find('/').map(|i| &a[7 + i..]).unwrap_or_default()) } else { a.to_string() };
    let p = PathBuf::from(p);
    if !p.is_absolute() || p.components().any(|c| c == std::path::Component::ParentDir) { return Cible::Refus(a.into()); }
    if p.extension().is_some_and(|e| ["exe", "msi", "deb", "appimage", "desktop", "sh"].iter().any(|x| e.eq_ignore_ascii_case(x))) { return Cible::Refus(a.into()); }
    match p.strip_prefix(home) {
        Ok(r) if !r.components().any(|c| c.as_os_str().to_string_lossy().starts_with('.')) => Cible::Fichier(r.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect()),
        _ => Cible::Ailleurs(p.to_string_lossy().into_owned()),
    }
}

#[cfg(unix)]
fn prise() -> Option<PathBuf> { std::env::var_os("LUMEN_DOSSIER").map(|d| PathBuf::from(d).join("ouvrir.sock")) }

/// « lumen-os --ouvrir fichier… » : confie les fichiers et adresses à la session en cours, puis s'arrête.
/// Renvoie le code de sortie, ou None si ce n'est pas ce qui est demandé.
pub fn client() -> Option<i32> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if a.first().map(String::as_str) != Some("--ouvrir") { return None; }
    #[cfg(unix)]
    {
        use std::io::Write;
        let ici = std::env::current_dir().unwrap_or_default();
        let l: Vec<String> = a[1..].iter().map(|x| if x.contains("://") || x.starts_with('/') { x.clone() } else { ici.join(x).to_string_lossy().into_owned() }).collect();
        let p = prise().or_else(|| std::env::var_os("XDG_RUNTIME_DIR").map(|d| PathBuf::from(d).join("lumen-os/ouvrir.sock")));
        let ok = p.and_then(|p| std::os::unix::net::UnixStream::connect(p).ok()).is_some_and(|mut s| s.write_all(l.join("\n").as_bytes()).is_ok());
        if !ok { eprintln!("lumen-os : aucune session Lumen OS ouverte"); }
        Some(if ok { 0 } else { 1 })
    }
    #[cfg(not(unix))]
    { Some(1) }
}

/// Écoute les demandes des autres applis de la session. Le dossier de la prise n'est lisible que par le compte.
pub fn ecouter(app: &tauri::AppHandle) {
    #[cfg(unix)]
    {
        use std::io::Read;
        use tauri::Emitter;
        let Some(p) = prise() else { return };
        let _ = std::fs::remove_file(&p);
        let Ok(l) = std::os::unix::net::UnixListener::bind(&p) else { return };
        let app = app.clone();
        let home = PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
        std::thread::spawn(move || for s in l.incoming().flatten() {
            let _ = s.set_read_timeout(Some(std::time::Duration::from_secs(2)));
            let mut t = String::new();
            if s.take(64 * 1024).read_to_string(&mut t).is_err() { continue; }
            let v: Vec<Cible> = t.lines().filter(|l| !l.is_empty()).take(20).map(|l| cible(l, &home)).collect();
            let _ = app.emit_to("main", "lumen:ouvrir", v);
        });
    }
    #[cfg(not(unix))]
    let _ = app;
}

/// Fichier hors du dossier personnel (pièce jointe d'un courriel…) : copié dans Téléchargements, sans rien remplacer.
/// Renvoie son chemin depuis le dossier personnel.
#[tauri::command]
pub async fn rapatrier(app: tauri::AppHandle, chemin: String) -> Result<Vec<String>, String> {
    use tauri::Manager;
    let d = app.path().download_dir().map_err(|e| e.to_string())?;
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let src = PathBuf::from(&chemin);
        let m = std::fs::metadata(&src).map_err(|_| "Fichier introuvable.")?;
        if !m.is_file() { return Err("Seuls les fichiers de votre dossier personnel s’ouvrent ici.".into()); }
        let (tige, ext) = (src.file_stem().unwrap_or_default().to_string_lossy().into_owned(), src.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default());
        let _ = std::fs::create_dir_all(&d);
        for n in 1..1000 {
            let q = d.join(if n == 1 { format!("{tige}{ext}") } else { format!("{tige} ({n}){ext}") });
            // Déjà copié la fois d'avant : on rouvre le même.
            if q.exists() { if meme(&src, &q) { return depuis(&home, &q); } continue; }
            std::fs::copy(&src, &q).map_err(|e| format!("Copie impossible : {e}"))?;
            return depuis(&home, &q);
        }
        Err("Copie impossible.".into())
    }).await.map_err(|e| e.to_string())?
}
fn depuis(home: &Path, p: &Path) -> Result<Vec<String>, String> {
    Ok(p.strip_prefix(home).map_err(|_| "Dossier Téléchargements hors du dossier personnel.")?.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect())
}
fn meme(a: &Path, b: &Path) -> bool {
    let t = |p: &Path| std::fs::metadata(p).map(|m| m.len()).unwrap_or(u64::MAX);
    t(a) == t(b) && t(a) < 50 << 20 && std::fs::read(a).ok() == std::fs::read(b).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mimeapps_garde_le_reste() {
        let t = "[Added Associations]\nimage/png=gimp.desktop;\n\n[Default Applications]\nimage/png=eog.desktop\ntext/plain=gedit.desktop\n";
        let n = fixer(t, &["image/png", "image/jpeg"], "vlc.desktop");
        let c = lire_choix(&n);
        assert_eq!(c["image/png"], ["vlc.desktop"]);
        assert_eq!(c["image/jpeg"], ["vlc.desktop"]);
        assert_eq!(c["text/plain"], ["gedit.desktop"]);
        assert!(n.contains("[Added Associations]\nimage/png=gimp.desktop;"));
        assert_eq!(fixer(&n, &["image/png", "image/jpeg"], "vlc.desktop").lines().count(), n.lines().count());
        assert_eq!(lire_choix(&fixer("", &["a/b"], "x.desktop"))["a/b"], ["x.desktop"]);
    }

    #[test]
    fn liens_vers_une_appli() {
        assert_eq!(protocole("discord://-/channels/1").as_deref(), Some("discord"));
        assert_eq!(protocole("ZoomMtg://zoom.us/join?confno=1").as_deref(), Some("zoommtg"));
        assert_eq!(protocole("mailto:a@b.fr").as_deref(), Some("mailto"));
        for u in ["https://a.fr", "file:///etc/passwd", "javascript:alert(1)", "lumen-nav://x/y", "--option", "pas un lien", "-x:y", "tg:a\nb"] { assert_eq!(protocole(u), None, "{u}"); }
    }

    #[test]
    fn entree_et_commande() {
        let a = lire_entree("vlc.desktop", "[Desktop Entry]\nType=Application\nName=VLC\nExec=/usr/bin/vlc --started-from-file %U\nMimeType=video/mp4;audio/mpeg;\nNoDisplay=true\n[Desktop Action x]\nExec=non\n").unwrap();
        assert_eq!(a.mimes, ["video/mp4", "audio/mpeg"]);
        assert_eq!(commande(&a.exec, "/home/a/mon film.mp4"), ["/usr/bin/vlc", "--started-from-file", "/home/a/mon film.mp4"]);
        assert_eq!(commande("gimp", "/x.png"), ["gimp", "/x.png"]);
        assert_eq!(commande("flatpak run --file-forwarding org.x @@u %U @@", "/x"), ["flatpak", "run", "--file-forwarding", "org.x", "@@u", "/x", "@@"]);
        assert_eq!(lire_entree("a", "[Desktop Entry]\nType=Application\nName=A\nExec=a\n"), None);
    }

    #[test]
    fn type_d_apres_le_nom() {
        let g = "# x\n50:application/pdf:*.pdf\n50:application/gzip:*.gz\n50:application/x-compressed-tar:*.tar.gz\n50:text/x-makefile:makefile\n";
        assert_eq!(type_de("Facture.PDF", g).as_deref(), Some("application/pdf"));
        assert_eq!(type_de("a.tar.gz", g).as_deref(), Some("application/x-compressed-tar"));
        assert_eq!(type_de("Makefile", g).as_deref(), Some("text/x-makefile"));
        assert_eq!(type_de("sans", g), None);
    }

    #[test]
    fn cibles_venues_des_autres_applis() {
        let h = Path::new("/home/marie");
        assert_eq!(cible("https://exemple.org/a?b", h), Cible::Web("https://exemple.org/a?b".into()));
        assert_eq!(cible("file:///home/marie/Images/%C3%A9t%C3%A9%202026.png", h), Cible::Fichier(vec!["Images".into(), "été 2026.png".into()]));
        assert_eq!(cible("/tmp/piece.pdf", h), Cible::Ailleurs("/tmp/piece.pdf".into()));
        assert_eq!(cible("/home/marie/.ssh/id", h), Cible::Ailleurs("/home/marie/.ssh/id".into()));
        for p in ["x.exe", "x.deb", "x.AppImage"] { assert!(matches!(cible(&format!("/home/marie/{p}"), h), Cible::Refus(_)), "{p}"); }
        assert!(matches!(cible("/home/marie/../root/x", h), Cible::Refus(_)));
        assert!(matches!(cible("javascript:alert(1)", h), Cible::Refus(_)));
    }
}
