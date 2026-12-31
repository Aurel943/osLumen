//! Dossiers système dans Fichiers (« systeme:/etc/fstab ») : lecture seule, avec les droits de la personne.
//! Seules les commandes qui lisent passent par `resolve_lecture` ; toutes les autres gardent `files_cmd::resolve`,
//! qui ne connaît pas ces chemins : rien ne peut y être écrit, déplacé, supprimé ni lancé par ici.

use serde::Serialize;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

/// Premier élément d'un chemin système (même valeur dans src/fs/disks.ts).
pub const PREFIX: &str = "systeme:";
/// Plus gros fichier lu en entier : au-delà, l'interface se figerait.
const MAX: u64 = 50 << 20;

pub fn est_systeme(path: &str) -> bool { path == PREFIX || path.strip_prefix(PREFIX).is_some_and(|r| r.starts_with('/')) }

/// Vrai chemin d'un élément système existant, raccourcis suivis (/bin, /etc/os-release…).
pub fn resolve(path: &str) -> Result<PathBuf, String> {
    if !cfg!(target_os = "linux") { return Err("disponible sous Linux".into()); }
    if !est_systeme(path) || path.contains('\0') { return Err("chemin refusé".into()); }
    let reste = Path::new(path[PREFIX.len()..].trim_start_matches('/'));
    if !reste.components().all(|c| matches!(c, Component::Normal(_))) { return Err("chemin refusé".into()); }
    Path::new("/").join(reste).canonicalize().map_err(|e| texte(&e))
}

/// Élément à lire seulement : du dossier personnel, d'un disque ou du système.
pub fn resolve_lecture(app: &tauri::AppHandle, path: &str) -> Result<PathBuf, String> {
    if est_systeme(path) { resolve(path) } else { crate::files_cmd::resolve(app, path) }
}

fn texte(e: &std::io::Error) -> String {
    match e.kind() {
        std::io::ErrorKind::NotFound => "introuvable".into(),
        std::io::ErrorKind::PermissionDenied => "réservé à l’administrateur".into(),
        _ => crate::files_cmd::io_text(e),
    }
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Element { nom: String, dossier: bool, /** Raccourci : la recherche ne le suit pas. */ lien: bool, taille: u64, modifie: i64 }

/// Un raccourci cassé reste montré, comme un fichier vide.
fn element(p: &Path, nom: String) -> Option<Element> {
    let l = p.symlink_metadata().ok()?;
    let m = p.metadata().unwrap_or_else(|_| l.clone());
    let modifie = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as i64);
    Some(Element { nom, dossier: m.is_dir(), lien: l.is_symlink(), taille: if m.is_file() { m.len() } else { 0 }, modifie })
}
fn lister(d: &Path) -> Result<Vec<Element>, String> {
    if !d.is_dir() { return Err("ce n’est pas un dossier".into()); }
    Ok(std::fs::read_dir(d).map_err(|e| texte(&e))?.flatten().filter_map(|e| element(&e.path(), e.file_name().to_string_lossy().into_owned())).collect())
}
/// Fichiers ordinaires seulement : un périphérique ou un tube ferait attendre sans fin.
fn lire(p: &Path) -> Result<Vec<u8>, String> {
    if !p.metadata().map_err(|e| texte(&e))?.is_file() { return Err("ce n’est pas un fichier ordinaire".into()); }
    let mut o = std::fs::OpenOptions::new();
    o.read(true);
    #[cfg(unix)]
    { use std::os::unix::fs::OpenOptionsExt; o.custom_flags(libc::O_NONBLOCK); }
    let mut b = Vec::new();
    // La taille annoncée ne suffit pas : les fichiers de /proc disent tous 0.
    o.open(p).and_then(|f| f.take(MAX + 1).read_to_end(&mut b)).map_err(|e| texte(&e))?;
    if b.len() as u64 > MAX { return Err("fichier trop gros pour être ouvert ici".into()); }
    Ok(b)
}

async fn a_part<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}
/// Contenu d'un dossier système, éléments cachés compris.
#[tauri::command]
pub async fn systeme_lister(path: String) -> Result<Vec<Element>, String> { a_part(move || lister(&resolve(&path)?)).await }
/// Un seul élément, ou rien s'il n'existe pas.
#[tauri::command]
pub async fn systeme_voir(path: String) -> Result<Option<Element>, String> {
    a_part(move || Ok(resolve(&path).ok().and_then(|p| element(&p, path.rsplit('/').next().unwrap_or_default().into())))).await
}
#[tauri::command]
pub async fn systeme_lire(path: String) -> Result<tauri::ipc::Response, String> { a_part(move || lire(&resolve(&path)?)).await.map(tauri::ipc::Response::new) }

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn chemins_systeme() {
        assert_eq!(resolve("systeme:").unwrap(), Path::new("/"));
        assert_eq!(resolve("systeme:/etc").unwrap(), Path::new("/etc"));
        for p in ["", "/etc", "etc", "systeme", "systeme:etc", "systeme:/etc/../root", "systeme:/etc/./passwd/..", "systeme:/etc\0", "disque:/etc"] { assert!(resolve(p).is_err(), "{p}"); }
        assert_eq!(resolve("systeme:/absent-lumen").unwrap_err(), "introuvable");
        // Les commandes qui écrivent ne connaissent que ceci : un chemin système y est refusé.
        let d = tempfile::tempdir().unwrap();
        for p in ["systeme:", "systeme:/etc", "systeme:/etc/fstab"] { assert!(crate::trash_cmd::resolve_in_home(d.path(), p).is_err(), "{p}"); }
    }

    #[test]
    fn liste_avec_caches_et_raccourcis() {
        let d = tempfile::tempdir().unwrap();
        fs::create_dir(d.path().join("vrai")).unwrap();
        fs::write(d.path().join(".cache"), "123").unwrap();
        std::os::unix::fs::symlink("vrai", d.path().join("lien")).unwrap();
        std::os::unix::fs::symlink("absent", d.path().join("casse")).unwrap();
        let mut l = lister(d.path()).unwrap();
        l.sort_by(|a, b| a.nom.cmp(&b.nom));
        assert_eq!(l.iter().map(|e| (e.nom.as_str(), e.dossier, e.lien)).collect::<Vec<_>>(), [(".cache", false, false), ("casse", false, true), ("lien", true, true), ("vrai", true, false)]);
        assert_eq!(l[0].taille, 3);
        assert!(lister(&d.path().join(".cache")).is_err());
    }

    #[test]
    fn lit_sans_jamais_attendre() {
        assert!(!lire(Path::new("/proc/self/status")).unwrap().is_empty());
        let d = tempfile::tempdir().unwrap();
        let tube = d.path().join("tube");
        assert!(std::process::Command::new("mkfifo").arg(&tube).status().unwrap().success());
        assert!(lire(&tube).is_err() && lire(Path::new("/dev/zero")).is_err() && lire(d.path()).is_err());
        let gros = d.path().join("gros");
        fs::File::create(&gros).unwrap().set_len(MAX + 1).unwrap();
        assert!(lire(&gros).unwrap_err().contains("trop gros"));
    }
}
