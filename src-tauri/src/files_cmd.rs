//! Fichiers : tailles et dates d'un dossier, copie et déplacement entre le dossier personnel et un disque externe.
//! Les chemins viennent de l'interface (« Documents/x » ou « disque:NOM/x ») et sont vérifiés par `resolve`.

use crate::{drives_cmd, trash_cmd::resolve_in_home};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

/// Réponse d'une copie arrêtée par la personne (reconnue par src/fs/tauri.ts).
const ANNULE: &str = "copie annulée";

/// Avancement d'une copie : ce qui est fait, envoyé de temps en temps, et la demande d'arrêt.
pub struct Suivi<'a> { octets: u64, fichiers: u64, /** Éléments que le disque d'arrivée n'accepte pas : la copie s'est faite sans eux, et le dit. */ laisses: u64, /** Vers un autre disque : ce qui est en mémoire y est écrit au fur et à mesure. */ ailleurs: bool, stop: &'a AtomicBool, dit: Instant, dire: &'a mut dyn FnMut(u64, u64) }
impl<'a> Suivi<'a> {
    pub fn new(stop: &'a AtomicBool, dire: &'a mut dyn FnMut(u64, u64)) -> Self { Suivi { octets: 0, fichiers: 0, laisses: 0, ailleurs: false, stop, dit: Instant::now(), dire } }
    fn continuer(&self) -> std::io::Result<()> { if self.stop.load(Ordering::Relaxed) { Err(std::io::Error::other(ANNULE)) } else { Ok(()) } }
    fn avance(&mut self, octets: u64, fichiers: u64) {
        self.octets += octets; self.fichiers += fichiers;
        if self.dit.elapsed() > Duration::from_millis(150) { self.dit = Instant::now(); (self.dire)(self.octets, self.fichiers); }
    }
}

/// Racine (dossier personnel ou disque externe) et reste du chemin.
fn split(app: &tauri::AppHandle, path: &str) -> Result<(PathBuf, String), String> {
    if crate::systeme::est_systeme(path) { return Err("dossier système : lecture seule".into()); }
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

/// `ici` : sans entrer dans les autres disques ni dans /proc et /sys, dont les tailles n'ont pas de sens.
fn mesurer(p: &Path, secondes: u64, ici: bool) -> Result<Mesure, String> {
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
            if m.is_dir() { r.dossiers += 1; if !ici || !autre_disque(&e.path(), p) { file.push(e.path()); } } else if m.is_file() { r.fichiers += 1; r.taille += m.len(); }
        }
        if std::time::Instant::now() > fin { r.partiel = !file.is_empty(); break; }
    }
    Ok(r)
}
/// Taille complète, dates et nombre d'éléments, pour la fenêtre Propriétés.
#[tauri::command]
pub async fn fs_mesure(app: tauri::AppHandle, path: String) -> Result<Mesure, String> {
    tauri::async_runtime::spawn_blocking(move || if crate::systeme::est_systeme(&path) { mesurer(&crate::systeme::resolve(&path)?, 15, true) } else { mesurer(&resolve(&app, &path).or_else(|_| resolve_dir(&app, &path))?, 15, false) }).await.map_err(|e| e.to_string())?
}

/// D'un disque à l'autre, écrit pour de vrai à cette cadence : la barre avance au rythme du disque, pas de la mémoire.
const ECRIRE_TOUS_LES: u64 = 32 << 20;

/// Copie un fichier par son contenu (les droits ne passent pas toujours sur une clé FAT) et garde sa date.
/// `sur` : tout est écrit sur le disque avant de continuer (clé USB, qu'on débranche aussitôt après).
fn copy_file(from: &Path, to: &Path, sur: bool, s: &mut Suivi) -> std::io::Result<()> {
    let mut a = std::fs::File::open(from)?;
    let mut b = std::fs::OpenOptions::new().write(true).create_new(true).open(to)?;
    // Même disque Btrfs : les blocs sont partagés, la copie est immédiate.
    #[cfg(target_os = "linux")]
    let partage = crate::versions::partager(&a, &b);
    #[cfg(not(target_os = "linux"))]
    let partage = false;
    if partage { s.avance(a.metadata()?.len(), 0); } else {
        let mut buf = vec![0u8; (a.metadata()?.len().clamp(1, 1 << 20)) as usize];
        let mut attente = 0;
        loop {
            s.continuer()?;
            let n = match a.read(&mut buf) { Ok(0) => break, Ok(n) => n, Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue, Err(e) => return Err(e) };
            b.write_all(&buf[..n])?;
            attente += n as u64;
            if (sur || s.ailleurs) && attente >= ECRIRE_TOUS_LES { b.sync_data()?; attente = 0; }
            s.avance(n as u64, 0);
        }
    }
    if let Ok(t) = a.metadata().and_then(|m| m.modified()) { let _ = b.set_modified(t); }
    // Droits (fichier exécutable…) : au mieux.
    if let Ok(m) = a.metadata() { let _ = b.set_permissions(m.permissions()); }
    if sur { b.sync_all()?; }
    s.avance(0, 1);
    Ok(())
}

/// Copie vers un téléphone : il n'accepte ni nom provisoire ni écriture morceau par morceau, GIO lui envoie chaque
/// fichier d'un bloc. Un fichier incomplet est retiré.
#[cfg(target_os = "linux")]
fn vers_telephone(from: &Path, to: &Path, s: &mut Suivi) -> Result<(), String> {
    s.continuer().map_err(|e| e.to_string())?;
    let m = from.symlink_metadata().map_err(|e| io_text(&e))?;
    if !m.is_dir() && !m.is_file() { s.laisses += 1; return Ok(()); }
    if m.is_dir() {
        std::fs::create_dir(to).map_err(|e| io_text(&e))?;
        for e in std::fs::read_dir(from).map_err(|e| io_text(&e))? {
            let e = e.map_err(|e| io_text(&e))?;
            if e.file_name().to_string_lossy().starts_with('.') { s.laisses += 1; continue; }
            vers_telephone(&e.path(), &to.join(e.file_name()), s)?;
        }
        return Ok(());
    }
    let (a, b) = (from.to_str().ok_or("nom refusé")?, to.to_str().ok_or("nom refusé")?);
    crate::ctl_cmd::ok_for("gio", &["copy", "--", a, b], 3600).map(|_| ()).map_err(|e| { let _ = std::fs::remove_file(to); e.lines().last().unwrap_or("échec").trim().to_string() })?;
    s.avance(from.metadata().map_or(0, |m| m.len()), 1);
    Ok(())
}
#[cfg(target_os = "linux")]
fn sur_telephone(p: &Path) -> bool { let s = p.to_string_lossy(); s.starts_with("/run/user/") && (s.contains("/gvfs/mtp:host=") || s.contains("/gvfs/gphoto2:host=")) }

/// Copie récursive, fichiers cachés compris : un dossier copié est complet. Un raccourci ou un fichier spécial que le
/// disque n'accepte pas est compté (`laisses`) ; pour un déplacement (`cut`), il arrête tout : rien ne doit être perdu.
fn copy_tree(from: &Path, to: &Path, cut: bool, sur: bool, s: &mut Suivi) -> std::io::Result<()> {
    s.continuer()?;
    let m = from.symlink_metadata()?;
    if !m.is_dir() && !m.is_file() {
        #[cfg(unix)]
        if m.file_type().is_symlink() {
            match std::os::unix::fs::symlink(std::fs::read_link(from)?, to) {
                Ok(()) => return Ok(()),
                Err(e) if matches!(e.raw_os_error(), Some(libc::EPERM | libc::EOPNOTSUPP | libc::ENOSYS | libc::EINVAL)) => {}
                Err(e) => return Err(e),
            }
        }
        if cut { return Err(std::io::Error::other(format!("ce disque n’accepte pas « {} » (raccourci ou fichier spécial) : rien n’a été déplacé", from.file_name().unwrap_or_default().to_string_lossy()))); }
        s.laisses += 1;
        return Ok(());
    }
    if m.is_file() { return copy_file(from, to, sur, s); }
    std::fs::create_dir(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        copy_tree(&e.path(), &to.join(e.file_name()), cut, sur, s)?;
    }
    // Date du dossier, comme celle des fichiers ; ses droits aussi (un dossier privé le reste), au mieux.
    if let Ok(d) = std::fs::File::open(to) {
        if let Ok(t) = m.modified() { let _ = d.set_modified(t); }
        let _ = d.set_permissions(m.permissions());
    }
    Ok(())
}

/// Les deux chemins sont-ils sur des disques différents ?
fn autre_disque(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    { use std::os::unix::fs::MetadataExt; matches!((a.symlink_metadata(), b.metadata()), (Ok(a), Ok(b)) if a.dev() != b.dev()) }
    #[cfg(not(unix))]
    { let _ = (a, b); true }
}

fn wipe(p: &Path) -> std::io::Result<()> {
    if p.symlink_metadata()?.is_dir() { std::fs::remove_dir_all(p) } else { std::fs::remove_file(p) }
}

pub(crate) fn io_text(e: &std::io::Error) -> String {
    match e.raw_os_error() {
        #[cfg(unix)]
        Some(libc::ENOSPC | libc::EDQUOT) => "plus assez de place sur le disque".into(),
        #[cfg(unix)]
        Some(libc::EFBIG) => "fichier trop gros pour ce disque (4 Go au plus sur une clé FAT32)".into(),
        #[cfg(unix)]
        Some(libc::EACCES) => "droits insuffisants".into(),
        #[cfg(unix)]
        Some(libc::EROFS) => "disque en lecture seule".into(),
        _ => e.to_string(),
    }
}

/// « photo.jpg » et « Photo.jpg » sont le même fichier sur une clé USB : seules les majuscules du nom changent.
fn autre_casse(from: &Path, to: &Path) -> bool {
    let (Some(a), Some(b)) = (from.file_name(), to.file_name()) else { return false };
    let (a, b) = (a.to_string_lossy(), b.to_string_lossy());
    if from.parent() != to.parent() || a == b || a.to_lowercase() != b.to_lowercase() { return false; }
    // Le nom voulu répond, mais le dossier ne le contient pas : c'est l'original qui répond.
    from.parent().and_then(|d| std::fs::read_dir(d).ok()).is_some_and(|l| !l.flatten().any(|e| e.file_name().to_string_lossy() == b))
}
/// Le système ne fait rien quand les deux noms désignent le même fichier : on passe par un nom provisoire.
fn par_etapes(from: &Path, to: &Path) -> std::io::Result<()> {
    let tmp = crate::sur::provisoire(to);
    std::fs::rename(from, &tmp)?;
    std::fs::rename(&tmp, to).inspect_err(|_| { let _ = std::fs::rename(&tmp, from); })
}

/// Copie ou déplace `from` sous `to`. La copie se fait sous un nom provisoire : en cas d'échec il ne reste rien
/// d'incomplet, et l'original n'est retiré qu'une fois la copie terminée.
pub fn transfer(from: &Path, to: &Path, cut: bool, sur: bool, s: &mut Suivi) -> Result<(), String> {
    if to.symlink_metadata().is_ok() {
        return if cut && autre_casse(from, to) { par_etapes(from, to).map_err(|e| io_text(&e)) } else { Err("existe déjà".into()) };
    }
    if to.starts_with(from) { return Err("un dossier ne peut pas aller dans lui-même".into()); }
    if cut && std::fs::rename(from, to).is_ok() {
        if sur { crate::sur::sync_dossier(to); crate::sur::sync_dossier(from); }
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    if sur_telephone(to) {
        if let Err(e) = vers_telephone(from, to, s) {
            // Arrêtée par la personne : rien ne reste d'une copie à moitié faite (`to` n'existait pas avant).
            if e == ANNULE { let _ = wipe(to); }
            return Err(e);
        }
        // L'original part seulement si tout est arrivé.
        if cut && s.laisses > 0 { return Err(format!("copié, mais l’original reste en place : le téléphone n’accepte pas {} élément(s) caché(s) ou raccourci(s) qu’il contient", s.laisses)); }
        if cut { wipe(from).map_err(|e| format!("copié, mais l’original n’a pas pu être retiré ({})", io_text(&e)))?; }
        return Ok(());
    }
    if let Some(d) = to.parent().filter(|d| !d.to_string_lossy().contains("/gvfs/")) { crate::sur::nettoyer(d); }
    let tmp = crate::sur::provisoire(to);
    let dossier = to.parent().ok_or("dossier inconnu")?;
    s.ailleurs = autre_disque(from, dossier);
    // D'un disque à l'autre, ou avant de retirer l'original : « terminé » veut dire écrit pour de bon. Une clé peut être
    // débranchée, ou le courant coupé, aussitôt après. Sur le même disque, l'original est encore là.
    let attendre = cut || sur || s.ailleurs;
    let mut pose = false;
    let r = crate::sur::Disque::ouvrir(dossier).and_then(|d| {
        copy_tree(from, &tmp, cut, sur, s)?;
        if attendre { d.vider()?; }
        std::fs::rename(&tmp, to)?;
        pose = true;
        // Le nom définitif compte autant que le contenu : sans lui, la clé ne montre rien.
        if attendre { d.vider()?; }
        Ok(())
    });
    if let Err(e) = r {
        // L'original est toujours là.
        let _ = wipe(if pose { to } else { &tmp });
        return Err(io_text(&e));
    }
    if cut { wipe(from).map_err(|e| format!("copié, mais l’original n’a pas pu être retiré ({})", io_text(&e)))?; }
    Ok(())
}

/// Fichier à écrire : son dossier existe, son nom est permis, et un raccourci ne mène pas hors du dossier personnel.
fn a_ecrire(app: &tauri::AppHandle, path: &str) -> Result<PathBuf, String> {
    let (dir, nom) = path.rsplit_once('/').unwrap_or(("", path));
    if nom.is_empty() || nom.starts_with('.') || nom.contains('\0') { return Err("chemin refusé".into()); }
    let p = resolve_dir(app, dir)?.join(nom);
    if p.is_symlink() { return suivre_lien(app, path); }
    Ok(p)
}
/// `invoke('fs_write', octets, { headers: { path } })` : enregistre un fichier. L'ancien contenu n'est remplacé qu'une
/// fois le nouveau entier sur le disque.
#[tauri::command]
pub async fn fs_write(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let path = request.headers().get("path").and_then(|p| p.to_str().ok()).map(crate::partages_cmd::decoder).ok_or("chemin refusé")?;
    let b = match request.body() {
        tauri::ipc::InvokeBody::Raw(b) => b.clone(),
        tauri::ipc::InvokeBody::Json(v) => serde_json::from_value(v.clone()).map_err(|e| e.to_string())?,
    };
    tauri::async_runtime::spawn_blocking(move || {
        let p = a_ecrire(&app, &path)?;
        #[cfg(target_os = "linux")]
        if sur_telephone(&p) { return crate::sur::d_un_bloc(&p, &b).map_err(|e| io_text(&e)); }
        // Clé ou disque externe, peut-être débranché aussitôt : un dossier créé juste avant doit y être écrit lui aussi.
        let disque = if path.starts_with("disque:") { p.parent().and_then(|d| crate::sur::Disque::ouvrir(d).ok()) } else { None };
        crate::sur::ecrire(&p, &b, None).and_then(|()| disque.map_or(Ok(()), |d| d.vider())).map_err(|e| io_text(&e))
    }).await.map_err(|e| e.to_string())?
}

/// Copies en cours que l'interface peut arrêter, par numéro.
#[derive(Default)]
pub struct Copies(Mutex<HashMap<u32, Arc<AtomicBool>>>);

#[derive(Serialize, Clone)]
struct Avance { id: u32, octets: u64, fichiers: u64 }

/// Fichier ou dossier que montre un raccourci (lien symbolique), s'il est lui aussi dans le dossier personnel ou le disque.
fn suivre_lien(app: &tauri::AppHandle, path: &str) -> Result<PathBuf, String> {
    let p = resolve(app, path)?;
    if !p.is_symlink() { return Ok(p); }
    let root = split(app, path)?.0.canonicalize().map_err(|_| "introuvable".to_string())?;
    let vrai = p.canonicalize().map_err(|_| "ce raccourci ne mène nulle part".to_string())?;
    let reste = vrai.strip_prefix(&root).map_err(|_| "ce raccourci mène hors du dossier personnel".to_string())?;
    // Jamais vers un élément caché : mêmes règles que pour un chemin ordinaire.
    resolve_in_home(&root, &reste.to_string_lossy())
}

/// `invoke('fs_transfer', { from, dir, name, cut, id })` : copie ou déplace `from` dans `dir` sous `name`.
/// Rend le nombre d'éléments que le disque d'arrivée n'a pas acceptés.
/// Avec `id`, l'avancement part dans l'événement « lumen:copie » et `fs_transfer_stop` peut l'arrêter.
#[tauri::command]
pub async fn fs_transfer(app: tauri::AppHandle, from: String, dir: String, name: String, cut: bool, id: Option<u32>) -> Result<u64, String> {
    if name.is_empty() || name.starts_with('.') || name.contains(['/', '\\']) { return Err("nom refusé".into()); }
    let stop = Arc::new(AtomicBool::new(false));
    if let Some(id) = id { app.state::<Copies>().0.lock().unwrap().insert(id, stop.clone()); }
    let a = app.clone();
    let r = tauri::async_runtime::spawn_blocking(move || {
        let de = if cut { resolve(&a, &from)? } else if crate::systeme::est_systeme(&from) { crate::systeme::resolve(&from)? } else { suivre_lien(&a, &from)? };
        let mut dire = |octets, fichiers| if let Some(id) = id { let _ = a.emit("lumen:copie", Avance { id, octets, fichiers }); };
        let mut s = Suivi::new(&stop, &mut dire);
        transfer(&de, &resolve_dir(&a, &dir)?.join(name), cut, dir.starts_with(drives_cmd::PREFIX), &mut s).map(|()| s.laisses)
    }).await.map_err(|e| e.to_string());
    if let Some(id) = id { app.state::<Copies>().0.lock().unwrap().remove(&id); }
    r?
}

/// Arrête une copie : ce qui était à moitié copié est retiré, l'original reste en place.
#[tauri::command]
pub fn fs_transfer_stop(copies: tauri::State<Copies>, id: u32) {
    if let Some(s) = copies.0.lock().unwrap().get(&id) { s.store(true, Ordering::Relaxed); }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn transfer(a: &Path, b: &Path, cut: bool) -> Result<(), String> { super::transfer(a, b, cut, true, &mut Suivi::new(&AtomicBool::new(false), &mut |_, _| {})) }
    fn provisoires(d: &Path) -> usize { fs::read_dir(d).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with(".lumen-")).count() }

    #[test]
    fn copie_tout_un_grand_dossier() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("a"), d.path().join("b"));
        fs::create_dir(&a).unwrap();
        for i in 0..6000 { fs::write(a.join(format!("f{i}")), "x").unwrap(); }
        let stop = AtomicBool::new(false);
        let mut rien = |_, _| {};
        let mut s = Suivi::new(&stop, &mut rien);
        super::transfer(&a, &b, false, false, &mut s).unwrap();
        assert_eq!((s.fichiers, s.octets), (6000, 6000));
        assert_eq!(fs::read_dir(&b).unwrap().count(), 6000);
    }

    #[test]
    fn une_copie_arretee_ne_laisse_rien() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("a"), d.path().join("b"));
        fs::create_dir(&a).unwrap();
        for i in 0..3 { fs::write(a.join(format!("f{i}")), vec![7u8; 3 << 20]).unwrap(); }
        let stop = AtomicBool::new(false);
        let mut vus = 0;
        let mut dire = |octets, _| { vus = octets; stop.store(true, Ordering::Relaxed); };
        let mut s = Suivi::new(&stop, &mut dire);
        s.dit = Instant::now() - Duration::from_secs(1);
        // `cut` : le nom provisoire est écrit à côté, comme d'un disque à l'autre ; l'original ne bouge pas.
        assert_eq!(copy_tree(&a, &b, true, true, &mut s).unwrap_err().to_string(), ANNULE);
        assert!(vus > 0 && vus < 9 << 20);
        fs::remove_dir_all(&b).unwrap();
        let mut rien = |_, _| {};
        assert_eq!(super::transfer(&a, &b, false, true, &mut Suivi::new(&stop, &mut rien)).unwrap_err(), ANNULE);
        assert!(!b.exists() && provisoires(d.path()) == 0 && a.join("f2").exists());
    }

    #[test]
    fn deplace_et_copie_sans_rien_perdre() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("a"), d.path().join("b"));
        fs::create_dir_all(a.join("sous")).unwrap();
        fs::write(a.join("sous/x.txt"), "x").unwrap();
        fs::write(a.join(".cache"), "c").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("sous/x.txt", a.join("lien")).unwrap();
        // Copie complète : éléments cachés et raccourcis compris.
        transfer(&a, &b, false).unwrap();
        assert_eq!(fs::read_to_string(b.join("sous/x.txt")).unwrap(), "x");
        assert!(b.join(".cache").exists() && b.join("lien").is_symlink() && a.exists());
        assert_eq!(transfer(&a, &b, true).unwrap_err(), "existe déjà");
        assert!(transfer(&a, &a.join("sous/a"), true).is_err());
        // Déplacement par copie (autre disque) : les éléments cachés suivent.
        let c = d.path().join("c");
        copy_tree(&a, &c, true, true, &mut Suivi::new(&AtomicBool::new(false), &mut |_, _| {})).unwrap();
        assert!(c.join(".cache").exists());
        transfer(&a, &d.path().join("e"), true).unwrap();
        assert!(!a.exists() && d.path().join("e/.cache").exists());
        // Rien d'incomplet ni de provisoire ne reste.
        assert_eq!(provisoires(d.path()), 0);
    }

    #[test]
    #[cfg(unix)]
    fn ce_que_le_disque_refuse_est_compte() {
        let d = tempfile::tempdir().unwrap();
        let a = d.path().join("a");
        fs::create_dir(&a).unwrap();
        fs::write(a.join("x"), "x").unwrap();
        let _prise = std::os::unix::net::UnixListener::bind(a.join("prise")).unwrap();
        let stop = AtomicBool::new(false);
        let mut rien = |_, _| {};
        let mut s = Suivi::new(&stop, &mut rien);
        super::transfer(&a, &d.path().join("b"), false, false, &mut s).unwrap();
        assert_eq!((s.laisses, s.fichiers), (1, 1));
        // Déplacement d'un disque à l'autre : on s'arrête plutôt que de perdre l'élément.
        assert!(copy_tree(&a, &d.path().join("c"), true, false, &mut s).unwrap_err().to_string().contains("« prise »"));
    }

    #[test]
    fn change_seulement_les_majuscules() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("photo.jpg"), d.path().join("Photo.jpg"));
        fs::write(&a, "1").unwrap();
        assert!(autre_casse(&a, &b));
        par_etapes(&a, &b).unwrap();
        assert_eq!((fs::read_to_string(&b).unwrap(), provisoires(d.path())), ("1".into(), 0));
        // Deux vrais fichiers qui ne diffèrent que par la casse : jamais l'un à la place de l'autre.
        fs::write(&a, "2").unwrap();
        assert!(!autre_casse(&a, &b));
        assert_eq!(transfer(&a, &b, true).unwrap_err(), "existe déjà");
    }

    #[test]
    fn mesure_un_dossier() {
        let d = tempfile::tempdir().unwrap();
        fs::create_dir_all(d.path().join("a/b")).unwrap();
        fs::write(d.path().join("a/x"), "12345").unwrap();
        fs::write(d.path().join("a/b/.y"), "678").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("/", d.path().join("a/racine")).unwrap();
        let m = mesurer(d.path(), 5, false).unwrap();
        assert_eq!((m.taille, m.fichiers, m.dossiers, m.partiel), (8, 2, 2, false));
        assert!(m.modifie > 0);
        assert_eq!(mesurer(&d.path().join("a/x"), 5, true).unwrap().taille, 5);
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
