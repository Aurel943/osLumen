//! Téléphone : une page web ouverte par QR code, pour échanger photos, fichiers et textes par le réseau de la maison.
//!
//! Le serveur n'existe que tant que l'appli Téléphone est ouverte, sur l'adresse locale de l'ordinateur seulement. La page
//! elle-même est publique ; toute demande est ensuite chiffrée avec la clé du QR code (voir `src/telephone/protocole.ts`) :
//! sans elle, rien ne se lit ni ne s'envoie. Le pare-feu n'est ouvert que pendant ce temps (`linux/lumen-telephone`).

use crate::web_cmd::{relatif, unique};
use base64::Engine;
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, CHACHA20_POLY1305};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

/// Ports essayés, les mêmes que dans `linux/lumen-telephone`.
const PORTS: std::ops::RangeInclusive<u16> = 47632..=47635;
const MORCEAU: usize = 1 << 20;
const MAX_CORPS: usize = MORCEAU + 64 * 1024;
const MAX: usize = 48;
const PARE_FEU: &str = "/usr/libexec/lumen-os/lumen-telephone";

struct Envoi { nom: String, taille: u64, pos: u64, date: Option<u64>, tmp: PathBuf, f: File, vu: Instant }
struct Offre { nom: String, taille: u64, chemin: PathBuf }
#[derive(Default)]
struct Etat {
    messages: Vec<Value>,
    offres: Vec<Offre>,
    envois: HashMap<u64, Envoi>,
    prochain: u64,
    /// Réponses déjà faites aux demandes qui changent quelque chose : une demande répétée n'agit pas deux fois.
    faites: HashMap<[u8; 12], Vec<u8>>,
}
type Dire = Box<dyn Fn(Value) + Send + Sync>;
type Page = Box<dyn Fn(&str) -> Option<(Vec<u8>, String)> + Send + Sync>;
struct Lien {
    cle: LessSafeKey,
    nom: String,
    /// Dossiers des images et vidéos, puis du reste.
    images: PathBuf,
    autres: PathBuf,
    home: PathBuf,
    etat: Mutex<Etat>,
    nouveau: Condvar,
    ferme: AtomicBool,
    dire: Dire,
    page: Page,
}

fn hasard<const N: usize>() -> Result<[u8; N], String> {
    let mut b = [0u8; N];
    ring::rand::SecureRandom::fill(&ring::rand::SystemRandom::new(), &mut b).map_err(|_| "hasard indisponible")?;
    Ok(b)
}

/// Longueur du JSON, JSON, données.
fn emballer(j: &Value, data: &[u8]) -> Vec<u8> {
    let t = j.to_string();
    let mut o = Vec::with_capacity(4 + t.len() + data.len() + 16);
    o.extend((t.len() as u32).to_be_bytes()); o.extend(t.as_bytes()); o.extend(data);
    o
}
fn deballer(b: &[u8]) -> Option<(Value, &[u8])> {
    let n = u32::from_be_bytes(b.get(..4)?.try_into().ok()?) as usize;
    Some((serde_json::from_slice(b.get(4..4usize.checked_add(n)?)?).ok()?, &b[4 + n..]))
}
fn aad(demande: Option<&[u8; 12]>) -> Aad<Vec<u8>> {
    Aad::from(match demande { None => b"q".to_vec(), Some(d) => [b"r".as_slice(), d].concat() })
}
fn sceller(cle: &LessSafeKey, sel: [u8; 12], demande: Option<&[u8; 12]>, mut b: Vec<u8>) -> Result<Vec<u8>, String> {
    cle.seal_in_place_append_tag(Nonce::assume_unique_for_key(sel), aad(demande), &mut b).map_err(|_| "chiffrement impossible")?;
    Ok([sel.as_slice(), &b].concat())
}
fn ouvrir(cle: &LessSafeKey, demande: Option<&[u8; 12]>, b: &mut [u8]) -> Option<([u8; 12], Vec<u8>)> {
    let sel: [u8; 12] = b.get(..12)?.try_into().ok()?;
    let clair = cle.open_in_place(Nonce::assume_unique_for_key(sel), aad(demande), &mut b[12..]).ok()?;
    Some((sel, clair.to_vec()))
}

fn est_image(nom: &str) -> bool {
    let e = nom.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
    ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "dng", "mp4", "mov", "m4v", "webm", "3gp", "mkv"].contains(&e.as_str())
}
fn texte(v: &Value, k: &str, max: usize) -> String { v[k].as_str().unwrap_or_default().chars().filter(|c| !c.is_control() || *c == '\n').take(max).collect() }

impl Lien {
    fn repondre(&self, j: &Value, data: &[u8]) -> Result<(Value, Vec<u8>), String> {
        let vide = |v: Value| Ok((v, Vec::new()));
        let id = j["id"].as_u64().unwrap_or(u64::MAX);
        match j["op"].as_str().unwrap_or_default() {
            "bonjour" => { (self.dire)(json!({"t": "arrive", "nom": texte(j, "nom", 60)})); vide(json!({"nom": self.nom})) }
            "texte" => {
                let t = texte(j, "texte", 100_000);
                if t.trim().is_empty() { return Err("texte vide".into()); }
                (self.dire)(json!({"t": "texte", "texte": t})); vide(json!({}))
            }
            "attendre" => {
                let depuis = j["depuis"].as_u64().unwrap_or(0) as usize;
                let e = self.etat.lock().unwrap();
                let (e, _) = self.nouveau.wait_timeout_while(e, Duration::from_secs(20), |e| e.messages.len() <= depuis && !self.ferme.load(Ordering::SeqCst)).unwrap();
                let l: Vec<Value> = e.messages.iter().enumerate().skip(depuis).map(|(n, m)| { let mut m = m.clone(); m["n"] = json!(n); m }).collect();
                vide(json!({ "messages": l }))
            }
            "debut" => {
                let (nom, taille) = (texte(j, "nom", 200), j["taille"].as_u64().ok_or("taille inconnue")?);
                let dir = if est_image(&nom) { &self.images } else { &self.autres };
                std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
                let mut e = self.etat.lock().unwrap();
                if e.envois.len() >= 32 { return Err("trop d’envois en même temps".into()); }
                // Caché jusqu'à la fin : un fichier à moitié arrivé n'apparaît nulle part.
                let tmp = dir.join(format!(".telephone-{:016x}.part", u64::from_be_bytes(hasard()?)));
                let f = std::fs::OpenOptions::new().write(true).create_new(true).open(&tmp).map_err(|e| e.to_string())?;
                let id = e.prochain; e.prochain += 1;
                e.envois.insert(id, Envoi { nom, taille, pos: 0, date: j["date"].as_u64(), tmp, f, vu: Instant::now() });
                vide(json!({ "id": id }))
            }
            "morceau" => {
                let pos = j["pos"].as_u64().ok_or("morceau sans place")?;
                let mut e = self.etat.lock().unwrap();
                let x = e.envois.get_mut(&id).ok_or("envoi inconnu")?;
                // Déjà écrit : la réponse s'était perdue en route.
                if pos + data.len() as u64 <= x.pos { return vide(json!({})); }
                if pos != x.pos || pos + data.len() as u64 > x.taille { return Err("morceau hors du fichier".into()); }
                x.f.write_all(data).map_err(|e| if e.raw_os_error() == Some(28) { "le disque de l’ordinateur est plein".into() } else { e.to_string() })?;
                x.pos += data.len() as u64;
                if x.vu.elapsed() > Duration::from_millis(200) || x.pos == x.taille {
                    x.vu = Instant::now();
                    (self.dire)(json!({"t": "avance", "sens": "recu", "id": id, "nom": x.nom, "fait": x.pos, "taille": x.taille}));
                }
                vide(json!({}))
            }
            "fin" => {
                let x = self.etat.lock().unwrap().envois.remove(&id).ok_or("envoi inconnu")?;
                if x.pos != x.taille { let _ = std::fs::remove_file(&x.tmp); return Err("fichier incomplet".into()); }
                if let Some(d) = x.date.filter(|d| *d > 0) { let _ = x.f.set_modified(std::time::UNIX_EPOCH + Duration::from_millis(d)); }
                let _ = x.f.sync_all(); drop(x.f);
                let p = poser(&x.tmp, &x.nom).inspect_err(|_| { let _ = std::fs::remove_file(&x.tmp); })?;
                (self.dire)(json!({"t": "recu", "id": id, "nom": p.file_name().unwrap_or_default().to_string_lossy(), "taille": x.taille, "chemin": relatif(&self.home, &p)}));
                vide(json!({}))
            }
            "abandon" => {
                if let Some(x) = self.etat.lock().unwrap().envois.remove(&id) { let _ = std::fs::remove_file(&x.tmp); (self.dire)(json!({"t": "rate", "id": id, "nom": x.nom})); }
                vide(json!({}))
            }
            "lire" => {
                let pos = j["pos"].as_u64().unwrap_or(0);
                let (nom, taille, chemin) = { let e = self.etat.lock().unwrap(); let o = e.offres.get(id as usize).ok_or("fichier inconnu")?; (o.nom.clone(), o.taille, o.chemin.clone()) };
                let mut f = File::open(&chemin).map_err(|_| "le fichier n’est plus sur l’ordinateur")?;
                f.seek(SeekFrom::Start(pos)).map_err(|e| e.to_string())?;
                let mut b = Vec::new();
                f.take((MORCEAU as u64).min(taille.saturating_sub(pos))).read_to_end(&mut b).map_err(|e| e.to_string())?;
                (self.dire)(json!({"t": "avance", "sens": "envoye", "id": id, "nom": nom, "fait": pos + b.len() as u64, "taille": taille}));
                Ok((json!({}), b))
            }
            _ => Err("demande inconnue".into()),
        }
    }

    /// Demande scellée → réponse scellée ; None si la clé n'est pas la bonne.
    fn traiter(&self, corps: &mut [u8]) -> Option<Vec<u8>> {
        let (sel, clair) = ouvrir(&self.cle, None, corps)?;
        let (j, data) = deballer(&clair)?;
        let repetable = matches!(j["op"].as_str(), Some("attendre" | "lire" | "morceau"));
        if !repetable { if let Some(r) = self.etat.lock().unwrap().faites.get(&sel) { return Some(r.clone()); } }
        let (rj, rd) = self.repondre(&j, data).unwrap_or_else(|e| (json!({ "erreur": e }), Vec::new()));
        let r = sceller(&self.cle, hasard().ok()?, Some(&sel), emballer(&rj, &rd)).ok()?;
        if !repetable { self.etat.lock().unwrap().faites.insert(sel, r.clone()); }
        Some(r)
    }

    fn message(&self, m: Value) { self.etat.lock().unwrap().messages.push(m); self.nouveau.notify_all(); }
    fn offrir(&self, p: PathBuf) -> Result<(), String> {
        let m = p.metadata().map_err(|_| "introuvable")?;
        if !m.is_file() { return Err("un dossier ne s’envoie pas tel quel : compressez-le d’abord".into()); }
        let nom = p.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let mut e = self.etat.lock().unwrap();
        let id = e.offres.len();
        e.offres.push(Offre { nom: nom.clone(), taille: m.len(), chemin: p });
        drop(e);
        (self.dire)(json!({"t": "avance", "sens": "envoye", "id": id, "nom": nom, "fait": 0, "taille": m.len()}));
        self.message(json!({"fichier": {"id": id, "nom": nom, "taille": m.len()}}));
        Ok(())
    }

    fn connexion(&self, s: TcpStream) -> std::io::Result<()> {
        s.set_read_timeout(Some(Duration::from_secs(40)))?;
        s.set_write_timeout(Some(Duration::from_secs(40)))?;
        s.set_nodelay(true)?;
        let mut l = BufReader::new(s.try_clone()?);
        let mut s = s;
        while !self.ferme.load(Ordering::SeqCst) {
            let mut tete = (&mut l).take(16 * 1024);
            let (mut premiere, mut n, mut complet) = (String::new(), 0usize, false);
            if tete.read_line(&mut premiere)? == 0 { return Ok(()); }
            loop {
                let mut e = String::new();
                if tete.read_line(&mut e)? == 0 { break; }
                let e = e.trim_end();
                if e.is_empty() { complet = true; break; }
                if let Some((k, v)) = e.split_once(':') { if k.eq_ignore_ascii_case("content-length") { n = v.trim().parse().unwrap_or(usize::MAX); } }
            }
            if !complet { return Ok(()); }
            let mut mots = premiere.split_whitespace();
            let (methode, chemin) = (mots.next().unwrap_or_default(), mots.next().unwrap_or_default().split('?').next().unwrap_or_default());
            let refus = |s: &mut TcpStream, code: &str| write!(s, "HTTP/1.1 {code}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            if n > MAX_CORPS { return refus(&mut s, "413 Payload Too Large"); }
            let mut corps = vec![0u8; n];
            l.read_exact(&mut corps)?;
            let (b, mime) = match (methode, chemin) {
                ("POST", "/m") => match self.traiter(&mut corps) {
                    Some(r) => (r, "application/octet-stream".to_string()),
                    None => return refus(&mut s, "403 Forbidden"),
                },
                ("GET", p) => match (self.page)(p) { Some(x) => x, None => return refus(&mut s, "404 Not Found") },
                _ => return refus(&mut s, "405 Method Not Allowed"),
            };
            write!(s, "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'\r\n\r\n", b.len())?;
            s.write_all(&b)?;
        }
        Ok(())
    }
}

/// Donne son vrai nom au fichier arrivé, sans jamais remplacer un fichier existant.
fn poser(tmp: &Path, nom: &str) -> Result<PathBuf, String> {
    let dir = tmp.parent().ok_or("dossier inconnu")?;
    for _ in 0..50 {
        let p = unique(dir, nom);
        // Un lien refuse un nom déjà pris, là où un renommage l'écraserait ; certains disques n'en ont pas.
        match std::fs::hard_link(tmp, &p) {
            Ok(()) => { let _ = std::fs::remove_file(tmp); return Ok(p); }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return std::fs::rename(tmp, &p).map(|()| p).map_err(|e| e.to_string()),
        }
    }
    Err("aucun nom libre".into())
}

/// Adresse de cet ordinateur sur son réseau : celle par laquelle il sort (rien n'est envoyé).
fn adresse() -> Option<Ipv4Addr> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?;
    match s.local_addr().ok()?.ip() { IpAddr::V4(a) if a.is_private() || a.is_link_local() || cfg!(debug_assertions) => Some(a), _ => None }
}

struct Serveur { lien: Arc<Lien>, adr: SocketAddr, garde: Option<std::process::Child> }
impl Drop for Serveur {
    fn drop(&mut self) {
        self.lien.ferme.store(true, Ordering::SeqCst);
        self.lien.nouveau.notify_all();
        let _ = TcpStream::connect_timeout(&self.adr, Duration::from_millis(300));
        for (_, x) in self.lien.etat.lock().unwrap().envois.drain() { let _ = std::fs::remove_file(&x.tmp); }
        // L'entrée fermée, lumen-telephone referme le pare-feu et s'arrête.
        if let Some(mut c) = self.garde.take() { drop(c.stdin.take()); std::thread::spawn(move || { let _ = c.wait(); }); }
    }
}
static SERVEUR: Mutex<Option<Serveur>> = Mutex::new(None);

fn servir(lien: Arc<Lien>, ip: Ipv4Addr, ports: impl Iterator<Item = u16>) -> Result<SocketAddr, String> {
    let l = ports.into_iter().find_map(|p| TcpListener::bind((ip, p)).ok()).ok_or("aucun port libre sur l’ordinateur")?;
    let adr = l.local_addr().map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        static EN_COURS: AtomicUsize = AtomicUsize::new(0);
        for s in l.incoming() {
            if lien.ferme.load(Ordering::SeqCst) { break; }
            let Ok(s) = s else { std::thread::sleep(Duration::from_millis(50)); continue };
            if EN_COURS.fetch_add(1, Ordering::SeqCst) >= MAX { EN_COURS.fetch_sub(1, Ordering::SeqCst); continue; }
            let lien = lien.clone();
            std::thread::spawn(move || { let _ = lien.connexion(s); EN_COURS.fetch_sub(1, Ordering::SeqCst); });
        }
    });
    Ok(adr)
}

/// Pare-feu ouvert tant que ce programme tourne. Ok(None) : rien à ouvrir. Err : il restera fermé.
fn pare_feu() -> Result<Option<std::process::Child>, ()> {
    let actif = std::fs::read_to_string("/etc/ufw/ufw.conf").is_ok_and(|s| crate::admin_cmd::parse_ufw_conf(&s));
    if !actif { return Ok(None); }
    if !Path::new(PARE_FEU).exists() { return Err(()); }
    let mut c = std::process::Command::new("pkexec").arg(PARE_FEU)
        .stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).spawn().map_err(|_| ())?;
    let mut t = String::new();
    // Il écrit « ouvert » une fois la règle en place ; en cas de refus, il s'arrête sans rien écrire.
    if let Some(o) = c.stdout.take() { let _ = BufReader::new(o).read_line(&mut t); }
    if t.trim() == "ouvert" { Ok(Some(c)) } else { let _ = c.kill(); let _ = c.wait(); Err(()) }
}

#[derive(Serialize)]
pub struct Depart { /** Adresse à mettre dans le QR code, clé comprise. */ url: String, ip: String, /** Faux : le pare-feu bloquera le téléphone. */ ouvert: bool }

#[tauri::command]
pub async fn phone_start(app: tauri::AppHandle) -> Result<Depart, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ip = adresse().ok_or("Cet ordinateur n’est relié à aucun réseau local. Connectez-le au même Wi-Fi que le téléphone.")?;
        let cle: [u8; 32] = hasard()?;
        let home = app.path().home_dir().map_err(|e| e.to_string())?;
        let images = app.path().picture_dir().unwrap_or_else(|_| home.join("Images")).join("Téléphone");
        let autres = app.path().download_dir().unwrap_or_else(|_| home.join("Téléchargements"));
        for d in [&images, &autres] { crate::sur::nettoyer(d); } // envois coupés par un arrêt de l'ordinateur
        let nom = std::fs::read_to_string("/proc/sys/kernel/hostname").unwrap_or_default().trim().to_string();
        let (a, b) = (app.clone(), app.clone());
        let lien = Arc::new(Lien {
            cle: LessSafeKey::new(UnboundKey::new(&CHACHA20_POLY1305, &cle).map_err(|_| "clé refusée")?),
            nom: if nom.is_empty() { "Ordinateur".into() } else { nom }, images, autres, home,
            etat: Mutex::default(), nouveau: Condvar::new(), ferme: AtomicBool::new(false),
            dire: Box::new(move |v| { let _ = a.emit_to("main", "phone", v); }),
            page: Box::new(move |p| {
                let p = if p == "/" { "/telephone.html" } else { p };
                if p != "/telephone.html" && (!p.starts_with("/assets/") || p.contains("..")) { return None; }
                b.asset_resolver().get(p.to_string()).map(|x| (x.bytes, x.mime_type))
            }),
        });
        let mut s = SERVEUR.lock().unwrap();
        *s = None;
        let adr = servir(lien.clone(), ip, PORTS)?;
        let mut srv = Serveur { lien, adr, garde: None };
        let ouvert = match pare_feu() { Ok(g) => { srv.garde = g; true } Err(()) => false };
        *s = Some(srv);
        Ok(Depart { url: format!("http://{adr}/#{}", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(cle)), ip: ip.to_string(), ouvert })
    }).await.map_err(|e| e.to_string())?
}

/// Adresse actuelle : si elle change (autre Wi-Fi), le QR code doit être refait.
#[tauri::command]
pub fn phone_ip() -> Option<String> { adresse().map(|a| a.to_string()) }

#[tauri::command]
pub async fn phone_stop() { let _ = tauri::async_runtime::spawn_blocking(|| { SERVEUR.lock().unwrap().take(); }).await; }

fn lien() -> Result<Arc<Lien>, String> { SERVEUR.lock().unwrap().as_ref().map(|s| s.lien.clone()).ok_or_else(|| "aucun téléphone relié".into()) }

#[tauri::command]
pub async fn phone_file(app: tauri::AppHandle, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || lien()?.offrir(crate::files_cmd::resolve(&app, &path)?)).await.map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn phone_text(texte: String) -> Result<(), String> { lien()?.message(json!({ "texte": texte })); Ok(()) }

#[cfg(test)]
mod tests {
    use super::*;

    fn cle(b: [u8; 32]) -> LessSafeKey { LessSafeKey::new(UnboundKey::new(&CHACHA20_POLY1305, &b).unwrap()) }

    #[test]
    fn meme_chiffrement_que_la_page() {
        // Vecteur commun avec src/telephone/protocole.test.ts.
        let k = cle(std::array::from_fn(|i| i as u8));
        let sel: [u8; 12] = std::array::from_fn(|i| 100 + i as u8);
        let q = sceller(&k, sel, None, emballer(&json!({"op": "texte"}), b"abc")).unwrap();
        let hex: String = q.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(hex, VECTEUR);
        assert!(ouvrir(&k, Some(&sel), &mut q.clone()).is_none(), "une demande n'est pas une réponse");
        assert_eq!(ouvrir(&k, None, &mut q.clone()).unwrap().1, emballer(&json!({"op": "texte"}), b"abc"));
    }
    const VECTEUR: &str = "6465666768696a6b6c6d6e6f3411bbc4e3871922d9e4370b97f1acf652bbf356fcbd83ec51790f97028e14cfbd34250439";

    struct Tel { adr: SocketAddr, k: LessSafeKey, s: Option<TcpStream> }
    impl Tel {
        fn brut(&mut self, corps: &[u8]) -> (String, Vec<u8>) {
            let s = self.s.get_or_insert_with(|| TcpStream::connect(self.adr).unwrap());
            write!(s, "POST /m HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\n\r\n", corps.len()).unwrap(); s.write_all(corps).unwrap();
            let mut l = BufReader::new(s.try_clone().unwrap());
            let (mut t, mut n) = (String::new(), 0);
            loop { let mut e = String::new(); l.read_line(&mut e).unwrap(); if let Some(v) = e.strip_prefix("Content-Length: ") { n = v.trim().parse().unwrap(); } if e.trim().is_empty() { break; } t += &e; }
            let mut b = vec![0; n]; l.read_exact(&mut b).unwrap();
            if t.contains("close") { self.s = None; }
            (t, b)
        }
        fn sceau(&self, j: Value, d: &[u8]) -> Vec<u8> { sceller(&self.k, hasard().unwrap(), None, emballer(&j, d)).unwrap() }
        fn dire(&mut self, j: Value, d: &[u8]) -> (Value, Vec<u8>) {
            let q = self.sceau(j, d); let (t, mut b) = self.brut(&q); assert!(t.starts_with("HTTP/1.1 200"), "{t}");
            let c = ouvrir(&self.k, Some(q[..12].try_into().unwrap()), &mut b).unwrap().1; let (j, d) = deballer(&c).unwrap(); (j, d.to_vec())
        }
    }

    #[test]
    fn echange_complet() {
        let d = tempfile::tempdir().unwrap();
        let recus: Arc<Mutex<Vec<Value>>> = Arc::default(); let r2 = recus.clone();
        let lien = Arc::new(Lien { cle: cle([7; 32]), nom: "salon".into(), images: d.path().join("Images/Téléphone"), autres: d.path().join("Téléchargements"), home: d.path().into(), etat: Mutex::default(), nouveau: Condvar::new(), ferme: AtomicBool::new(false),
            dire: Box::new(move |v| r2.lock().unwrap().push(v)), page: Box::new(|p| (p == "/").then(|| (b"page".to_vec(), "text/html".into()))) });
        let adr = servir(lien.clone(), Ipv4Addr::LOCALHOST, 0..=0).unwrap();
        let srv = Serveur { lien: lien.clone(), adr, garde: None };
        let mut t = Tel { adr, k: cle([7; 32]), s: None };
        assert_eq!(t.dire(json!({"op": "bonjour", "nom": "iPhone"}), b"").0["nom"], "salon");

        // Photo de 2,5 Mo par morceaux, nom piégé, puis la même encore : jamais remplacée.
        let photo: Vec<u8> = (0..2_621_440u32).map(|i| (i % 251) as u8).collect();
        for _ in 0..2 {
            let id = t.dire(json!({"op": "debut", "nom": "../../plage.JPG", "taille": photo.len(), "date": 1_700_000_000_000u64}), b"").0["id"].clone();
            for (i, m) in photo.chunks(MORCEAU).enumerate() {
                let q = json!({"op": "morceau", "id": id, "pos": i * MORCEAU});
                assert_eq!(t.dire(q.clone(), m).0, json!({}));
                assert_eq!(t.dire(q, m).0, json!({}), "un morceau répété ne s'écrit pas deux fois");
            }
            assert_eq!(std::fs::read_dir(d.path().join("Images/Téléphone")).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with('.')).count(), 1);
            assert_eq!(t.dire(json!({"op": "fin", "id": id}), b"").0, json!({}));
        }
        let mut noms: Vec<String> = std::fs::read_dir(d.path().join("Images/Téléphone")).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect(); noms.sort();
        assert_eq!(noms, ["_.._plage (2).JPG", "_.._plage.JPG"]);
        let p = d.path().join("Images/Téléphone/_.._plage.JPG");
        assert_eq!(std::fs::read(&p).unwrap(), photo);
        assert_eq!(p.metadata().unwrap().modified().unwrap(), std::time::UNIX_EPOCH + Duration::from_secs(1_700_000_000));

        // Un texte répété tel quel (réponse perdue, ou quelqu'un qui rejoue ce qu'il a entendu) n'arrive qu'une fois.
        let q = t.sceau(json!({"op": "texte", "texte": "salut"}), b"");
        assert_eq!(t.brut(&q).1, t.brut(&q).1);
        assert_eq!(recus.lock().unwrap().iter().filter(|v| v["t"] == "texte").count(), 1);

        // Incomplet : refusé et effacé.
        let id = t.dire(json!({"op": "debut", "nom": "a.pdf", "taille": 10}), b"").0["id"].clone();
        assert!(t.dire(json!({"op": "morceau", "id": id, "pos": 5}), b"xx").0["erreur"].is_string());
        assert_eq!(t.dire(json!({"op": "fin", "id": id}), b"").0["erreur"], "fichier incomplet");
        assert_eq!(std::fs::read_dir(d.path().join("Téléchargements")).unwrap().count(), 0);

        // De l'ordinateur au téléphone : l'attente se termine dès qu'il y a quelque chose.
        let (l2, f) = (lien.clone(), p.clone());
        std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(150)); l2.offrir(f).unwrap(); });
        let t0 = Instant::now();
        let m = t.dire(json!({"op": "attendre", "depuis": 0}), b"").0["messages"][0].clone();
        assert!(t0.elapsed() < Duration::from_secs(5) && m["fichier"]["taille"] == photo.len() && m["n"] == 0, "{m}");
        let mut lu = Vec::new();
        while lu.len() < photo.len() { lu.extend(t.dire(json!({"op": "lire", "id": 0, "pos": lu.len()}), b"").1); }
        assert!(lu == photo && lien.offrir(d.path().into()).is_err());

        // Mauvaise clé, corps trop gros, autre adresse.
        let mut x = Tel { adr, k: cle([8; 32]), s: None };
        let q = x.sceau(json!({"op": "bonjour"}), b"");
        assert!(x.brut(&q).0.contains("403") && x.brut(b"court").0.contains("403"));
        let page = |c: &str| { let mut s = TcpStream::connect(adr).unwrap(); write!(s, "GET {c} HTTP/1.1\r\n\r\n").unwrap(); let mut l = String::new(); BufReader::new(s).read_line(&mut l).unwrap(); l };
        assert!(page("/").contains("200") && page("/config.json").contains("404"));

        // Appli fermée : plus rien ne répond, et un envoi en cours ne laisse pas de reste.
        t.dire(json!({"op": "debut", "nom": "b.zip", "taille": 10}), b"");
        drop(srv); std::thread::sleep(Duration::from_millis(150));
        assert_eq!(std::fs::read_dir(d.path().join("Téléchargements")).unwrap().count(), 0);
        assert!(TcpStream::connect(adr).is_err());
    }
}
