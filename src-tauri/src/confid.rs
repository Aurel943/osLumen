//! Journal de confidentialité (session Lumen OS) : quelle appli s'est servie de la caméra, du micro ou d'Internet, et quand.
//!
//! - Caméra : programmes de la personne qui tiennent un /dev/video* ouvert, et flux vidéo de PipeWire (portail de Flatpak).
//! - Micro : flux d'enregistrement de PipeWire, suivis en continu par « pw-dump --monitor ».
//! - Internet : connexions ouvertes vers l'extérieur (/proc/net), relevées toutes les 6 s ; une connexion plus brève peut échapper.
//!
//! Couper : le micro est rendu muet flux par flux, pour toute appli. Internet et la caméra le sont au lancement : par les
//! réglages de Flatpak pour la Boutique, dans un bac à sable bwrap pour les autres (quand Lumen les ouvre).
//! Rien ne sort de l'ordinateur : ni adresse visitée, ni contenu, seulement l'appli et l'heure.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

/// Nom de l'appli lancée par Lumen, transmis à ses processus.
pub const MARQUE: &str = "LUMEN_APPLI";
const JOURS: i64 = 30;
const JOUR: i64 = 86_400_000;
const PLEIN: usize = 5000;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Hash, Debug, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum Quoi { Camera, Micro, Reseau }
/// `app` : nom du fichier .desktop, « lumen », ou « exe:PROGRAMME » si l'appli n'est pas connue.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Usage { app: String, quoi: Quoi, debut: i64, fin: i64, #[serde(default)] vif: bool }
#[derive(Serialize, Deserialize, Default)]
pub struct Garde { #[serde(default)] journal: Vec<Usage>, #[serde(default)] coupes: BTreeMap<String, BTreeSet<Quoi>>, /** Applis en fenêtre protégée, et dossiers permis à chacune. */ #[serde(default)] protegees: BTreeMap<String, Vec<PathBuf>> }

struct Etat { garde: Garde, fichier: Option<PathBuf>, vifs: HashSet<(String, Quoi)>, ecrit: i64 }
static ETAT: Mutex<Option<Etat>> = Mutex::new(None);
static MARCHE: AtomicBool = AtomicBool::new(false);

fn maintenant() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }

/// Prolonge le dernier usage de cette appli s'il vient de s'arrêter, ou en commence un autre.
pub fn noter(j: &mut Vec<Usage>, app: &str, quoi: Quoi, t: i64) {
    let trou = if quoi == Quoi::Reseau { 10 * 60_000 } else { 15_000 };
    match j.iter_mut().rev().take(400).find(|u| u.app == app && u.quoi == quoi) {
        Some(u) if t - u.fin <= trou => u.fin = u.fin.max(t),
        _ => j.push(Usage { app: app.into(), quoi, debut: t, fin: t, vif: false }),
    }
}
pub fn elaguer(j: &mut Vec<Usage>, t: i64) {
    j.retain(|u| t - u.fin < JOURS * JOUR);
    if j.len() > PLEIN { let n = j.len() - PLEIN; j.drain(..n); }
}

// ---------------------------------------------------------------- À quelle appli appartient un programme ?

fn lien(p: &Path) -> Option<String> { std::fs::read_link(p).ok().map(|l| l.to_string_lossy().trim_end_matches(" (deleted)").to_string()) }
fn base(s: &str) -> &str { s.rsplit(['/', '\\']).next().unwrap_or(s) }
/// Programmes qui travaillent pour un autre : c'est leur parent qui compte.
fn auxiliaire(n: &str) -> bool { n.starts_with("WebKit") || matches!(n, "bwrap" | "xdg-dbus-proxy" | "gst-launch-1.0" | "gst-plugin-scanner") }
/// Services de la session : ils agissent pour les applis, suivies par ailleurs.
fn service(n: &str) -> bool { n.starts_with("pipewire") || n.starts_with("wireplumber") || n.starts_with("gvfs") || n.starts_with("xdg-") || matches!(n, "dbus-daemon" | "dbus-broker" | "systemd" | "gst-plugin-scanner") }

pub fn flatpak_id(info: &str) -> Option<String> {
    let mut dedans = false;
    info.lines().find_map(|l| { let l = l.trim(); if l.starts_with('[') { dedans = l == "[Application]"; } dedans.then(|| l.strip_prefix("name=")).flatten().map(str::to_string) })
}
/// Nom lisible d'un programme : le .exe sous Wine, le script d'un interpréteur, sinon le programme.
pub fn programme(exe: &str, args: &[&str]) -> String {
    let n = base(exe);
    if n.starts_with("wine") { if let Some(a) = args.iter().find(|a| a.to_ascii_lowercase().ends_with(".exe")) { return base(a).to_string(); } }
    if n.starts_with("python") || matches!(n, "perl" | "node" | "gjs-console" | "dash" | "bash" | "ruby") {
        // « python3 -c … » n'a pas de script : le nom du programme suffit.
        if let Some(a) = args.get(1).filter(|a| !a.starts_with('-')) { return base(a).trim_end_matches(".py").to_string(); }
    }
    n.to_string()
}
fn parent(p: &Path) -> Option<u32> { let s = std::fs::read_to_string(p.join("stat")).ok()?; s.rsplit(") ").next()?.split(' ').nth(1)?.parse().ok() }

/// Appli installée (ou « exe:programme ») à laquelle appartient un processus.
pub fn appli_du_processus(pid: u32) -> Option<String> { appli(Path::new("/proc"), pid) }
/// Appli d'un processus ; None pour un service de la session.
fn appli(proc_: &Path, pid: u32) -> Option<String> {
    let mut pid = pid;
    for _ in 0..12 {
        if pid == std::process::id() { return Some("lumen".into()); }
        let p = proc_.join(pid.to_string());
        if let Some(id) = std::fs::read_to_string(p.join("root/.flatpak-info")).ok().and_then(|s| flatpak_id(&s)) { return Some(id); }
        let env = std::fs::read(p.join("environ")).unwrap_or_default();
        let pre = format!("{MARQUE}=");
        if let Some(c) = env.split(|b| *b == 0).find_map(|v| std::str::from_utf8(v).ok()?.strip_prefix(&pre)) { if !c.is_empty() { return Some(c.into()); } }
        let cmd = std::fs::read(p.join("cmdline")).unwrap_or_default();
        let args: Vec<String> = cmd.split(|b| *b == 0).filter(|a| !a.is_empty()).map(|a| String::from_utf8_lossy(a).into_owned()).collect();
        let exe = lien(&p.join("exe")).or_else(|| args.first().cloned())?;
        let n = programme(&exe, &args.iter().map(String::as_str).collect::<Vec<_>>());
        if service(&n) { return None; }
        if !auxiliaire(&n) { return Some(if n.starts_with("lumen-os") { "lumen".into() } else { format!("exe:{n}") }); }
        pid = parent(&p)?;
        if pid < 2 { return None; }
    }
    None
}

// ---------------------------------------------------------------- Connexions vers l'extérieur

/// Adresse de /proc/net/tcp (hexadécimal, par mots de 32 bits dans l'ordre de la machine) : vers l'extérieur ?
pub fn dehors(hex: &str) -> bool {
    let mots: Vec<[u8; 4]> = hex.as_bytes().chunks(8).filter_map(|c| u32::from_str_radix(std::str::from_utf8(c).ok()?, 16).ok()).map(u32::to_ne_bytes).collect();
    let v4 = |o: [u8; 4]| o != [0; 4] && o[0] != 127;
    match mots.as_slice() {
        [a] => v4(*a),
        [a, b, c, d] if *a == [0; 4] && *b == [0; 4] => if *c == [0, 0, 0xff, 0xff] { v4(*d) } else { *c != [0; 4] || (*d != [0; 4] && *d != [0, 0, 0, 1]) },
        [..] => mots.len() == 4,
    }
}
/// Numéros (inodes) des connexions établies ou en cours vers l'extérieur.
pub fn connexions(table: &str, uid: u32) -> Vec<u64> {
    table.lines().skip(1).filter_map(|l| {
        let c: Vec<&str> = l.split_whitespace().collect();
        let (dest, etat) = (c.get(2)?.split(':').next()?, *c.get(3)?);
        // 01 : établie, 02 : en cours d'ouverture (et 01 pour un échange UDP avec un correspondant).
        (matches!(etat, "01" | "02") && dehors(dest) && c.get(7)?.parse() == Ok(uid)).then(|| c.get(9)?.parse().ok()).flatten()
    }).collect()
}

/// Applis qui tiennent une caméra ouverte, et applis reliées à l'extérieur.
fn relever(proc_: &Path, uid: u32, reseau: bool) -> HashSet<(String, Quoi)> {
    use std::os::unix::fs::MetadataExt;
    let camera = std::fs::read_dir("/dev").into_iter().flatten().flatten().any(|e| e.file_name().to_string_lossy().starts_with("video"));
    let mut vus = HashSet::new();
    let prises: HashSet<u64> = if reseau { ["tcp", "tcp6", "udp", "udp6"].iter().flat_map(|f| connexions(&std::fs::read_to_string(proc_.join("net").join(f)).unwrap_or_default(), uid)).collect() } else { HashSet::new() };
    if !camera && prises.is_empty() { return vus; }
    for e in std::fs::read_dir(proc_).into_iter().flatten().flatten() {
        let Some(pid) = e.file_name().to_str().and_then(|s| s.parse::<u32>().ok()) else { continue };
        if !e.metadata().is_ok_and(|m| m.uid() == uid) { continue; }
        let (mut c, mut r) = (false, false);
        for f in std::fs::read_dir(e.path().join("fd")).into_iter().flatten().flatten() {
            let Some(l) = lien(&f.path()) else { continue };
            if l.starts_with("/dev/video") { c = true; }
            else if let Some(i) = l.strip_prefix("socket:[").and_then(|x| x.trim_end_matches(']').parse().ok()) { r |= prises.contains(&i); }
        }
        if !c && !r { continue; }
        if let Some(a) = appli(proc_, pid) { if c { vus.insert((a.clone(), Quoi::Camera)); } if r { vus.insert((a, Quoi::Reseau)); } }
    }
    vus
}

// ---------------------------------------------------------------- PipeWire

#[derive(Clone, Debug, PartialEq)]
pub struct Flux { pub quoi: Quoi, pub app_id: Option<String>, pub pid: Option<u32>, pub bin: String, pub nom: String, pub actif: bool }
/// Met à jour les flux d'enregistrement d'après un morceau de « pw-dump --monitor ». Renvoie ceux qui viennent de changer.
pub fn suivre(flux: &mut BTreeMap<u64, Flux>, clients: &mut HashMap<u64, serde_json::Value>, objets: &[serde_json::Value]) -> Vec<u64> {
    let mut change = vec![];
    for o in objets {
        let Some(id) = o["id"].as_u64() else { continue };
        if o["info"].is_null() { if flux.remove(&id).is_some() { change.push(id); } clients.remove(&id); continue; }
        let p = &o["info"]["props"];
        if o["type"] == "PipeWire:Interface:Client" { clients.insert(id, p.clone()); continue; }
        let quoi = match p["media.class"].as_str() { Some("Stream/Input/Audio") => Quoi::Micro, Some("Stream/Input/Video") => Quoi::Camera, _ => continue };
        let vrai = |k: &str| p[k] == true || p[k] == "true";
        // Écoute de ce que joue l'ordinateur (vumètre, enregistrement de l'écran) : pas le micro.
        if vrai("stream.monitor") || vrai("stream.capture.sink") { continue; }
        let vide = serde_json::Value::Null;
        let c = p["client.id"].as_u64().or_else(|| p["client.id"].as_str()?.parse().ok()).and_then(|i| clients.get(&i)).unwrap_or(&vide);
        let texte = |k: &str| p[k].as_str().or(c[k].as_str()).unwrap_or_default().to_string();
        let nombre = |v: &serde_json::Value| v.as_u64().or_else(|| v.as_str()?.parse().ok()).map(|n| n as u32);
        let f = Flux {
            quoi, app_id: Some(texte("pipewire.access.portal.app_id")).filter(|s| !s.is_empty()),
            pid: nombre(&p["application.process.id"]).or_else(|| nombre(&c["application.process.id"])).or_else(|| nombre(&c["pipewire.sec.pid"])),
            bin: texte("application.process.binary"), nom: texte("application.name"), actif: o["info"]["state"] == "running",
        };
        if flux.get(&id) != Some(&f) { flux.insert(id, f); change.push(id); }
    }
    change
}
/// Dans un Flatpak, le numéro annoncé est celui du bac à sable : on retrouve le vrai par NSpid et le nom du programme.
fn appli_flux(f: &Flux) -> Option<String> {
    if let Some(a) = &f.app_id { return Some(a.clone()); }
    let proc_ = Path::new("/proc");
    let colle = |pid: u32| f.bin.is_empty() || lien(&proc_.join(pid.to_string()).join("exe")).is_some_and(|e| base(&e) == f.bin) || std::fs::read_to_string(proc_.join(pid.to_string()).join("comm")).is_ok_and(|c| f.bin.starts_with(c.trim()));
    if let Some(pid) = f.pid {
        if colle(pid) { return appli(proc_, pid); }
        for e in std::fs::read_dir(proc_).into_iter().flatten().flatten() {
            let Some(q) = e.file_name().to_str().and_then(|s| s.parse::<u32>().ok()) else { continue };
            let ns = std::fs::read_to_string(e.path().join("status")).ok().and_then(|s| s.lines().find_map(|l| l.strip_prefix("NSpid:").map(|v| v.split_whitespace().last().unwrap_or("").to_string())));
            if ns.as_deref() == Some(pid.to_string().as_str()) && colle(q) { return appli(proc_, q); }
        }
    }
    Some(format!("exe:{}", if f.bin.is_empty() { &f.nom } else { &f.bin }))
}

static FLUX: Mutex<BTreeMap<u64, (Quoi, String, bool)>> = Mutex::new(BTreeMap::new());
fn muet(id: u64, oui: bool) { let _ = crate::ctl_cmd::run_for("wpctl", &["set-mute", &id.to_string(), if oui { "1" } else { "0" }], 5); }
fn coupe(app: &str, q: Quoi) -> bool { ETAT.lock().unwrap().as_ref().is_some_and(|e| e.garde.coupes.get(app).is_some_and(|s| s.contains(&q))) }

fn ecouter(app: &tauri::AppHandle) {
    use std::io::BufReader;
    let Ok(mut c) = Command::new("pw-dump").args(["--monitor", "--no-colors"]).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).spawn() else { return };
    let (mut flux, mut clients) = (BTreeMap::new(), HashMap::new());
    if let Some(s) = c.stdout.take() {
        for l in serde_json::Deserializer::from_reader(BufReader::new(s)).into_iter::<Vec<serde_json::Value>>() {
            let Ok(l) = l else { break };
            for id in suivre(&mut flux, &mut clients, &l) {
                match flux.get(&id) {
                    None => { FLUX.lock().unwrap().remove(&id); }
                    Some(f) => if let Some(a) = appli_flux(f) {
                        if f.quoi == Quoi::Micro && coupe(&a, Quoi::Micro) { muet(id, true); }
                        FLUX.lock().unwrap().insert(id, (f.quoi, a, f.actif));
                    }
                }
                tour(app, false);
            }
        }
    }
    let _ = c.kill(); let _ = c.wait();
    FLUX.lock().unwrap().clear();
}

// ---------------------------------------------------------------- Relevé

fn sauver(e: &mut Etat, t: i64) {
    let Some(f) = &e.fichier else { return };
    e.ecrit = t; elaguer(&mut e.garde.journal, t);
    let _ = crate::sur::ecrire_json(f, &e.garde);
}
static CAMERAS: Mutex<Option<HashSet<(String, Quoi)>>> = Mutex::new(None);
/// Un relevé : `complet` relit aussi les programmes, sinon seulement les flux de PipeWire.
fn tour(app: &tauri::AppHandle, complet: bool) {
    use tauri::Emitter;
    static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    if !MARCHE.load(Ordering::Relaxed) { return; }
    if complet {
        let n = N.fetch_add(1, Ordering::Relaxed);
        // SAFETY : getuid n'échoue jamais.
        let l = relever(Path::new("/proc"), unsafe { libc::getuid() }, n % 2 == 0);
        let mut g = CAMERAS.lock().unwrap();
        // Entre deux relevés d'Internet, les connexions déjà vues restent « en cours ».
        let avant = if n % 2 == 0 { HashSet::new() } else { g.take().unwrap_or_default().into_iter().filter(|x| x.1 == Quoi::Reseau).collect() };
        *g = Some(l.into_iter().chain(avant).collect());
    }
    let mut vus = CAMERAS.lock().unwrap().clone().unwrap_or_default();
    vus.extend(FLUX.lock().unwrap().values().filter(|f| f.2).map(|f| (f.1.clone(), f.0)));
    let t = maintenant();
    let mut g = ETAT.lock().unwrap();
    let Some(e) = g.as_mut() else { return };
    // Rendu muet, un micro n'est pas utilisé.
    vus.retain(|(a, q)| *q != Quoi::Micro || !e.garde.coupes.get(a).is_some_and(|s| s.contains(q)));
    for (a, q) in &vus { noter(&mut e.garde.journal, a, *q, t); }
    let nouveau = e.vifs != vus;
    let visible = nouveau && e.vifs.symmetric_difference(&vus).any(|x| x.1 != Quoi::Reseau);
    e.vifs = vus;
    // Le fichier entier est réécrit : pour une durée qui s'allonge, toutes les 5 minutes suffisent, et rien si rien ne sert.
    if visible || (nouveau || !e.vifs.is_empty()) && t - e.ecrit > 5 * 60_000 { sauver(e, t); }
    drop(g);
    if nouveau { let _ = app.emit("confid", ()); }
}

#[derive(Serialize)]
pub struct Vue { journal: Vec<Usage>, coupes: BTreeMap<String, BTreeSet<Quoi>>, /** Applis en fenêtre protégée : dossiers permis, depuis le dossier personnel. */ protegees: BTreeMap<String, Vec<String>>, /** Caméra coupée pour tout l'ordinateur. */ camera_coupee: bool, /** Une caméra est branchée. */ camera: bool }

fn session() -> bool { std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") }
/// Lit les choix de la personne, avant toute ouverture d'appli.
pub fn ouvrir(app: &tauri::AppHandle) {
    use tauri::Manager;
    if !session() { return; }
    let mut g = ETAT.lock().unwrap();
    if g.is_some() { return; }
    let fichier = app.path().app_local_data_dir().ok().map(|d| { let _ = std::fs::create_dir_all(&d); d.join("confidentialite.json") });
    let garde = fichier.as_ref().map(|f| crate::sur::lire_ou_defaut(f)).unwrap_or_default();
    *g = Some(Etat { garde, fichier, vifs: HashSet::new(), ecrit: 0 });
}

/// Tient le journal, ou l'arrête. Les coupures, elles, restent en place.
#[tauri::command]
pub fn confid_regler(app: tauri::AppHandle, actif: bool) {
    ouvrir(&app);
    if !session() { return; }
    MARCHE.store(actif, Ordering::Relaxed);
    if !actif { if let Some(e) = ETAT.lock().unwrap().as_mut() { e.vifs.clear(); sauver(e, maintenant()); } }
    static LANCE: AtomicBool = AtomicBool::new(false);
    if LANCE.swap(true, Ordering::SeqCst) { return; }
    let a = app.clone();
    std::thread::spawn(move || loop { tour(&a, true); std::thread::sleep(std::time::Duration::from_secs(3)); });
    // PipeWire peut redémarrer pendant la session.
    std::thread::spawn(move || loop { ecouter(&app); std::thread::sleep(std::time::Duration::from_secs(10)); });
}
#[tauri::command]
pub fn confid_etat() -> Option<Vue> {
    let g = ETAT.lock().unwrap(); let e = g.as_ref()?;
    let mut journal = e.garde.journal.clone();
    let mut reste = e.vifs.clone();
    for u in journal.iter_mut().rev() { u.vif = reste.remove(&(u.app.clone(), u.quoi)); }
    let home = PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
    let protegees = e.garde.protegees.iter().map(|(a, l)| (a.clone(), l.iter().map(|p| p.strip_prefix(&home).unwrap_or(p).to_string_lossy().into_owned()).collect())).collect();
    Some(Vue { journal, coupes: e.garde.coupes.clone(), protegees, camera_coupee: Path::new("/etc/udev/rules.d/72-lumen-camera.rules").exists(), camera: std::fs::read_dir("/sys/class/video4linux").is_ok_and(|mut d| d.next().is_some()) })
}
#[tauri::command]
pub fn confid_effacer() { if let Some(e) = ETAT.lock().unwrap().as_mut() { e.garde.journal.clear(); sauver(e, maintenant()); } }

// ---------------------------------------------------------------- Couper

/// Réglages de Flatpak pour couper ou rendre (`large` : l'appli demande tous les appareils à l'origine).
pub fn regles_flatpak(q: Quoi, coupe: bool, large: bool) -> Vec<&'static str> {
    match (q, coupe) {
        (Quoi::Reseau, true) => vec!["--unshare=network"],
        (Quoi::Reseau, false) => vec!["--share=network"],
        (Quoi::Camera, true) if large => vec!["--nodevice=all", "--device=dri", "--device=shm"],
        (Quoi::Camera, false) if large => vec!["--device=all"],
        _ => vec![],
    }
}
/// None : pas une appli Flatpak. Sinon, ses droits d'origine.
fn metadonnees(id: &str) -> Option<String> {
    if !crate::store_cmd::valid_id(id) { return None; }
    crate::exe_cmd::which("flatpak")?;
    crate::ctl_cmd::run_for("flatpak", &["info", "--show-metadata", id], 15).ok().filter(|o| o.status.success()).map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
}
fn regler_flatpak(id: &str, q: Quoi, coupe: bool, meta: &str) -> Result<(), String> {
    let large = meta.lines().any(|l| l.strip_prefix("devices=").is_some_and(|d| d.split(';').any(|x| x == "all")));
    let r = regles_flatpak(q, coupe, large);
    if !r.is_empty() {
        let mut a = vec!["override", "--user"]; a.extend(r); a.push(id);
        let o = crate::ctl_cmd::run_for("flatpak", &a, 15)?;
        if !o.status.success() { return Err(String::from_utf8_lossy(&o.stderr).trim().to_string()); }
    }
    if q == Quoi::Camera {
        // Droit donné par le portail (fenêtre « autoriser la caméra ? »).
        let a: Vec<&str> = if coupe { vec!["permission-set", "devices", "camera", id, "no"] } else { vec!["permission-remove", "devices", "camera", id] };
        let _ = crate::ctl_cmd::run_for("flatpak", &a, 15);
    }
    Ok(())
}
#[tauri::command]
pub async fn confid_couper(app: String, quoi: Quoi, coupe: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if quoi != Quoi::Micro {
            if app == "lumen" || app.starts_with("exe:") { return Err("Lumen ne lance pas ce programme : seul le micro peut lui être coupé.".into()); }
            match metadonnees(&app) {
                Some(m) => regler_flatpak(&app, quoi, coupe, &m)?,
                None if coupe && !isolement() => return Err("l’isolement des applis (bubblewrap) n’est pas disponible sur cet ordinateur".into()),
                None => {}
            }
        }
        {
            let mut g = ETAT.lock().unwrap();
            let e = g.as_mut().ok_or("disponible dans la session Lumen OS seulement")?;
            let s = e.garde.coupes.entry(app.clone()).or_default();
            if coupe { s.insert(quoi); } else { s.remove(&quoi); }
            if s.is_empty() { e.garde.coupes.remove(&app); }
            sauver(e, maintenant());
        }
        if quoi == Quoi::Micro { let l: Vec<u64> = FLUX.lock().unwrap().iter().filter(|(_, f)| f.0 == Quoi::Micro && f.1 == app).map(|(i, _)| *i).collect(); for i in l { muet(i, coupe); } }
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

/// Ouvre désormais l'appli en fenêtre protégée, avec ces dossiers permis (chemins de l'interface) ; ou plus du tout protégée.
#[tauri::command]
pub async fn confid_proteger(app: tauri::AppHandle, cle: String, dossiers: Option<Vec<String>>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri::Manager;
        let l = match dossiers {
            None => None,
            Some(d) => {
                if !session() { return Err("disponible dans la session Lumen OS seulement".into()); }
                if !crate::apps_cmd::protegeable(&app.state::<crate::apps_cmd::AppsState>(), &cle) { return Err("Cette appli ne peut pas s’ouvrir en fenêtre protégée.".into()); }
                let m = crate::protege::manque();
                if !m.is_empty() { return Err(format!("Il manque à l’ordinateur : {}. Ces outils arrivent avec les mises à jour de Lumen OS.", m.join(", "))); }
                let home = app.path().home_dir().map_err(|e| e.to_string())?.canonicalize().map_err(|e| e.to_string())?;
                let mut l = vec![];
                for x in d { let p = crate::files_cmd::resolve_dir(&app, &x)?; if home.starts_with(&p) { return Err("Le dossier personnel entier ne peut pas être permis.".into()); } if !l.contains(&p) { l.push(p); } }
                Some(l)
            }
        };
        let mut g = ETAT.lock().unwrap();
        let e = g.as_mut().ok_or("disponible dans la session Lumen OS seulement")?;
        match l { Some(l) => { e.garde.protegees.insert(cle, l); } None => { e.garde.protegees.remove(&cle); } }
        sauver(e, maintenant());
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

fn isolement() -> bool { crate::ctl_cmd::run_for("bwrap", &["--dev-bind", "/", "/", "--unshare-net", "true"], 5).is_ok_and(|o| o.status.success()) }
/// Bac à sable d'une appli coupée d'Internet ou de la caméra ; vide s'il n'en faut pas.
pub fn enveloppe(coupes: &BTreeSet<Quoi>, cameras: &[String]) -> Vec<String> {
    let mut v: Vec<String> = ["bwrap", "--dev-bind", "/", "/"].map(String::from).into();
    if coupes.contains(&Quoi::Reseau) { v.push("--unshare-net".into()); }
    if coupes.contains(&Quoi::Camera) { for c in cameras { v.extend(["--bind".into(), "/dev/null".into(), c.clone()]); } }
    if v.len() == 4 { return vec![]; }
    v.push("--".into()); v
}
/// Commande d'une appli installée (`cle` : son fichier .desktop), marquée de son nom et isolée si la personne l'a voulu.
pub fn commande(cle: &str, run: &[String]) -> Command {
    crate::navigateurs::preparer(run);
    let flatpak = run.first().is_some_and(|r| base(r) == "flatpak") || run.iter().any(|a| a.starts_with("--command=")) && run.iter().any(|a| a == "run");
    let (coupes, protegee, base) = ETAT.lock().unwrap().as_ref().map(|e| (e.garde.coupes.get(cle).cloned().unwrap_or_default(), e.garde.protegees.get(cle).cloned(), e.fichier.as_ref().and_then(|f| f.parent()).map(|d| d.join("protegees")))).unwrap_or_default();
    if let (Some(dossiers), Some(base), true) = (protegee, base, crate::protege::possible(run)) {
        let d = crate::protege::Demande { cle: cle.into(), base, dossiers, internet: !coupes.contains(&Quoi::Reseau), camera: !coupes.contains(&Quoi::Camera), run: run.to_vec() };
        // Impossible de le préparer : rien ne s'ouvre, plutôt qu'une appli sans protection.
        let c = crate::protege::commande(&d).unwrap_or_else(|| vec!["false".into()]);
        let mut p = Command::new(&c[0]);
        p.args(&c[1..]).env(MARQUE, cle);
        return p;
    }
    let env = if coupes.is_empty() || flatpak { vec![] } else {
        let cams: Vec<String> = std::fs::read_dir("/dev").into_iter().flatten().flatten().filter(|e| { let n = e.file_name(); let n = n.to_string_lossy(); n.starts_with("video") || n.starts_with("media") }).map(|e| e.path().to_string_lossy().into_owned()).collect();
        enveloppe(&coupes, &cams)
    };
    let l: Vec<&String> = env.iter().chain(run).collect();
    let mut c = Command::new(l[0]);
    c.args(&l[1..]);
    if cfg!(target_os = "linux") { c.env(MARQUE, cle); }
    c
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn journal_regroupe_et_oublie() {
        let mut j = vec![];
        noter(&mut j, "a", Quoi::Micro, 1000); noter(&mut j, "b", Quoi::Micro, 2000); noter(&mut j, "a", Quoi::Micro, 9000); noter(&mut j, "a", Quoi::Micro, 60_000);
        assert_eq!(j.iter().map(|u| (u.app.as_str(), u.debut, u.fin)).collect::<Vec<_>>(), [("a", 1000, 9000), ("b", 2000, 2000), ("a", 60_000, 60_000)]);
        elaguer(&mut j, 30 * JOUR + 9000); assert_eq!(j.len(), 1);
    }
    #[test]
    fn adresses_et_connexions() {
        assert!(!dehors("0100007F") && !dehors("00000000") && dehors("08080808"));
        assert!(!dehors("00000000000000000000000001000000") && !dehors("0000000000000000FFFF00000100007F") && dehors("0000000000000000FFFF000008080808") && dehors("B80D0120000000000000000001000000"));
        let t = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n\
   0: 0100007F:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 11 1\n\
   1: 0200000A:D431 08080808:01BB 01 00000000:00000000 00:00000000 00000000  1000        0 22 1\n\
   2: 0200000A:D431 08080808:01BB 06 00000000:00000000 00:00000000 00000000  1000        0 33 1\n\
   3: 0200000A:D431 08080808:01BB 01 00000000:00000000 00:00000000 00000000     0        0 44 1\n";
        assert_eq!(connexions(t, 1000), [22]);
    }
    #[test]
    fn reconnait_les_programmes() {
        assert_eq!(flatpak_id("[Instance]\nname=non\n[Application]\nname=org.exemple.Appli\nruntime=x\n").as_deref(), Some("org.exemple.Appli"));
        assert_eq!(programme("/usr/lib/wine/wine64-preloader", &["C:\\Jeux\\Partie.exe", "-x"]), "Partie.exe");
        assert_eq!(programme("/usr/bin/python3.13", &["python3", "/usr/bin/orca.py"]), "orca");
        assert_eq!(programme("/usr/bin/python3.13", &["python3", "-c", "import x"]), "python3.13");
        assert_eq!(programme("/usr/bin/gimp", &["gimp", "a.png"]), "gimp");
    }
    #[test]
    fn suit_pipewire() {
        let (mut f, mut c) = (BTreeMap::new(), HashMap::new());
        let n = |id: u64, etat: &str, plus: serde_json::Value| { let mut p = json!({ "media.class": "Stream/Input/Audio", "client.id": 5 }); p.as_object_mut().unwrap().extend(plus.as_object().unwrap().clone()); json!({ "id": id, "type": "PipeWire:Interface:Node", "info": { "state": etat, "props": p } }) };
        let cl = json!({ "id": 5, "type": "PipeWire:Interface:Client", "info": { "props": { "application.name": "Appel", "application.process.id": "42", "application.process.binary": "appel" } } });
        assert_eq!(suivre(&mut f, &mut c, &[cl, n(9, "running", json!({})), n(10, "running", json!({ "stream.capture.sink": true }))]), [9]);
        assert_eq!((f[&9].pid, f[&9].nom.as_str(), f[&9].actif), (Some(42), "Appel", true));
        assert!(suivre(&mut f, &mut c, &[n(9, "running", json!({}))]).is_empty());
        assert_eq!(suivre(&mut f, &mut c, &[n(9, "suspended", json!({}))]), [9]);
        assert_eq!(suivre(&mut f, &mut c, &[json!({ "id": 9, "info": null })]), [9]); assert!(f.is_empty());
    }
    #[test]
    fn isole_selon_le_choix() {
        let s = |q: &[Quoi]| q.iter().copied().collect::<BTreeSet<_>>();
        assert!(enveloppe(&s(&[Quoi::Micro]), &["/dev/video0".into()]).is_empty());
        assert_eq!(enveloppe(&s(&[Quoi::Reseau, Quoi::Camera]), &["/dev/video0".into()]).join(" "), "bwrap --dev-bind / / --unshare-net --bind /dev/null /dev/video0 --");
        assert!(regles_flatpak(Quoi::Camera, true, false).is_empty());
        let c = commande("gimp", &["gimp".into(), "x".into()]); assert_eq!(c.get_program(), "gimp"); assert!(c.get_envs().any(|(k, _)| k == MARQUE));
    }
}
