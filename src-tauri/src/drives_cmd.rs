//! Clés USB, cartes mémoire et disques externes (Linux) : liste (lsblk), montage et éjection (udisks2).
//! L'interface désigne un disque monté par « disque:NOM » en tête de chemin ; seul un disque amovible monté
//! dans /media ou /run/media est accessible, jamais un disque qui porte le système.

use serde::Serialize;
use std::path::{Path, PathBuf};

/// Préfixe du premier élément d'un chemin situé sur un disque externe.
pub const PREFIX: &str = "disque:";

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Drive {
    /// Périphérique (« /dev/sdb1 »).
    pub id: String,
    /// Disque entier (« /dev/sdb »), pour l'éjection.
    pub disk: String,
    pub name: String,
    pub size: u64,
    pub free: Option<u64>,
    /// Dossier de montage, s'il est monté.
    pub mount: Option<String>,
    /// Premier élément des chemins de l'interface (« disque:NOM »).
    pub seg: Option<String>,
    /// Peut être ouvert (système de fichiers reconnu, non chiffré).
    pub usable: bool,
    pub encrypted: bool,
    /// Dossier partagé du réseau (voir `partages_cmd.rs`) et nom utilisé pour s'y connecter.
    pub net: bool,
    pub user: String,
}

fn user_mount(m: &str) -> bool { m.starts_with("/media/") || m.starts_with("/run/media/") }

fn text(v: &serde_json::Value, k: &str) -> String { v[k].as_str().unwrap_or_default().trim().to_string() }
/// lsblk écrit true, 1 ou "1" selon sa version.
fn flag(v: &serde_json::Value, k: &str) -> bool {
    v[k].as_bool().unwrap_or(false) || v[k].as_u64() == Some(1) || v[k].as_str() == Some("1")
}
fn num(v: &serde_json::Value, k: &str) -> u64 { v[k].as_u64().or_else(|| v[k].as_str().and_then(|s| s.parse().ok())).unwrap_or(0) }

fn walk<'a>(v: &'a serde_json::Value, out: &mut Vec<&'a serde_json::Value>) {
    out.push(v);
    for c in v["children"].as_array().into_iter().flatten() { walk(c, out); }
}

/// Partitions utilisables des disques amovibles, d'après « lsblk -J -b ».
pub fn parse_lsblk(json: &str) -> Vec<Drive> {
    let Ok(root) = serde_json::from_str::<serde_json::Value>(json) else { return vec![] };
    let mut v = Vec::new();
    for disk in root["blockdevices"].as_array().into_iter().flatten() {
        if text(disk, "type") == "loop" || !(flag(disk, "hotplug") || flag(disk, "rm")) { continue; }
        let mut all = Vec::new();
        walk(disk, &mut all);
        // Disque du système (Lumen OS lancé depuis une clé, par exemple) : jamais proposé, donc jamais éjecté.
        if all.iter().any(|p| { let m = text(p, "mountpoint"); !m.is_empty() && !user_mount(&m) }) { continue; }
        for p in all {
            let fs = text(p, "fstype");
            // Volumes déverrouillés par ailleurs et tables de partitions : rien à ouvrir directement.
            if fs.is_empty() || fs == "swap" || fs.ends_with("_member") { continue; }
            let encrypted = fs == "crypto_LUKS" || fs == "BitLocker";
            let mount = Some(text(p, "mountpoint")).filter(|m| !m.is_empty());
            let label = text(p, "label");
            let model = text(disk, "model");
            let name = if !label.is_empty() { label } else if !model.is_empty() { model } else { "Disque externe".into() };
            let seg = mount.as_deref().and_then(|m| Path::new(m).file_name()).map(|n| format!("{PREFIX}{}", n.to_string_lossy()));
            v.push(Drive { id: text(p, "path"), disk: text(disk, "path"), name, size: num(p, "size"), free: None, mount, seg, usable: !encrypted, encrypted, net: false, user: String::new() });
        }
    }
    v
}

#[cfg(target_os = "linux")]
fn list() -> Vec<Drive> {
    let mut v = crate::ctl_cmd::ok_for("lsblk", &["-J", "-b", "-o", "PATH,LABEL,SIZE,FSTYPE,MOUNTPOINT,HOTPLUG,RM,TYPE,MODEL"], 5)
        .map(|s| parse_lsblk(&s)).unwrap_or_default();
    for d in &mut v { d.free = d.mount.as_deref().and_then(free_space); }
    v
}
#[cfg(not(target_os = "linux"))]
fn list() -> Vec<Drive> { vec![] }

#[cfg(target_os = "linux")]
fn free_space(p: &str) -> Option<u64> {
    let c = std::ffi::CString::new(p).ok()?;
    // SAFETY : c est une chaîne C valide et s est rempli par statvfs avant d'être lu.
    unsafe {
        let mut s: libc::statvfs = std::mem::zeroed();
        (libc::statvfs(c.as_ptr(), &mut s) == 0).then(|| s.f_bavail as u64 * s.f_frsize as u64)
    }
}

/// Dossier de montage du disque « disque:NOM », seulement s'il est réellement monté.
pub fn root_of(seg: &str) -> Result<PathBuf, String> {
    list().into_iter().find(|d| d.seg.as_deref() == Some(seg)).and_then(|d| d.mount)
        .map(PathBuf::from).or_else(|| crate::partages_cmd::dossier(seg)).ok_or_else(|| "disque débranché".to_string())
}

/// Disques montés : (premier élément du chemin, dossier de montage).
pub fn mounted() -> Vec<(String, PathBuf)> {
    list().into_iter().filter_map(|d| Some((d.seg?, PathBuf::from(d.mount?)))).collect()
}

/// Autorise l'interface à lire et écrire sur les disques montés (fichiers cachés exclus, comme dans le dossier personnel).
pub fn allow(app: &tauri::AppHandle, v: &[Drive]) {
    use tauri::Manager;
    use tauri_plugin_fs::FsExt;
    for m in v.iter().filter_map(|d| d.mount.as_deref()) {
        let (scope, asset) = (app.fs_scope(), app.asset_protocol_scope());
        if !scope.is_allowed(m) { let _ = scope.allow_directory(m, true); }
        if !asset.is_allowed(m) { let _ = asset.allow_directory(m, true); }
    }
}

#[tauri::command]
pub async fn drives(app: tauri::AppHandle) -> Vec<Drive> {
    let a = app.clone();
    let v = tauri::async_runtime::spawn_blocking(move || list().into_iter().chain(crate::partages_cmd::liste(Some(&a))).collect::<Vec<_>>()).await.unwrap_or_default();
    allow(&app, &v);
    v
}

fn explain(e: &str) -> String {
    if e.contains("busy") { "un fichier de ce disque est encore ouvert : fermez-le puis réessayez".into() }
    else if e.contains("NotAuthorized") { "autorisation refusée par le système".into() }
    else if e.contains("AlreadyMounted") { "déjà ouvert".into() }
    else if e.contains("unknown filesystem") || e.contains("wrong fs type") { "format de disque non reconnu".into() }
    else if e.contains("No such file") || e.contains("udisksctl :") { "gestion des disques indisponible (paquet udisks2 manquant)".into() }
    else { e.lines().last().unwrap_or("échec").trim().to_string() }
}

/// Ouvre (monte) un disque de la liste.
#[tauri::command]
pub async fn drive_mount(app: tauri::AppHandle, id: String) -> Result<Drive, String> {
    let d = tauri::async_runtime::spawn_blocking(move || {
        let d = list().into_iter().find(|d| d.id == id).ok_or("disque débranché")?;
        if d.encrypted { return Err("ce disque est chiffré : ouvrez-le depuis le système qui l’a chiffré".to_string()); }
        if d.mount.is_none() {
            crate::ctl_cmd::ok_for("udisksctl", &["mount", "--no-user-interaction", "-b", &d.id], 30).map_err(|e| explain(&e))?;
        }
        list().into_iter().find(|x| x.id == d.id && x.mount.is_some()).ok_or_else(|| "le disque ne s’est pas ouvert".to_string())
    }).await.map_err(|e| e.to_string())??;
    allow(&app, std::slice::from_ref(&d));
    Ok(d)
}

/// Éjecte tout le disque : écrit ce qui reste en attente, ferme ses partitions, puis le met hors tension.
#[tauri::command]
pub async fn drive_eject(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let all = list();
        let disk = all.iter().find(|d| d.id == id).ok_or("disque déjà débranché")?.disk.clone();
        for d in all.iter().filter(|d| d.disk == disk && d.mount.is_some()) {
            crate::ctl_cmd::ok_for("udisksctl", &["unmount", "--no-user-interaction", "-b", &d.id], 120).map_err(|e| explain(&e))?;
        }
        // Mise hors tension : refusée par certains lecteurs de cartes, sans danger une fois les partitions fermées.
        let _ = crate::ctl_cmd::run_for("udisksctl", &["power-off", "--no-user-interaction", "-b", &disk], 20);
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    const J: &str = r#"{"blockdevices":[
      {"path":"/dev/nvme0n1","label":null,"size":512110190592,"fstype":null,"mountpoint":null,"hotplug":false,"rm":false,"type":"disk","model":"SSD",
       "children":[{"path":"/dev/nvme0n1p2","label":null,"size":5000,"fstype":"ext4","mountpoint":"/","hotplug":false,"rm":false,"type":"part","model":null}]},
      {"path":"/dev/sdb","label":null,"size":"16000000000","fstype":null,"mountpoint":null,"hotplug":"1","rm":"1","type":"disk","model":"Ultra Fit",
       "children":[{"path":"/dev/sdb1","label":"PHOTOS","size":"15999000000","fstype":"vfat","mountpoint":"/media/ana/PHOTOS","hotplug":"1","rm":"1","type":"part","model":null},
                   {"path":"/dev/sdb2","label":null,"size":1000,"fstype":"crypto_LUKS","mountpoint":null,"hotplug":true,"rm":true,"type":"part","model":null}]},
      {"path":"/dev/sdc","label":null,"size":8000000000,"fstype":"iso9660","mountpoint":null,"hotplug":true,"rm":true,"type":"disk","model":"Clé d'essai",
       "children":[{"path":"/dev/sdc1","label":"LUMEN","size":1,"fstype":"iso9660","mountpoint":"/run/live/medium","hotplug":true,"rm":true,"type":"part","model":null},
                   {"path":"/dev/sdc2","label":"EFI","size":1,"fstype":"vfat","mountpoint":null,"hotplug":true,"rm":true,"type":"part","model":null}]},
      {"path":"/dev/sdd","label":"SANS PARTITION","size":4000,"fstype":"exfat","mountpoint":null,"hotplug":true,"rm":true,"type":"disk","model":null}
    ]}"#;

    #[test]
    fn seulement_les_disques_amovibles_hors_systeme() {
        let v = parse_lsblk(J);
        assert_eq!(v.iter().map(|d| d.id.as_str()).collect::<Vec<_>>(), ["/dev/sdb1", "/dev/sdb2", "/dev/sdd"]);
        assert_eq!((v[0].name.as_str(), v[0].seg.as_deref(), v[0].disk.as_str(), v[0].size), ("PHOTOS", Some("disque:PHOTOS"), "/dev/sdb", 15_999_000_000));
        assert!(v[1].encrypted && !v[1].usable && v[1].name == "Ultra Fit");
        assert_eq!((v[2].mount.as_deref(), v[2].usable), (None, true));
        assert!(parse_lsblk("pas du json").is_empty());
    }

    #[test]
    fn erreurs_lisibles() {
        assert!(explain("Error unmounting /dev/sdb1: target is busy").contains("encore ouvert"));
        assert!(root_of("disque:absent").is_err());
    }
}
