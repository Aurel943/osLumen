//! Corbeille du système, limitée au dossier personnel : envoi, liste, restauration et suppression définitive.
//! La liste n'est possible que sous Linux et Windows (le Finder garde la corbeille pour lui sous macOS).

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
    let target = crate::files_cmd::resolve(&app, &path)?;
    trash::delete(&target).map_err(|e| format!("corbeille indisponible : {e}"))
}

/// Élément de la corbeille montré par l'appli Corbeille.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashDto {
    id: String,
    name: String,
    /// Dossier d'origine, relatif au dossier personnel (ou « disque:NOM », … sur un disque externe).
    origin: Vec<String>,
    /// Date de suppression, en millisecondes.
    deleted_at: i64,
    dir: bool,
    size: u64,
}

/// Dossier d'origine relatif au dossier personnel (déjà canonique), ou None s'il est ailleurs ou caché.
pub fn origin_in_home(home: &Path, parent: &Path) -> Option<Vec<String>> {
    let parent = parent.canonicalize().ok()?;
    let rel = parent.strip_prefix(home).ok()?;
    let parts: Vec<String> = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    if parts.iter().any(|p| p.starts_with('.')) {
        return None;
    }
    Some(parts)
}

/// La corbeille peut-elle être listée sur ce système ?
pub const CAN_LIST: bool = cfg!(any(windows, all(unix, not(target_os = "macos"))));

fn home_of(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .home_dir()
        .map_err(|e| e.to_string())?
        .canonicalize()
        .map_err(|e| format!("dossier personnel introuvable : {e}"))
}

#[cfg(any(windows, all(unix, not(target_os = "macos"))))]
mod bin {
    use super::*;
    use trash::os_limited as os;

    /// Éléments de la corbeille venant du dossier personnel, avec leur dossier d'origine.
    fn items(home: &Path) -> Result<Vec<(trash::TrashItem, Vec<String>)>, String> {
        // Une clé USB a sa propre corbeille : ses éléments sont montrés tant qu'elle est branchée.
        let disks = crate::drives_cmd::mounted();
        let origin = |parent: &Path| origin_in_home(home, parent).or_else(|| disks.iter().find_map(|(seg, root)| {
            let mut o = origin_in_home(root, parent)?;
            o.insert(0, seg.clone());
            Some(o)
        }));
        Ok(os::list()
            .map_err(|e| format!("corbeille illisible : {e}"))?
            .into_iter()
            .filter_map(|i| origin(&i.original_parent).map(|o| (i, o)))
            .collect())
    }

    fn pick(home: &Path, ids: &[String]) -> Result<Vec<trash::TrashItem>, String> {
        Ok(items(home)?
            .into_iter()
            .map(|(i, _)| i)
            .filter(|i| ids.contains(&i.id.to_string_lossy().into_owned()))
            .collect())
    }

    pub fn list(home: &Path) -> Result<Vec<TrashDto>, String> {
        Ok(items(home)?
            .into_iter()
            .map(|(i, origin)| {
                let (dir, size) = match os::metadata(&i).ok().map(|m| m.size) {
                    Some(trash::TrashItemSize::Bytes(b)) => (false, b),
                    Some(trash::TrashItemSize::Entries(_)) => (true, 0),
                    None => (false, 0),
                };
                TrashDto {
                    id: i.id.to_string_lossy().into_owned(),
                    name: i.name.to_string_lossy().into_owned(),
                    origin,
                    deleted_at: i.time_deleted * 1000,
                    dir,
                    size,
                }
            })
            .collect())
    }

    pub fn restore(home: &Path, ids: &[String]) -> Result<(), String> {
        os::restore_all(pick(home, ids)?).map_err(|e| match e {
            trash::Error::RestoreCollision { path, .. } => {
                format!(
                    "existe déjà : {}",
                    path.file_name().unwrap_or_default().to_string_lossy()
                )
            }
            e => format!("restauration impossible : {e}"),
        })
    }

    pub fn purge(home: &Path, ids: &[String]) -> Result<(), String> {
        os::purge_all(pick(home, ids)?).map_err(|e| format!("suppression impossible : {e}"))
    }

    pub fn empty(home: &Path) -> Result<(), String> {
        let all: Vec<_> = items(home)?.into_iter().map(|(i, _)| i).collect();
        if all.is_empty() {
            return Ok(());
        }
        os::purge_all(all).map_err(|e| format!("suppression impossible : {e}"))
    }
}

#[cfg(not(any(windows, all(unix, not(target_os = "macos")))))]
mod bin {
    use super::*;
    const NO: &str = "ouvrez la corbeille depuis le Finder";
    pub fn list(_: &Path) -> Result<Vec<TrashDto>, String> {
        Err(NO.into())
    }
    pub fn restore(_: &Path, _: &[String]) -> Result<(), String> {
        Err(NO.into())
    }
    pub fn purge(_: &Path, _: &[String]) -> Result<(), String> {
        Err(NO.into())
    }
    pub fn empty(_: &Path) -> Result<(), String> {
        Err(NO.into())
    }
}

/// `invoke('trash_can_list')` : la corbeille est-elle consultable ici ?
#[tauri::command]
pub fn trash_can_list() -> bool {
    CAN_LIST
}
/// `invoke('trash_list')` : éléments supprimés depuis le dossier personnel.
#[tauri::command]
pub async fn trash_list(app: tauri::AppHandle) -> Result<Vec<TrashDto>, String> {
    bin::list(&home_of(&app)?)
}
/// `invoke('trash_restore', { ids })` : remet les éléments à leur place d'origine.
#[tauri::command]
pub async fn trash_restore(app: tauri::AppHandle, ids: Vec<String>) -> Result<(), String> {
    bin::restore(&home_of(&app)?, &ids)
}
/// `invoke('trash_purge', { ids })` : supprime définitivement.
#[tauri::command]
pub async fn trash_purge(app: tauri::AppHandle, ids: Vec<String>) -> Result<(), String> {
    bin::purge(&home_of(&app)?, &ids)
}
/// `invoke('trash_empty')` : vide la corbeille (éléments du dossier personnel seulement).
#[tauri::command]
pub async fn trash_empty(app: tauri::AppHandle) -> Result<(), String> {
    bin::empty(&home_of(&app)?)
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
    fn origine_dans_le_dossier_personnel() {
        let h = home();
        let base = h.path().canonicalize().unwrap();
        assert_eq!(
            origin_in_home(&base, &h.path().join("Documents/Projets")),
            Some(vec!["Documents".into(), "Projets".into()])
        );
        assert_eq!(origin_in_home(&base, h.path()), Some(vec![]));
        let dehors = tempfile::tempdir().unwrap();
        assert_eq!(origin_in_home(&base, dehors.path()), None);
        fs::create_dir_all(h.path().join(".cache/x")).unwrap();
        assert_eq!(origin_in_home(&base, &h.path().join(".cache/x")), None);
        assert_eq!(origin_in_home(&base, &h.path().join("absent")), None);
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
