//! Fichiers : tailles et dates d'un dossier, copie et déplacement entre le dossier personnel et un disque externe.
//! Les chemins viennent de l'interface (« Documents/x » ou « disque:NOM/x ») et sont vérifiés par `resolve`.

use crate::{drives_cmd, trash_cmd::resolve_in_home};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::Manager;

/// Racine (dossier personnel ou disque externe) et reste du chemin.
fn split(app: &tauri::AppHandle, path: &str) -> Result<(PathBuf, String), String> {
    if path.starts_with(drives_cmd::PREFIX) {
        let (seg, rest) = path.split_once('/').unwrap_or((path, ""));
        return Ok((drives_cmd::root_of(seg)?, rest.to_string()));
    }
    Ok((app.path().home_dir().map_err(|e| e.to_string())?, path.to_string()))
}

/// Chemin réel d'un élément existant, dans le dossier personnel ou sur un disque externe branché.
pub fn resolve(app: &tauri::AppHandle, path: &str) -> Result<PathBuf, String> {
    let (root, rest) = split(app, path)?;
    resolve_in_home(&root, &rest)
}

/// Comme `resolve`, mais accepte aussi la racine elle-même.
pub fn resolve_dir(app: &tauri::AppHandle, path: &str) -> Result<PathBuf, String> {
    let (root, rest) = split(app, path)?;
    let root = root.canonicalize().map_err(|_| "introuvable".to_string())?;
    if rest.is_empty() { return Ok(root); }
    let p = resolve_in_home(&root, &rest)?.canonicalize().map_err(|_| "introuvable".to_string())?;
    // Un lien symbolique ne doit pas mener hors de la racine.
    if !p.starts_with(&root) || !p.is_dir() { return Err("introuvable".into()); }
    Ok(p)
}

#[derive(Serialize)]
pub struct Detail { name: String, size: u64, mtime: i64 }

fn details(dir: &Path) -> Result<Vec<Detail>, String> {
    Ok(std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten().filter_map(|e| {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') { return None; }
        let m = e.metadata().ok()?;
        let mtime = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
        Some(Detail { name, size: if m.is_dir() { 0 } else { m.len() }, mtime })
    }).collect())
}

/// Taille et date de modification des éléments d'un dossier.
#[tauri::command]
pub async fn dir_details(app: tauri::AppHandle, path: String) -> Result<Vec<Detail>, String> {
    tauri::async_runtime::spawn_blocking(move || details(&resolve_dir(&app, &path)?)).await.map_err(|e| e.to_string())?
}

/// Place prise par un élément, avec tout ce qu'il contient.
#[derive(Serialize, Default, Debug)]
pub struct Mesure { taille: u64, fichiers: u64, dossiers: u64, /** Millisecondes ; 0 si inconnue. */ cree: i64, modifie: i64, /** Trop long à compter : au moins cette taille. */ partiel: bool }

fn mesurer(p: &Path, secondes: u64) -> Result<Mesure, String> {
    let ms = |t: std::io::Result<std::time::SystemTime>| t.ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as i64);
    let m = p.symlink_metadata().map_err(|e| e.to_string())?;
    let mut r = Mesure { cree: ms(m.created()), modifie: ms(m.modified()), ..Default::default() };
    if !m.is_dir() { r.taille = m.len(); r.fichiers = 1; return Ok(r); }
    let fin = std::time::Instant::now() + std::time::Duration::from_secs(secondes);
    let mut file = vec![p.to_path_buf()];
    while let Some(d) = file.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            // Un lien ne compte pas : ce qu'il montre est ailleurs.
            let Ok(m) = e.metadata() else { continue };
            if m.is_dir() { r.dossiers += 1; file.push(e.path()); } else if m.is_file() { r.fichiers += 1; r.taille += m.len(); }
        }
        if std::time::Instant::now() > fin { r.partiel = !file.is_empty(); break; }
    }
    Ok(r)
}
/// Taille complète, dates et nombre d'éléments, pour la fenêtre Propriétés.
#[tauri::command]
pub async fn fs_mesure(app: tauri::AppHandle, path: String) -> Result<Mesure, String> {
    tauri::async_runtime::spawn_blocking(move || mesurer(&resolve(&app, &path).or_else(|_| resolve_dir(&app, &path))?, 15)).await.map_err(|e| e.to_string())?
}

/// Copie un fichier par son contenu (les droits ne passent pas toujours sur une clé FAT) et garde sa date.
fn copy_file(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut a = std::fs::File::open(from)?;
    let mut b = std::fs::OpenOptions::new().write(true).create_new(true).open(to)?;
    std::io::copy(&mut a, &mut b)?;
    if let Ok(t) = a.metadata().and_then(|m| m.modified()) { let _ = b.set_modified(t); }
    // Droits (fichier exécutable…) : au mieux.
    if let Ok(m) = a.metadata() { let _ = b.set_permissions(m.permissions()); }
    b.sync_all()
}

/// Copie vers un téléphone : il n'accepte ni nom provisoire ni écriture morceau par morceau, GIO lui envoie chaque
/// fichier d'un bloc. Un fichier incomplet est retiré.
#[cfg(target_os = "linux")]
fn vers_telephone(from: &Path, to: &Path) -> Result<(), String> {
    if from.symlink_metadata().map_err(|e| io_text(&e))?.is_dir() {
        std::fs::create_dir(to).map_err(|e| io_text(&e))?;
        for e in std::fs::read_dir(from).map_err(|e| io_text(&e))?.flatten().filter(|e| !e.file_name().to_string_lossy().starts_with('.')) {
            vers_telephone(&e.path(), &to.join(e.file_name()))?;
        }
        return Ok(());
    }
    let (a, b) = (from.to_str().ok_or("nom refusé")?, to.to_str().ok_or("nom refusé")?);
    crate::ctl_cmd::ok_for("gio", &["copy", "--", a, b], 3600).map(|_| ()).map_err(|e| { let _ = std::fs::remove_file(to); e.lines().last().unwrap_or("échec").trim().to_string() })
}
#[cfg(target_os = "linux")]
fn sur_telephone(p: &Path) -> bool { let s = p.to_string_lossy(); s.starts_with("/run/user/") && (s.contains("/gvfs/mtp:host=") || s.contains("/gvfs/gphoto2:host=")) }

/// Copie récursive. `hidden` : emporte aussi les fichiers cachés (déplacement : rien ne doit être perdu).
fn copy_tree(from: &Path, to: &Path, hidden: bool) -> std::io::Result<()> {
    let m = from.symlink_metadata()?;
    if m.file_type().is_symlink() {
        if !hidden { return Ok(()); }
        #[cfg(unix)]
        return std::os::unix::fs::symlink(std::fs::read_link(from)?, to);
        #[cfg(not(unix))]
        return Err(std::io::Error::other("lien symbolique non pris en charge"));
    }
    if !m.is_dir() {
        if !m.is_file() { return Err(std::io::Error::other("fichier spécial non pris en charge")); }
        return copy_file(from, to);
    }
    std::fs::create_dir(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        if !hidden && e.file_name().to_string_lossy().starts_with('.') { continue; }
        copy_tree(&e.path(), &to.join(e.file_name()), hidden)?;
    }
    Ok(())
}

/// Retire ce qui vient d'être copié, sans les fichiers cachés laissés de côté.
#[cfg(target_os = "linux")]
fn retirer_copie(p: &Path) -> std::io::Result<()> {
    if !p.symlink_metadata()?.is_dir() { return std::fs::remove_file(p); }
    for e in std::fs::read_dir(p)?.flatten().filter(|e| !e.file_name().to_string_lossy().starts_with('.')) { retirer_copie(&e.path())?; }
    std::fs::remove_dir(p)
}

fn wipe(p: &Path) -> std::io::Result<()> {
    if p.symlink_metadata()?.is_dir() { std::fs::remove_dir_all(p) } else { std::fs::remove_file(p) }
}

pub(crate) fn io_text(e: &std::io::Error) -> String {
    match e.raw_os_error() {
        #[cfg(unix)]
        Some(libc::ENOSPC) => "plus assez de place sur le disque".into(),
        #[cfg(unix)]
        Some(libc::EFBIG) => "fichier trop gros pour ce disque (4 Go au plus sur une clé FAT32)".into(),
        #[cfg(unix)]
        Some(libc::EROFS) => "disque en lecture seule".into(),
        _ => e.to_string(),
    }
}

/// Copie ou déplace `from` sous `to`. La copie se fait sous un nom provisoire : en cas d'échec il ne reste rien
/// d'incomplet, et l'original n'est retiré qu'une fois la copie terminée.
pub fn transfer(from: &Path, to: &Path, cut: bool) -> Result<(), String> {
    if to.symlink_metadata().is_ok() { return Err("existe déjà".into()); }
    if to.starts_with(from) { return Err("un dossier ne peut pas aller dans lui-même".into()); }
    if cut && std::fs::rename(from, to).is_ok() { return Ok(()); }
    #[cfg(target_os = "linux")]
    if sur_telephone(to) {
        vers_telephone(from, to)?;
        // L'original part seulement si tout est arrivé ; ses fichiers cachés, non copiés, le retiennent.
        if cut { retirer_copie(from).map_err(|e| format!("copié, mais l’original n’a pas pu être retiré ({})", io_text(&e)))?; }
        return Ok(());
    }
    let name = to.file_name().ok_or("chemin refusé")?.to_string_lossy();
    let tmp = to.with_file_name(format!(".lumen-{}-{}", std::process::id(), name.chars().take(60).collect::<String>()));
    let _ = wipe(&tmp);
    if let Err(e) = copy_tree(from, &tmp, cut).and_then(|()| std::fs::rename(&tmp, to)) {
        let _ = wipe(&tmp);
        return Err(io_text(&e));
    }
    if cut { wipe(from).map_err(|e| format!("copié, mais l’original n’a pas pu être retiré ({})", io_text(&e)))?; }
    Ok(())
}

/// `invoke('fs_transfer', { from, dir, name, cut })` : copie ou déplace `from` dans `dir` sous `name`.
#[tauri::command]
pub async fn fs_transfer(app: tauri::AppHandle, from: String, dir: String, name: String, cut: bool) -> Result<(), String> {
    if name.is_empty() || name.starts_with('.') || name.contains(['/', '\\']) { return Err("nom refusé".into()); }
    tauri::async_runtime::spawn_blocking(move || transfer(&resolve(&app, &from)?, &resolve_dir(&app, &dir)?.join(name), cut))
        .await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn deplace_et_copie_sans_rien_perdre() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("a"), d.path().join("b"));
        fs::create_dir_all(a.join("sous")).unwrap();
        fs::write(a.join("sous/x.txt"), "x").unwrap();
        fs::write(a.join(".cache"), "c").unwrap();
        // Copie : comme dans Fichiers, sans les éléments cachés.
        transfer(&a, &b, false).unwrap();
        assert_eq!(fs::read_to_string(b.join("sous/x.txt")).unwrap(), "x");
        assert!(!b.join(".cache").exists() && a.exists());
        assert_eq!(transfer(&a, &b, true).unwrap_err(), "existe déjà");
        assert!(transfer(&a, &a.join("sous/a"), true).is_err());
        // Déplacement par copie (autre disque) : les éléments cachés suivent.
        let c = d.path().join("c");
        copy_tree(&a, &c, true).unwrap();
        assert!(c.join(".cache").exists());
        transfer(&a, &d.path().join("e"), true).unwrap();
        assert!(!a.exists() && d.path().join("e/.cache").exists());
        // Rien d'incomplet ni de provisoire ne reste.
        assert!(!fs::read_dir(d.path()).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with(".lumen-")));
    }

    #[test]
    fn mesure_un_dossier() {
        let d = tempfile::tempdir().unwrap();
        fs::create_dir_all(d.path().join("a/b")).unwrap();
        fs::write(d.path().join("a/x"), "12345").unwrap();
        fs::write(d.path().join("a/b/.y"), "678").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("/", d.path().join("a/racine")).unwrap();
        let m = mesurer(d.path(), 5).unwrap();
        assert_eq!((m.taille, m.fichiers, m.dossiers, m.partiel), (8, 2, 2, false));
        assert!(m.modifie > 0);
        assert_eq!(mesurer(&d.path().join("a/x"), 5).unwrap().taille, 5);
    }

    #[test]
    fn details_sans_fichiers_caches() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("n.txt"), "12345").unwrap();
        fs::write(d.path().join(".secret"), "x").unwrap();
        let v = details(d.path()).unwrap();
        assert_eq!(v.len(), 1);
        assert!(v[0].size == 5 && v[0].mtime > 0);
    }
}
