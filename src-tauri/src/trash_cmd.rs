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
pub async fn move_to_trash(app: tauri::AppHandle, path: String) -> Result<(), String> {
    // À part : sur un disque lent, l'interface ne doit pas se figer.
    tauri::async_runtime::spawn_blocking(move || {
        let target = crate::files_cmd::resolve(&app, &path)?;
        let debut = std::time::SystemTime::now();
        trash::delete(&target).map_err(|e| {
            #[cfg(target_os = "linux")]
            if let (Ok(home), Some(nom)) = (app.path().home_dir(), target.file_name()) { retirer_fiche(&corbeille_de(&home), &nom.to_string_lossy(), debut); }
            #[cfg(not(target_os = "linux"))]
            let _ = debut;
            match &e {
                trash::Error::FileSystem { source, .. } if matches!(source.kind(), std::io::ErrorKind::StorageFull | std::io::ErrorKind::QuotaExceeded) => PLEIN.into(),
                _ => format!("corbeille indisponible : {e}"),
            }
        })
    }).await.map_err(|e| e.to_string())?
}
/// Disque si plein que la corbeille ne peut plus rien noter (reconnu par src/fs/tauri.ts, qui propose de supprimer pour de bon).
const PLEIN: &str = "corbeille : plus assez de place";

#[cfg(target_os = "linux")]
fn corbeille_de(home: &Path) -> PathBuf { std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|p| p.is_absolute()).unwrap_or_else(|| home.join(".local/share")).join("Trash") }
/// Envoi raté : la fiche commencée pour cet élément est retirée, sinon la corbeille montrerait un élément qui n'y est pas.
#[cfg(target_os = "linux")]
fn retirer_fiche(corbeille: &Path, nom: &str, debut: std::time::SystemTime) {
    for e in std::fs::read_dir(corbeille.join("info")).into_iter().flatten().flatten() {
        let n = e.file_name(); let n = n.to_string_lossy();
        let Some(x) = n.strip_suffix(".trashinfo").filter(|x| x.starts_with(nom)) else { continue };
        let recente = e.metadata().and_then(|m| m.modified()).is_ok_and(|t| t + std::time::Duration::from_secs(1) >= debut);
        if recente && corbeille.join("files").join(x).symlink_metadata().is_err() { let _ = std::fs::remove_file(e.path()); }
    }
}
/// Supprime sans passer par la corbeille : seulement quand elle est refusée faute de place, après une question à part.
#[tauri::command]
pub async fn fs_remove_definitif(app: tauri::AppHandle, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = crate::files_cmd::resolve(&app, &path)?;
        let m = p.symlink_metadata().map_err(|e| e.to_string())?;
        if m.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) }.map_err(|e| crate::files_cmd::io_text(&e))
    }).await.map_err(|e| e.to_string())?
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

/// Vrai chemin d'un dossier, même disparu depuis : le plus proche dossier encore là est résolu, la suite est gardée telle quelle.
fn vrai_dossier(p: &Path) -> Option<PathBuf> {
    let mut suite = Vec::new();
    let mut d = p;
    loop {
        if let Ok(c) = d.canonicalize() { return Some(suite.iter().rev().fold(c, |c, s| c.join(s))); }
        // Un lien qui ne mène plus nulle part, ou « .. » : on ne peut pas dire où cela menait.
        if d.is_symlink() { return None; }
        suite.push(d.file_name()?);
        d = d.parent()?;
    }
}

/// Dossier d'origine relatif au dossier personnel (déjà canonique), ou None s'il est ailleurs ou caché. Le dossier a pu
/// être supprimé ou renommé entre-temps : l'élément reste dans la corbeille, il doit pouvoir y être vu.
pub fn origin_in_home(home: &Path, parent: &Path) -> Option<Vec<String>> {
    let parent = vrai_dossier(parent)?;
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
        // Un par un : celui qui ne peut pas revenir n'empêche pas les autres. Nom pris entre-temps : « nom (2) ».
        let mut echec = None;
        for mut i in pick(home, ids)? {
            let nom = i.name.to_string_lossy().into_owned();
            if i.original_path().symlink_metadata().is_ok() {
                if let Some(n) = crate::web_cmd::unique(&i.original_parent, &nom).file_name() { i.name = n.to_owned(); }
            }
            if let Err(e) = os::restore_all([i]) { echec.get_or_insert(format!("« {nom} » n’a pas pu être remis à sa place ({e})")); }
        }
        echec.map_or(Ok(()), Err)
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

    #[cfg(target_os = "linux")]
    #[test]
    fn un_envoi_rate_ne_laisse_pas_de_fiche() {
        let d = tempfile::tempdir().unwrap();
        let (i, f) = (d.path().join("info"), d.path().join("files"));
        fs::create_dir_all(&i).unwrap(); fs::create_dir_all(&f).unwrap();
        // Une ancienne du même nom, encore dans la corbeille ; celle de l'envoi raté ; celle d'un autre élément.
        for n in ["lettre.txt", "lettre.txt.2", "autre"] { fs::write(i.join(format!("{n}.trashinfo")), "").unwrap(); }
        fs::write(f.join("lettre.txt"), "x").unwrap();
        retirer_fiche(d.path(), "lettre.txt", std::time::SystemTime::now());
        let mut l: Vec<_> = fs::read_dir(&i).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect();
        l.sort();
        assert_eq!(l, ["autre.trashinfo", "lettre.txt.trashinfo"]);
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
        // Dossier supprimé depuis : ce qu'il contenait reste visible dans la corbeille, mais jamais ce qui était caché ou ailleurs.
        assert_eq!(origin_in_home(&base, &h.path().join("absent/sous")), Some(vec!["absent".into(), "sous".into()]));
        assert_eq!(origin_in_home(&base, &h.path().join(".absent")), None);
        assert_eq!(origin_in_home(&base, &h.path().join("absent/../../x")), None);
        assert_eq!(origin_in_home(&base, &dehors.path().join("absent")), None);
    }

    /// Vraie corbeille, dans un programme à part : son emplacement vient de l'environnement.
    #[cfg(target_os = "linux")]
    #[test]
    fn restaure_meme_sans_dossier_et_sans_rien_remplacer() {
        if let Some(h) = std::env::var_os("LUMEN_ESSAI_CORBEILLE").map(PathBuf::from) {
            let p = h.join("Documents/Projets/plan.txt");
            for t in ["un", "deux"] { fs::write(&p, t).unwrap(); trash::delete(&p).unwrap(); }
            fs::remove_dir(h.join("Documents/Projets")).unwrap();
            let l = bin::list(&h).unwrap();
            assert_eq!(l.iter().filter(|x| x.origin == ["Documents", "Projets"]).count(), 2);
            bin::restore(&h, &l.iter().map(|x| x.id.clone()).collect::<Vec<_>>()).unwrap();
            let mut t: Vec<String> = ["plan.txt", "plan (2).txt"].iter().map(|n| fs::read_to_string(h.join("Documents/Projets").join(n)).unwrap()).collect();
            t.sort();
            assert_eq!(t, ["deux", "un"]);
            assert!(bin::list(&h).unwrap().is_empty());
            return;
        }
        let d = tempfile::Builder::new().prefix("lumen").tempdir().unwrap();
        let h = d.path().canonicalize().unwrap(); fs::create_dir_all(h.join("Documents/Projets")).unwrap();
        let o = std::process::Command::new(std::env::current_exe().unwrap()).args(["restaure_meme_sans_dossier", "--test-threads=1", "--nocapture"])
            .env("LUMEN_ESSAI_CORBEILLE", &h).env("HOME", &h).env("XDG_DATA_HOME", h.join(".local/share")).output().unwrap();
        assert!(o.status.success(), "{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr));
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
