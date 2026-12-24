//! Dossiers partagés du réseau (SMB) : NAS, autres ordinateurs. GVFS les ouvre au nom de l'utilisateur, sans droits
//! d'administrateur, et les présente comme un dossier dans /run/user/UID/gvfs.
//! L'interface les désigne comme les disques externes, par « disque:PARTAGE sur SERVEUR » en tête de chemin.
//! Un partage retenu est noté dans `app_config_dir/partages.json`, sans mot de passe : celui-ci va dans le coffre.

use crate::drives_cmd::{Drive, PREFIX};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq, Default)]
pub struct Partage { pub server: String, pub share: String, #[serde(default)] pub user: String }

impl Partage {
    fn uri(&self) -> String { format!("smb://{}/{}", hote(&self.server), code(&self.share)) }
    fn nom(&self) -> String { format!("{} sur {}", self.share, self.server) }
    pub fn seg(&self) -> String { format!("{PREFIX}{}", self.nom()) }
}
/// Partages ouverts : nom et dossier où GVFS les présente.
static OUVERTS: Mutex<Vec<(Partage, PathBuf)>> = Mutex::new(Vec::new());
/// Partages retenus, lus une fois.
static RETENUS: Mutex<Option<Vec<Partage>>> = Mutex::new(None);

fn code(s: &str) -> String { s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-._~$".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect() }
fn hote(s: &str) -> String { if s.contains(':') { format!("[{s}]") } else { s.to_string() } }

/// « \\nas\photos », « smb://nas/photos », « nas/photos » ou « nas » → (serveur, partage éventuel).
pub fn adresse(s: &str) -> Option<(String, Option<String>)> {
    let s = s.trim().replace('\\', "/");
    let s = s.strip_prefix("smb://").or_else(|| s.strip_prefix("//")).unwrap_or(&s);
    let (h, reste) = s.split_once('/').unwrap_or((s, ""));
    let h = h.trim_matches(['[', ']']).to_ascii_lowercase();
    let bon = !h.is_empty() && h.len() <= 253 && !h.starts_with(['-', '.']) && (h.chars().all(|c| c.is_alphanumeric() || "-._".contains(c)) || h.parse::<std::net::Ipv6Addr>().is_ok());
    let p = reste.split('/').next().unwrap_or("").trim();
    // Noms de partage : sans caractère de contrôle ni séparateur.
    if !bon || p.len() > 80 || p.chars().any(|c| c.is_control() || "\"/:|<>+=;,?*".contains(c)) || p == ".." || p == "." { return None; }
    Some((h, (!p.is_empty()).then(|| p.to_string())))
}

fn fichier(app: &tauri::AppHandle) -> Option<PathBuf> { app.path().app_config_dir().ok().map(|d| d.join("partages.json")) }
fn retenus(app: &tauri::AppHandle) -> Vec<Partage> {
    RETENUS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(|| {
        fichier(app).and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice::<Vec<Partage>>(&b).ok()).unwrap_or_default()
            .into_iter().filter(|p| adresse(&format!("{}/{}", p.server, p.share)) == Some((p.server.clone(), Some(p.share.clone())))).collect()
    }).clone()
}
fn retenir(app: &tauri::AppHandle, f: impl FnOnce(&mut Vec<Partage>)) -> Result<(), String> {
    let mut l = retenus(app);
    f(&mut l);
    let p = fichier(app).ok_or("dossier de réglages introuvable")?;
    if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())?; }
    std::fs::write(&p, serde_json::to_vec_pretty(&l).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    *RETENUS.lock().unwrap_or_else(|e| e.into_inner()) = Some(l);
    Ok(())
}

/// Dossier d'un partage ouvert, d'après le nom que lui donne GVFS (« smb-share:server=nas,share=photos,user=ada »).
fn est_dossier_de(nom: &str, p: &Partage) -> bool {
    let Some(l) = nom.strip_prefix("smb-share:") else { return false };
    let v = |k: &str| l.split(',').find_map(|x| x.strip_prefix(k)).map(decoder).unwrap_or_default().to_lowercase();
    v("server=") == p.server && v("share=") == p.share.to_lowercase()
}
fn decoder(s: &str) -> String {
    let b = s.as_bytes();
    let (mut v, mut i) = (Vec::new(), 0);
    while i < b.len() {
        match s.get(i + 1..i + 3).filter(|_| b[i] == b'%').and_then(|h| u8::from_str_radix(h, 16).ok()) { Some(x) => { v.push(x); i += 3; } None => { v.push(b[i]); i += 1; } }
    }
    String::from_utf8_lossy(&v).into_owned()
}
#[cfg(target_os = "linux")]
fn dossier_gvfs() -> Option<PathBuf> { std::env::var_os("XDG_RUNTIME_DIR").map(|d| PathBuf::from(d).join("gvfs")) }

/// Partages ouverts et partages retenus, présentés comme des disques. Ne touche jamais au réseau : la liste des
/// dossiers de GVFS vient de l'ordinateur, un NAS éteint ne peut donc pas figer l'interface.
#[cfg(target_os = "linux")]
pub fn liste(app: Option<&tauri::AppHandle>) -> Vec<Drive> {
    let noms: Vec<String> = dossier_gvfs().and_then(|d| std::fs::read_dir(d).ok()).map(|r| r.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default();
    let mut o = OUVERTS.lock().unwrap_or_else(|e| e.into_inner());
    o.retain(|(p, _)| noms.iter().any(|n| est_dossier_de(n, p)));
    let disque = |p: &Partage, m: Option<&PathBuf>| Drive {
        id: p.uri(), disk: p.uri(), name: p.nom(), size: 0, free: None, mount: m.map(|m| m.to_string_lossy().into_owned()),
        seg: m.map(|_| p.seg()), usable: true, encrypted: false, net: true, user: p.user.clone(), tel: false,
    };
    let mut v: Vec<Drive> = o.iter().map(|(p, m)| disque(p, Some(m))).collect();
    for p in app.map(retenus).unwrap_or_default() { if !v.iter().any(|d| d.id == p.uri()) { v.push(disque(&p, None)); } }
    v.extend(telephones::liste(&noms));
    v.sort_by(|a, b| a.name.cmp(&b.name));
    v
}
#[cfg(not(target_os = "linux"))]
pub fn liste(_: Option<&tauri::AppHandle>) -> Vec<Drive> { vec![] }

/// Téléphones et appareils photo branchés en USB (MTP et PTP), ouverts par GVFS comme les partages.
#[cfg(target_os = "linux")]
mod telephones {
    use super::*;
    use std::time::{Duration, Instant};

    pub fn de(uri: &str) -> bool { uri.starts_with("mtp://") || uri.starts_with("gphoto2://") }
    /// « gio mount -li » : (nom, adresse) des téléphones.
    pub fn lire(t: &str) -> Vec<(String, String)> {
        let (mut nom, mut v) = (String::new(), Vec::<(String, String)>::new());
        for l in t.lines().map(str::trim) {
            if let Some(n) = l.strip_prefix("Volume(").and_then(|l| l.split_once("): ")) { nom = n.1.split(" -> ").next().unwrap_or(n.1).trim().replace('/', "-"); }
            else if let Some(u) = l.strip_prefix("activation_root=").filter(|u| de(u)) {
                if v.iter().any(|x| x.1 == u) { continue; }
                let base = if nom.is_empty() { "Téléphone".to_string() } else { nom.clone() };
                let mut n = base.clone();
                for i in 2.. { if v.iter().any(|x| x.0 == n) { n = format!("{base} {i}"); } else { break; } }
                v.push((n, u.to_string()));
            }
        }
        v
    }
    /// Appareils USB qui parlent MTP ou PTP, lus dans /sys : sans eux, rien d'autre n'est lancé.
    fn branches() -> String {
        let lu = |p: &std::path::Path, f: &str| std::fs::read_to_string(p.join(f)).unwrap_or_default();
        let mut v: Vec<String> = std::fs::read_dir("/sys/bus/usb/devices").into_iter().flatten().flatten().map(|e| e.path())
            .filter(|p| lu(p, "bInterfaceClass").trim() == "06" || lu(p, "interface").to_uppercase().contains("MTP"))
            .map(|p| p.to_string_lossy().into_owned()).collect();
        v.sort(); v.join(" ")
    }
    type Vus = (String, Option<Instant>, Vec<(String, String)>);
    static VUS: Mutex<Vus> = Mutex::new((String::new(), None, Vec::new()));
    fn connus() -> Vec<(String, String)> {
        let b = branches();
        let mut g = VUS.lock().unwrap_or_else(|e| e.into_inner());
        if b.is_empty() { *g = (b, None, vec![]); return vec![]; }
        if g.0 != b || g.1.is_none_or(|t| t.elapsed() > Duration::from_secs(10)) {
            let l = crate::ctl_cmd::ok_for("gio", &["mount", "-li"], 8).map(|s| lire(&s)).unwrap_or_default();
            *g = (b, Some(Instant::now()), l);
        }
        g.2.clone()
    }
    /// Dossier GVFS d'un téléphone (« mtp:host=Google_Pixel_7 ») : le même appareil que l'adresse « mtp://Google_Pixel_7/ ».
    pub fn est_dossier_de(dossier: &str, uri: &str) -> bool {
        let Some((s, h)) = uri.split_once("://") else { return false };
        dossier.strip_prefix(s).and_then(|d| d.strip_prefix(":host=")).is_some_and(|d| decoder(d) == decoder(h.trim_end_matches('/')))
    }
    pub fn liste(noms: &[String]) -> Vec<Drive> {
        let racine = dossier_gvfs();
        connus().into_iter().map(|(nom, uri)| {
            let m = noms.iter().find(|n| est_dossier_de(n, &uri)).and_then(|n| racine.as_ref().map(|r| r.join(n)));
            // « (USB) » : une clé peut porter le même nom qu'un téléphone.
            Drive { id: uri.clone(), disk: uri, seg: m.as_ref().map(|_| format!("{PREFIX}{nom} (USB)")), name: nom, size: 0, free: None, mount: m.map(|m| m.to_string_lossy().into_owned()),
                usable: true, encrypted: false, net: true, user: String::new(), tel: true }
        }).collect()
    }
}

/// Ouvre un téléphone branché : il doit être déverrouillé et accepter le transfert de fichiers.
#[tauri::command]
pub async fn tel_ouvrir(app: tauri::AppHandle, id: String) -> Result<Drive, String> {
    #[cfg(target_os = "linux")]
    {
        let d = tauri::async_runtime::spawn_blocking(move || {
            let l = || liste(None).into_iter().find(|d| d.tel && d.id == id);
            let d = l().ok_or("téléphone débranché")?;
            if d.mount.is_none() {
                let u = d.id.clone();
                gvfs::attendre(40, || gvfs::monter(u, String::new(), None)).map_err(|_| "déverrouillez le téléphone, puis choisissez « Transfert de fichiers » (Android) ou « Se fier à cet ordinateur » (iPhone), et réessayez")?;
            }
            l().filter(|d| d.mount.is_some()).ok_or_else(|| "le téléphone est ouvert, mais son dossier est indisponible (paquet gvfs-fuse manquant)".to_string())
        }).await.map_err(|e| e.to_string())??;
        crate::drives_cmd::allow(&app, std::slice::from_ref(&d));
        Ok(d)
    }
    #[cfg(not(target_os = "linux"))]
    { let _ = (app, id); Err("indisponible sur ce système".into()) }
}
/// Ferme un téléphone : il peut être débranché.
#[tauri::command]
pub async fn tel_fermer(id: String) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        if !telephones::de(&id) { return Err("ce n’est pas un téléphone".into()); }
        tauri::async_runtime::spawn_blocking(move || gvfs::demonter(&id)).await.map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "linux"))]
    { let _ = id; Err("indisponible sur ce système".into()) }
}

#[cfg(target_os = "linux")]
mod gvfs {
    use super::*;
    use webkit2gtk::gio::{self, prelude::*};
    use webkit2gtk::glib;
    use std::cell::RefCell;
    use std::rc::Rc;
    use std::time::Duration;

    /// Exécute une tâche de GIO dans son propre fil, avec un délai maximal : l'interface ne se fige pas.
    pub fn attendre<T: 'static, F: std::future::Future<Output = Result<T, String>> + 'static>(secondes: u64, f: impl FnOnce() -> F) -> Result<T, String> {
        let c = glib::MainContext::new();
        c.with_thread_default(|| c.block_on(async move {
            match glib::future_with_timeout(Duration::from_secs(secondes), f()).await { Ok(r) => r, Err(_) => Err("le serveur ne répond pas".into()) }
        })).map_err(|e| e.to_string())?
    }

    /// « besoin » : le serveur demande un nom et un mot de passe. « refus » : ceux qu'on a donnés sont faux.
    pub async fn monter(uri: String, user: String, mdp: Option<String>) -> Result<Option<PathBuf>, String> {
        let f = gio::File::for_uri(&uri);
        let essais = Rc::new(RefCell::new(0));
        let op = gio::MountOperation::new();
        let (e, u) = (essais.clone(), user.clone());
        op.connect_ask_password(move |op, _, _, _, flags| {
            *e.borrow_mut() += 1;
            let anonyme = u.is_empty() && mdp.is_none();
            if *e.borrow() > 1 || (anonyme && !flags.contains(gio::AskPasswordFlags::ANONYMOUS_SUPPORTED)) { op.reply(gio::MountOperationResult::Aborted); return; }
            if anonyme { op.set_anonymous(true); } else {
                // « DOMAINE\ada » : domaine d'entreprise.
                let (d, n) = u.split_once('\\').unwrap_or(("WORKGROUP", &u));
                op.set_username(Some(n)); op.set_domain(Some(d)); op.set_password(Some(mdp.as_deref().unwrap_or_default()));
            }
            op.set_password_save(gio::PasswordSave::Never);
            op.reply(gio::MountOperationResult::Handled);
        });
        match f.mount_enclosing_volume_future(gio::MountMountFlags::NONE, Some(&op)).await {
            Ok(()) => {}
            Err(e) if e.matches(gio::IOErrorEnum::AlreadyMounted) => {}
            Err(e) if *essais.borrow() > 0 && (e.matches(gio::IOErrorEnum::Cancelled) || e.matches(gio::IOErrorEnum::FailedHandled) || e.matches(gio::IOErrorEnum::PermissionDenied)) => {
                return Err(if user.is_empty() { "besoin" } else { "refus" }.into());
            }
            Err(e) if e.matches(gio::IOErrorEnum::NotSupported) => return Err("partages réseau indisponibles (paquet gvfs-backends manquant)".into()),
            Err(e) => return Err(expliquer(e.message())),
        }
        Ok(f.path())
    }
    pub fn expliquer(e: &str) -> String {
        let m = e.to_lowercase();
        if m.contains("permission denied") || m.contains("access denied") { "refus".into() }
        else if m.contains("no such file") || m.contains("not found") || m.contains("aucun fichier") { "ce partage n’existe pas sur ce serveur".into() }
        else if ["timed out", "no route", "unreachable", "refused", "connexion refusée", "invalid argument", "argument invalide", "délai"].iter().any(|x| m.contains(x)) { "serveur introuvable : vérifiez son nom, et qu’il est allumé sur le même réseau".into() }
        else { e.to_string() }
    }
    /// GIO attend ici la boucle principale du programme : sa commande est plus sûre depuis un autre fil.
    pub fn demonter(uri: &str) -> Result<(), String> {
        crate::ctl_cmd::ok_for("gio", &["mount", "-u", "-f", uri], 20).map(|_| ()).map_err(|e| {
            if e.to_lowercase().contains("busy") { "un fichier de ce partage est encore ouvert".into() } else { e.lines().last().unwrap_or("échec").trim().to_string() }
        })
    }
    /// Noms de ce que contient une adresse déjà ouverte (partages d'un serveur).
    pub fn contenu(uri: &str) -> Result<Vec<String>, String> {
        let l = gio::File::for_uri(uri).enumerate_children("standard::name,standard::display-name", gio::FileQueryInfoFlags::NONE, gio::Cancellable::NONE).map_err(|e| expliquer(e.message()))?;
        Ok(l.flatten().map(|i| i.display_name().to_string()).collect())
    }
}

/// Dossier d'un partage ouvert.
pub fn dossier(seg: &str) -> Option<PathBuf> { liste(None).into_iter().find(|d| d.seg.as_deref() == Some(seg)).and_then(|d| d.mount).map(PathBuf::from) }

/// Résultat d'une connexion : le partage ouvert, ou la liste des partages du serveur s'il n'en est pas demandé.
#[derive(Serialize)]
pub struct Connexion { drive: Option<Drive>, shares: Vec<String> }

/// Ouvre un partage. Erreurs « besoin » et « refus » : l'interface demande le nom et le mot de passe.
/// Sans mot de passe donné, celui du coffre est essayé.
#[tauri::command]
pub async fn share_connect(app: tauri::AppHandle, address: String, user: String, password: Option<String>, keep: bool) -> Result<Connexion, String> {
    #[cfg(target_os = "linux")]
    {
        let (server, share) = adresse(&address).ok_or("adresse non reconnue : par exemple « nas » ou « nas/photos »")?;
        let user = user.trim().to_string();
        let a = app.clone();
        let r = tauri::async_runtime::spawn_blocking(move || {
            let (user, secret) = (user, format!("smb://{}", hote(&server)));
            let mdp = password.filter(|p| !p.is_empty()).or_else(|| crate::coffre::avec(&a, |c, _| Ok(c.secret(&secret, &user))).ok().flatten());
            let p = Partage { server, share: share.clone().unwrap_or_default(), user };
            let uri = p.uri();
            let chemin = gvfs::attendre(30, || gvfs::monter(uri.clone(), p.user.clone(), mdp.clone()))?;
            if keep { if let Some(m) = &mdp { let _ = crate::coffre::avec(&a, |c, f| c.garder_secret(f, &secret, &p.user, m)); } }
            if share.is_none() {
                let mut shares: Vec<String> = gvfs::contenu(&uri)?.into_iter().filter(|n| !n.ends_with('$') && adresse(&format!("x/{n}")).is_some_and(|x| x.1.as_deref() == Some(n))).collect();
                shares.sort();
                let _ = gvfs::demonter(&uri);
                return Ok((None, shares));
            }
            let d = chemin.ok_or("le partage est ouvert, mais son dossier est indisponible (paquet gvfs-fuse manquant)")?;
            let mut o = OUVERTS.lock().unwrap_or_else(|e| e.into_inner());
            o.retain(|(x, _)| x.uri() != p.uri());
            o.push((p.clone(), d));
            drop(o);
            Ok::<_, String>((Some(p), vec![]))
        }).await.map_err(|e| e.to_string())??;
        let Some(p) = r.0 else { return Ok(Connexion { drive: None, shares: r.1 }) };
        if keep { retenir(&app, |l| { l.retain(|x| x.uri() != p.uri()); l.push(p.clone()); })?; }
        let d = liste(None).into_iter().find(|d| d.id == p.uri()).ok_or("le partage s’est refermé")?;
        crate::drives_cmd::allow(&app, std::slice::from_ref(&d));
        Ok(Connexion { drive: Some(d), shares: vec![] })
    }
    #[cfg(not(target_os = "linux"))]
    { let _ = (app, address, user, password, keep); Err("indisponible sur ce système".into()) }
}

/// Ferme un partage ; `forget` : l'oublie aussi, avec son mot de passe s'il ne sert plus.
#[tauri::command]
pub async fn share_disconnect(app: tauri::AppHandle, id: String, forget: bool) -> Result<(), String> {
    let ouvert = OUVERTS.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|(p, _)| p.uri() == id);
    #[cfg(target_os = "linux")]
    if ouvert {
        let u = id.clone();
        tauri::async_runtime::spawn_blocking(move || gvfs::demonter(&u)).await.map_err(|e| e.to_string())??;
    }
    if ouvert { OUVERTS.lock().unwrap_or_else(|e| e.into_inner()).retain(|(p, _)| p.uri() != id); }
    if forget {
        let mut parti = None;
        retenir(&app, |l| { parti = l.iter().position(|p| p.uri() == id).map(|i| l.remove(i)); })?;
        if let Some(p) = parti.filter(|p| !retenus(&app).iter().any(|x| x.server == p.server && x.user == p.user)) {
            let _ = crate::coffre::avec(&app, |c, f| c.oublier_secret(f, &format!("smb://{}", hote(&p.server)), &p.user));
        }
    }
    Ok(())
}

/// Supprime définitivement un élément d'un partage : il n'y a pas de corbeille sur le réseau (l'interface prévient).
#[tauri::command]
pub async fn share_remove(app: tauri::AppHandle, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let seg = path.split('/').next().unwrap_or_default();
        if dossier(seg).is_none() { return Err("ce n’est pas un partage ouvert".to_string()); }
        let p = crate::files_cmd::resolve(&app, &path)?;
        let m = p.symlink_metadata().map_err(|e| e.to_string())?;
        if m.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) }.map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}

/// Ordinateurs et NAS qui s'annoncent sur le réseau.
#[tauri::command]
pub async fn share_discover() -> Vec<String> {
    #[cfg(target_os = "linux")]
    {
        tauri::async_runtime::spawn_blocking(|| {
            let mut v: Vec<String> = crate::ctl_cmd::ok_for("avahi-browse", &["-rtpk", "_smb._tcp"], 8).map(|s| annonces(&s)).unwrap_or_default();
            v.sort(); v.dedup(); v
        }).await.unwrap_or_default()
    }
    #[cfg(not(target_os = "linux"))]
    { vec![] }
}
/// Noms des serveurs d'après « avahi-browse -rtp » (septième champ des lignes résolues, qui commencent par « = »).
fn annonces(s: &str) -> Vec<String> {
    s.lines().filter(|l| l.starts_with('=')).filter_map(|l| l.split(';').nth(6)).filter_map(|h| adresse(h)).map(|(h, _)| h).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn adresses() {
        let p = |a: &str, b: &str| Some((a.to_string(), Some(b.to_string())));
        assert_eq!(adresse(r"\\NAS\Photos de famille\2024"), p("nas", "Photos de famille"));
        assert_eq!(adresse("smb://nas.local/photos/"), p("nas.local", "photos"));
        assert_eq!(adresse(" 192.168.1.20 "), Some(("192.168.1.20".into(), None)));
        assert_eq!(adresse("smb://[fe80::1]/x"), p("fe80::1", "x"));
        for x in ["", "//", "-o/x", "a b/x", "nas/..", "nas/a:b", "http://nas/x", "ada@nas/x"] { assert_eq!(adresse(x), None, "{x}"); }
    }
    #[test]
    fn dossiers_de_gvfs() {
        let p = Partage { server: "nas".into(), share: "Photos été".into(), user: String::new() };
        assert_eq!(p.uri(), "smb://nas/Photos%20%C3%A9t%C3%A9");
        assert_eq!(p.seg(), "disque:Photos été sur nas");
        assert!(est_dossier_de("smb-share:server=nas,share=photos%20%C3%A9t%C3%A9,user=ada", &p));
        for x in ["smb-share:server=nas2,share=photos%20%C3%A9t%C3%A9", "sftp:host=nas", "smb-share:server=nas,share=photos"] { assert!(!est_dossier_de(x, &p), "{x}"); }
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn telephones_branches() {
        let t = "Drive(0): Disque\n  Type: GProxyDrive (GProxyVolumeMonitorUDisks2)\n  Volume(0): CLE\n    ids:\n     uuid: '1'\n    can_mount=1\nVolume(0): Pixel 7\n  Type: GProxyVolume (GProxyVolumeMonitorMTP)\n  ids:\n   unix-device: '/dev/bus/usb/001/005'\n  activation_root=mtp://Google_Pixel_7_1A2B/\n  themed icons:  [phone]\nVolume(1): Pixel 7\n  activation_root=mtp://Google_Pixel_7_9Z/\nVolume(2): iPhone\n  activation_root=gphoto2://Apple_Inc._iPhone_00/\nVolume(3): x\n  activation_root=afc://1/\n";
        let l = telephones::lire(t);
        assert_eq!(l.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["Pixel 7", "Pixel 7 2", "iPhone"]);
        assert!(telephones::est_dossier_de("mtp:host=Google_Pixel_7_1A2B", &l[0].1) && !telephones::est_dossier_de("mtp:host=Google_Pixel_7_1A2B", &l[1].1));
        assert!(telephones::est_dossier_de("gphoto2:host=Apple_Inc._iPhone_00", &l[2].1) && !telephones::est_dossier_de("smb-share:server=x", &l[2].1));
    }
    #[test]
    fn annonces_du_reseau() {
        assert_eq!(annonces("+;eth0;IPv4;NAS;_smb._tcp;local\n=;eth0;IPv4;NAS\\032du\\032salon;_smb._tcp;local;nas.local;192.168.1.20;445;\n"), ["nas.local"]);
    }
    /// Vrai serveur : LUMEN_SMB="serveur partage utilisateur motdepasse" cargo test --lib -- --ignored vrai_partage
    #[test]
    #[ignore]
    #[cfg(target_os = "linux")]
    fn vrai_partage() {
        let e = std::env::var("LUMEN_SMB").unwrap();
        let v: Vec<&str> = e.split(' ').collect();
        let u = format!("smb://{}/{}", v[0], v[1]);
        let m = |u: &str, n: &str, p: Option<&str>| { let (u, n, p) = (u.to_string(), n.to_string(), p.map(str::to_string)); gvfs::attendre(30, move || gvfs::monter(u, n, p)) };
        assert_eq!(m(&u, "", None), Err("besoin".into()));
        assert_eq!(m(&u, v[2], Some("faux")), Err("refus".into()));
        println!("absent : {:?}", m(&format!("smb://{}/absent", v[0]), v[2], Some(v[3])));
        println!("serveur absent : {:?}", m("smb://127.0.0.9:9/x", v[2], Some(v[3])));
        let d = m(&u, v[2], Some(v[3])).unwrap().expect("dossier");
        println!("{}", d.display());
        std::fs::write(d.join("écrit.txt"), "bonjour").unwrap();
        assert_eq!(std::fs::read_to_string(d.join("écrit.txt")).unwrap(), "bonjour");
        std::fs::remove_file(d.join("écrit.txt")).unwrap();
        gvfs::demonter(&u).unwrap();
        let s = format!("smb://{}/", v[0]);
        m(&s, v[2], Some(v[3])).unwrap();
        let l = gvfs::contenu(&s).unwrap();
        println!("{l:?}");
        assert!(l.iter().any(|x| x == v[1]));
    }
}
