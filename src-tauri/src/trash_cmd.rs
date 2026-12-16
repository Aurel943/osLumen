//! Envoi d'un fichier ou dossier à la corbeille du système, limité au dossier personnel.

use std::path::{Component, Path, PathBuf};
use tauri::Manager;

/// Résout `rel` (chemin relatif, séparé par des « / ») à l'intérieur de `home`.
///
/// Refuse les chemins absolus, les « .. », les éléments cachés (commençant par un point)
/// et tout ce qui sortirait du dossier personnel, y compris par un lien symbolique
/// dans les dossiers parents. Le dernier élément n'est pas résolu : un lien symbolique
/// est envoyé à la corbeille lui-même, pas sa cible.
pub fn resolve_in_home(home: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel_path = Path::new(rel);
    if rel.is_empty() || rel_path.is_absolute() {
        return Err("chemin refusé".into());
    }
    for c in rel_path.components() {
        match c {
            Component::Normal(s) if !s.to_string_lossy().starts_with('.') => {}
            _ => return Err("chemin refusé".into()),
        }
    }
    let home = home
        .canonicalize()
        .map_err(|e| format!("dossier personnel introuvable : {e}"))?;
    let joined = home.join(rel_path);
    let name = joined.file_name().ok_or("chemin refusé")?.to_owned();
    let parent = joined
        .parent()
        .ok_or("chemin refusé")?
        .canonicalize()
        .map_err(|_| "introuvable".to_string())?;
    if !parent.starts_with(&home) {
        return Err("hors du dossier personnel".into());
    }
    let target = parent.join(name);
    if target.symlink_metadata().is_err() {
        return Err("introuvable".into());
    }
    Ok(target)
}

/// Commande appelée par l'interface : `invoke('move_to_trash', { path })`.
#[tauri::command]
pub fn move_to_trash(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let target = resolve_in_home(&home, &path)?;
    trash::delete(&target).map_err(|e| format!("corbeille indisponible : {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn home() -> tempfile::TempDir {
        let d = tempfile::tempdir().unwrap();
        fs::create_dir_all(d.path().join("Documents/Projets")).unwrap();
        fs::write(d.path().join("Documents/note.txt"), "x").unwrap();
        d
    }

    #[test]
    fn accepte_un_fichier_du_dossier_personnel() {
        let h = home();
        let p = resolve_in_home(h.path(), "Documents/note.txt").unwrap();
        assert!(p.ends_with("Documents/note.txt"));
        assert!(resolve_in_home(h.path(), "Documents/Projets").is_ok());
    }

    #[test]
    fn refuse_les_chemins_dangereux() {
        let h = home();
        for bad in ["", "/etc/passwd", "../x", "Documents/../../x", ".ssh/id_rsa", "Documents/.cache", "."] {
            assert!(resolve_in_home(h.path(), bad).is_err(), "devrait refuser {bad:?}");
        }
    }

    #[test]
    fn refuse_un_fichier_absent() {
        let h = home();
        assert!(resolve_in_home(h.path(), "Documents/absent.txt").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn refuse_de_sortir_par_un_lien_symbolique() {
        let h = home();
        let dehors = tempfile::tempdir().unwrap();
        fs::write(dehors.path().join("secret.txt"), "x").unwrap();
        std::os::unix::fs::symlink(dehors.path(), h.path().join("lien")).unwrap();
        assert!(resolve_in_home(h.path(), "lien/secret.txt").is_err());
        // Le lien lui-même, lui, est dans le dossier personnel : il peut aller à la corbeille.
        assert!(resolve_in_home(h.path(), "lien").is_ok());
    }
}
