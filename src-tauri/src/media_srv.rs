//! Lecteur : sons et vidéos lus morceau par morceau, quelle que soit leur taille.
//!
//! Le lecteur de WebKit sous Linux ne sait lire ni les adresses « asset: » ni un fichier local : un tout petit
//! serveur, sur cet ordinateur seulement (127.0.0.1, port choisi par le système), lui sert le fichier ouvert.
//! Chaque adresse contient un jeton secret tiré au hasard, valable tant que le Lecteur garde le fichier ouvert :
//! ni une page web, ni une autre appli ne peuvent la deviner.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

type Ouverts = Arc<Mutex<HashMap<String, PathBuf>>>;
struct Serveur { port: u16, ouverts: Ouverts }
static SERVEUR: OnceLock<Serveur> = OnceLock::new();
/// Connexions traitées en même temps, au plus.
const MAX: usize = 32;

/// Jeton de 256 bits.
pub fn jeton() -> Result<String, String> {
    let mut b = [0u8; 32];
    ring::rand::SecureRandom::fill(&ring::rand::SystemRandom::new(), &mut b).map_err(|_| "hasard indisponible")?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

fn type_mime(nom: &str) -> &'static str {
    match nom.rsplit('.').next().unwrap_or_default().to_ascii_lowercase().as_str() {
        "mp4" | "m4v" => "video/mp4", "webm" => "video/webm", "mkv" => "video/x-matroska", "mov" => "video/quicktime",
        "avi" => "video/x-msvideo", "ogv" => "video/ogg", "mp3" => "audio/mpeg", "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg", "m4a" | "aac" => "audio/mp4", "flac" => "audio/flac",
        _ => "application/octet-stream",
    }
}

/// « bytes=a-b », « bytes=a- » ou « bytes=-n » → premier et dernier octet. Err : morceau hors du fichier.
/// Ok(None) : pas de demande de morceau, ou forme inconnue (tout le fichier est servi).
pub fn morceau(demande: Option<&str>, taille: u64) -> Result<Option<(u64, u64)>, ()> {
    let Some((a, b)) = demande.and_then(|d| d.trim().strip_prefix("bytes=")).filter(|d| !d.contains(',')).and_then(|d| d.split_once('-')) else { return Ok(None) };
    let (a, b) = (a.trim(), b.trim());
    if a.is_empty() {
        let Ok(n) = b.parse::<u64>() else { return Ok(None) };
        return if n == 0 || taille == 0 { Err(()) } else { Ok(Some((taille.saturating_sub(n), taille - 1))) };
    }
    let Ok(debut) = a.parse::<u64>() else { return Ok(None) };
    let fin = if b.is_empty() { u64::MAX } else { match b.parse::<u64>() { Ok(f) => f, Err(_) => return Ok(None) } };
    if fin < debut { return Ok(None); }
    if debut >= taille { return Err(()); }
    Ok(Some((debut, fin.min(taille - 1))))
}

fn simple(s: &mut TcpStream, code: &str, plus: &str) -> std::io::Result<()> {
    write!(s, "HTTP/1.1 {code}\r\nContent-Length: 0\r\n{plus}Connection: close\r\n\r\n")
}

fn repondre(mut s: TcpStream, ouverts: &Ouverts) -> std::io::Result<()> {
    s.set_read_timeout(Some(Duration::from_secs(10)))?;
    // En pause, le lecteur cesse de lire : on garde la connexion un moment, il en rouvrira une autre ensuite.
    s.set_write_timeout(Some(Duration::from_secs(600)))?;
    let mut l = BufReader::new(s.try_clone()?.take(16 * 1024));
    let (mut premiere, mut demande) = (String::new(), None);
    l.read_line(&mut premiere)?;
    loop {
        let mut e = String::new();
        if l.read_line(&mut e)? == 0 { return Ok(()); }
        let e = e.trim_end();
        if e.is_empty() { break; }
        if let Some((k, v)) = e.split_once(':') { if k.eq_ignore_ascii_case("range") { demande = Some(v.trim().to_string()); } }
    }
    let mut mots = premiere.split_whitespace();
    let (methode, chemin) = (mots.next().unwrap_or_default(), mots.next().unwrap_or_default());
    if methode != "GET" && methode != "HEAD" { return simple(&mut s, "405 Method Not Allowed", ""); }
    let jeton = chemin.trim_start_matches('/').split('/').next().unwrap_or_default();
    let Some(p) = ouverts.lock().unwrap().get(jeton).cloned() else { return simple(&mut s, "404 Not Found", "") };
    let Ok(mut f) = File::open(&p) else { return simple(&mut s, "404 Not Found", "") };
    let taille = f.metadata()?.len();
    let mime = type_mime(&p.to_string_lossy());
    let (debut, n) = match morceau(demande.as_deref(), taille) {
        Err(()) => return simple(&mut s, "416 Range Not Satisfiable", &format!("Content-Range: bytes */{taille}\r\n")),
        Ok(None) => { write!(s, "HTTP/1.1 200 OK\r\n")?; (0, taille) }
        Ok(Some((a, b))) => { write!(s, "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {a}-{b}/{taille}\r\n")?; (a, b - a + 1) }
    };
    write!(s, "Content-Type: {mime}\r\nContent-Length: {n}\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n")?;
    if methode == "HEAD" { return Ok(()); }
    f.seek(SeekFrom::Start(debut))?;
    std::io::copy(&mut f.take(n), &mut s).map(|_| ())
}

fn serveur() -> Result<&'static Serveur, String> {
    if let Some(s) = SERVEUR.get() { return Ok(s); }
    let l = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
    let port = l.local_addr().map_err(|e| e.to_string())?.port();
    let ouverts: Ouverts = Arc::default();
    if SERVEUR.set(Serveur { port, ouverts: ouverts.clone() }).is_ok() {
        std::thread::spawn(move || {
            static EN_COURS: AtomicUsize = AtomicUsize::new(0);
            for s in l.incoming().flatten() {
                if EN_COURS.fetch_add(1, Ordering::SeqCst) >= MAX { EN_COURS.fetch_sub(1, Ordering::SeqCst); continue; }
                let o = ouverts.clone();
                std::thread::spawn(move || { let _ = repondre(s, &o); EN_COURS.fetch_sub(1, Ordering::SeqCst); });
            }
        });
    }
    SERVEUR.get().ok_or_else(|| "serveur indisponible".into())
}

fn ouvrir(p: PathBuf) -> Result<String, String> {
    if !p.is_file() { return Err("introuvable".into()); }
    let (s, j) = (serveur()?, jeton()?);
    s.ouverts.lock().unwrap().insert(j.clone(), p);
    Ok(format!("http://127.0.0.1:{}/{j}", s.port))
}
fn fermer(url: &str) {
    if let (Some(s), Some(j)) = (SERVEUR.get(), url.rsplit('/').next()) { s.ouverts.lock().unwrap().remove(j); }
}

/// Adresse locale d'un son ou d'une vidéo du dossier personnel, d'un disque externe ou du système.
#[tauri::command]
pub async fn media_open(app: tauri::AppHandle, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ouvrir(crate::systeme::resolve_lecture(&app, &path)?)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn media_close(url: String) { fermer(&url); }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn morceaux() {
        assert_eq!(morceau(None, 10), Ok(None));
        assert_eq!(morceau(Some("bytes=0-"), 10), Ok(Some((0, 9))));
        assert_eq!(morceau(Some("bytes=2-4"), 10), Ok(Some((2, 4))));
        assert_eq!(morceau(Some("bytes=2-400"), 10), Ok(Some((2, 9))));
        assert_eq!(morceau(Some("bytes=-3"), 10), Ok(Some((7, 9))));
        assert_eq!(morceau(Some("bytes=-30"), 10), Ok(Some((0, 9))));
        assert_eq!(morceau(Some("bytes=10-"), 10), Err(()));
        assert_eq!(morceau(Some("bytes=-1"), 0), Err(()));
        for x in ["bytes=a-b", "bytes=4-2", "bytes=1-2,4-5", "lignes=1-2", "bytes=5"] { assert_eq!(morceau(Some(x), 10), Ok(None), "{x}"); }
    }

    fn demander(url: &str, entete: &str) -> (String, Vec<u8>) {
        let (hote, chemin) = url.strip_prefix("http://").unwrap().split_once('/').unwrap();
        let mut s = TcpStream::connect(hote).unwrap();
        write!(s, "GET /{chemin} HTTP/1.1\r\nHost: {hote}\r\n{entete}\r\n").unwrap();
        let mut b = Vec::new();
        s.read_to_end(&mut b).unwrap();
        let i = b.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
        (String::from_utf8_lossy(&b[..i]).into_owned(), b[i + 4..].to_vec())
    }

    #[test]
    fn sert_un_gros_fichier_par_morceaux() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("Film d'été.mp4");
        // Fichier creux de 3 Go : bien plus que ce que l'on accepterait de charger en mémoire.
        let mut f = File::create(&p).unwrap();
        f.write_all(b"debut").unwrap();
        f.seek(SeekFrom::Start(3 << 30)).unwrap();
        f.write_all(b"fin").unwrap();
        let u = ouvrir(p).unwrap();
        let (t, c) = demander(&u, "range: bytes=0-4\r\n");
        assert!(t.starts_with("HTTP/1.1 206") && t.contains("Content-Type: video/mp4") && t.contains("bytes 0-4/3221225475"), "{t}");
        assert_eq!(c, b"debut");
        assert_eq!(demander(&u, "Range: bytes=3221225472-\r\n").1, b"fin");
        assert!(demander(&u, "Range: bytes=9999999999-\r\n").0.starts_with("HTTP/1.1 416"));
        assert!(demander(&format!("{}zz", &u[..u.len() - 2]), "").0.starts_with("HTTP/1.1 404"));
        fermer(&u);
        assert!(demander(&u, "").0.starts_with("HTTP/1.1 404"));
    }
}
