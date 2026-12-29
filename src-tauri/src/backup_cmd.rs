//! Sauvegardes de l'appli de bureau : archive .zip écrite et relue au fil de l'eau (rien n'est gardé en mémoire),
//! dans le dossier « Sauvegardes » du dossier personnel ou d'un disque externe. Chiffrée si un mot de passe a été
//! choisi (chiffre.rs) : extension .lumensav.

use crate::chiffre::{self, Cle, Ecrivain, Lecteur, Refus};
use crate::files_cmd;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

const DIR: &str = "Sauvegardes";
const SETTINGS: &str = "Réglages Lumen OS.json";
/// Dates des fichiers (secondes), que le format .zip arrondit et ne situe dans aucun fuseau.
const DATES: &str = ".lumen-dates.json";
/// Fichiers devenus illisibles pendant la copie, dont l'archive ne contient qu'un morceau.
const COUPES: &str = ".lumen-coupes.json";
/// Message que l'interface reconnaît pour demander le mot de passe.
const MDP: &str = "mot de passe demandé";
/// Sauvegardes automatiques gardées à chaque endroit.
const KEEP: usize = 3;

/// Dossier à sauvegarder et son nom dans l'archive.
#[derive(Deserialize, Clone)]
pub struct Item { path: String, label: String }

#[derive(Serialize, Debug, Default)]
pub struct Made { name: String, files: u64, /** Fichiers illisibles, laissés de côté. */ skipped: u64, size: u64 }

#[derive(Serialize, Debug, Default, PartialEq)]
pub struct Restored { /** Fichiers remis. */ added: u64, /** Déjà identiques. */ same: u64, /** Différents : remis à côté du fichier actuel. */ beside: u64, failed: u64 }

fn stored(name: &str) -> bool {
    let e = name.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
    ["zip", "png", "jpg", "jpeg", "gif", "webp", "mp3", "mp4", "m4a", "ogg", "webm", "mkv", "avi", "mov", "pdf", "gz", "xz", "7z", "rar", "docx", "xlsx", "odt"].contains(&e.as_str())
}
fn secs(m: &std::fs::Metadata) -> u64 { m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0) }
fn zerr(e: zip::result::ZipError) -> String { match e { zip::result::ZipError::Io(e) => files_cmd::io_text(&e), e => format!("archive illisible ({e})") } }

struct Pack<W: Write + std::io::Seek> { zip: ZipWriter<W>, dates: BTreeMap<String, u64>, coupes: Vec<String>, made: Made, skip: PathBuf }

impl<W: Write + std::io::Seek> Pack<W> {
    fn add(&mut self, p: &Path, name: &str) -> Result<(), String> {
        let Ok(m) = p.symlink_metadata() else { return Ok(()) };
        if m.file_type().is_symlink() || p == self.skip { return Ok(()); }
        if m.is_dir() {
            self.zip.add_directory(name, SimpleFileOptions::default()).map_err(zerr)?;
            let Ok(rd) = std::fs::read_dir(p) else { self.made.skipped += 1; return Ok(()) };
            let mut l: Vec<_> = rd.flatten().collect();
            l.sort_by_key(|e| e.file_name());
            for e in l {
                let n = e.file_name().to_string_lossy().into_owned();
                if !n.starts_with('.') { self.add(&e.path(), &format!("{name}/{n}"))?; }
            }
            return Ok(());
        }
        if !m.is_file() { return Ok(()); }
        let Ok(mut f) = std::fs::File::open(p) else { self.made.skipped += 1; return Ok(()) };
        let o = SimpleFileOptions::default().large_file(m.len() > 3 << 30)
            .compression_method(if stored(name) { CompressionMethod::Stored } else { CompressionMethod::Deflated });
        self.zip.start_file(name, o).map_err(zerr)?;
        let mut buf = vec![0u8; 256 * 1024];
        loop {
            match f.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => self.zip.write_all(&buf[..n]).map_err(|e| files_cmd::io_text(&e))?,
                // Fichier devenu illisible en route (partage réseau…) : noté, et laissé de côté à la restauration.
                Err(_) => { self.coupes.push(name.to_string()); self.made.skipped += 1; return Ok(()); }
            }
        }
        self.dates.insert(name.to_string(), secs(&m));
        self.made.files += 1;
        Ok(())
    }
}

/// Remplit l'archive et rend ce qui l'écrivait.
fn remplir<W: Write + Seek>(zip: ZipWriter<W>, items: &[(PathBuf, String)], settings: &str, skip: &Path) -> Result<(W, Made), String> {
    let mut p = Pack { zip, dates: BTreeMap::new(), coupes: Vec::new(), made: Made::default(), skip: skip.to_path_buf() };
    for (path, label) in items { p.add(path, label)?; }
    let json = |r: serde_json::Result<String>| r.map_err(|e| e.to_string());
    for (n, data) in [(SETTINGS, settings.to_string()), (DATES, json(serde_json::to_string(&p.dates))?), (COUPES, json(serde_json::to_string(&p.coupes))?)] {
        p.zip.start_file(n, SimpleFileOptions::default()).map_err(zerr)?;
        p.zip.write_all(data.as_bytes()).map_err(|e| files_cmd::io_text(&e))?;
    }
    Ok((p.zip.finish().map_err(zerr)?, p.made))
}

/// Écrit l'archive sous un nom provisoire, puis lui donne son nom : une sauvegarde visible est complète.
pub fn pack(items: &[(PathBuf, String)], settings: &str, dir: &Path, name: &str, cle: Option<&Cle>) -> Result<Made, String> {
    let io = |e: std::io::Error| files_cmd::io_text(&e);
    std::fs::create_dir_all(dir).map_err(io)?;
    let disque = crate::sur::Disque::ouvrir(dir).map_err(io)?;
    crate::sur::nettoyer(dir);
    let ext = if cle.is_some() { chiffre::EXT } else { "zip" };
    let mut fin = format!("{name}.{ext}");
    for i in 2.. { if !dir.join(&fin).exists() { break; } fin = format!("{name} ({i}).{ext}"); }
    let tmp = dir.join(format!(".{fin}.partiel"));
    let run = || -> Result<Made, String> {
        let f = std::fs::File::create(&tmp).map_err(io)?;
        let (f, mut made) = match cle {
            None => remplir(ZipWriter::new(f), items, settings, dir)?,
            Some(c) => {
                let e = Ecrivain::nouveau(std::io::BufWriter::with_capacity(1 << 20, f), c)?;
                let (e, made) = remplir(ZipWriter::new_stream(e), items, settings, dir)?;
                (e.into_inner().finir().map_err(io)?.into_inner().map_err(|e| io(e.into_error()))?, made)
            }
        };
        f.sync_all().map_err(io)?;
        std::fs::rename(&tmp, dir.join(&fin)).map_err(io)?;
        // Son nom aussi doit être écrit, et celui du dossier s'il vient d'être créé : la clé est souvent débranchée aussitôt, et
        // les plus anciennes sauvegardes partent ensuite.
        disque.vider().map_err(io)?;
        made.size = f.metadata().map(|m| m.len()).unwrap_or(0);
        made.name = fin.clone();
        Ok(made)
    };
    let r = run();
    if r.is_err() { let _ = std::fs::remove_file(&tmp); }
    r
}

/// Archive en lecture, chiffrée ou non.
pub trait Source: Read + Seek {}
impl<T: Read + Seek> Source for T {}

/// Ouvre une sauvegarde ; demande le mot de passe (`MDP`) si la clé de cet ordinateur ne l'ouvre pas.
pub fn ouvrir(p: &Path, cle: Option<&Cle>, mdp: Option<&str>) -> Result<ZipArchive<Box<dyn Source>>, String> {
    let io = |e: std::io::Error| files_cmd::io_text(&e);
    let mut f = std::fs::File::open(p).map_err(io)?;
    let chiffree = chiffre::entete(&mut f).map_err(io)?.is_some();
    f.rewind().map_err(io)?;
    let s: Box<dyn Source> = if !chiffree { Box::new(f) } else {
        Box::new(Lecteur::ouvrir(f, cle, mdp).map_err(|e| match e {
            Refus::MotDePasse if mdp.is_some() => "ce n’est pas le mot de passe de cette sauvegarde".to_string(),
            Refus::MotDePasse => MDP.to_string(),
            Refus::Autre(t) => t,
        })?)
    };
    ZipArchive::new(s).map_err(zerr)
}

/// Garde les dernières sauvegardes automatiques ; celles faites à la main ne sont jamais retirées.
pub fn rotate(dir: &Path, keep: usize) {
    let mut v: Vec<String> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.starts_with("Sauvegarde auto ") && (n.ends_with(".zip") || n.ends_with(".lumensav"))).collect();
    v.sort();
    for n in v.iter().rev().skip(keep) { let _ = std::fs::remove_file(dir.join(n)); }
}

/// Nom de fichier sûr pour chaque élément du chemin ; ni « .. », ni chemin absolu, ni fichier caché.
fn safe(name: &str) -> Option<Vec<&str>> {
    let v: Vec<&str> = name.split('/').filter(|s| !s.is_empty()).collect();
    (!v.is_empty() && !name.contains(['\\', '\0']) && v.iter().all(|s| !s.starts_with('.'))).then_some(v)
}

fn crc_of(p: &Path) -> std::io::Result<u32> {
    let (mut f, mut h, mut buf) = (std::fs::File::open(p)?, crc32fast::Hasher::new(), vec![0u8; 256 * 1024]);
    loop { let n = f.read(&mut buf)?; if n == 0 { return Ok(h.finalize()); } h.update(&buf[..n]); }
}

/// Remet les fichiers à leur place sans jamais rien remplacer : un fichier différent est remis à côté, « (sauvegarde) ».
pub fn unpack(mut z: ZipArchive<Box<dyn Source>>, items: &[(PathBuf, String)], home: &Path) -> Result<Restored, String> {
    let home = home.canonicalize().map_err(|e| e.to_string())?;
    let coupes: Vec<String> = z.by_name(COUPES).ok().and_then(|f| serde_json::from_reader(f).ok()).unwrap_or_default();
    let dates: BTreeMap<String, u64> = z.by_name(DATES).ok().and_then(|f| serde_json::from_reader(f).ok()).unwrap_or_default();
    let mut r = Restored::default();
    let mut nettoyes = std::collections::HashSet::new();
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(zerr)?;
        let name = f.name().to_string();
        let Some(parts) = safe(&name) else { continue };
        if coupes.contains(&name) { continue; }
        let Some((base, _)) = items.iter().find(|(_, l)| l == parts[0]) else { if parts.len() > 1 && !f.is_dir() { r.failed += 1; } continue };
        let mut to = base.clone();
        to.extend(&parts[1..]);
        let dir = if f.is_dir() { to.clone() } else { to.parent().map(Path::to_path_buf).unwrap_or_default() };
        // Un lien symbolique ne doit pas faire écrire hors du dossier personnel.
        if std::fs::create_dir_all(&dir).is_err() || !dir.canonicalize().is_ok_and(|d| d.starts_with(&home)) { r.failed += 1; continue; }
        // Morceau laissé par une restauration coupée.
        if nettoyes.insert(dir.clone()) { crate::sur::nettoyer(&dir); }
        if f.is_dir() { continue; }
        let mut beside = false;
        if let Ok(m) = to.symlink_metadata() {
            if m.is_file() && m.len() == f.size() && crc_of(&to).is_ok_and(|c| c == f.crc32()) { r.same += 1; continue; }
            let last = parts[parts.len() - 1];
            let (stem, ext) = last.rsplit_once('.').map(|(s, e)| (s, format!(".{e}"))).unwrap_or((last, String::new()));
            let mut done = false;
            for k in 1.. {
                to = dir.join(if k == 1 { format!("{stem} (sauvegarde){ext}") } else { format!("{stem} (sauvegarde {k}){ext}") });
                match to.symlink_metadata() {
                    Err(_) => break,
                    // Déjà remis à côté lors d'une restauration précédente.
                    Ok(m) if m.is_file() && m.len() == f.size() && crc_of(&to).is_ok_and(|c| c == f.crc32()) => { done = true; break; }
                    Ok(_) => {}
                }
            }
            if done { r.same += 1; continue; }
            beside = true;
        }
        let tmp = dir.join(format!(".lumen-{}-restauration", std::process::id()));
        let w = || -> std::io::Result<()> {
            let mut o = std::fs::File::create(&tmp)?;
            std::io::copy(&mut f, &mut o)?;
            if let Some(d) = dates.get(&name) { let _ = o.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(*d)); }
            o.sync_data()?;
            drop(o);
            std::fs::rename(&tmp, &to)
        };
        match { w } () {
            Ok(()) if beside => r.beside += 1,
            Ok(()) => r.added += 1,
            Err(e) => {
                let _ = std::fs::remove_file(&tmp);
                #[cfg(unix)]
                if e.raw_os_error() == Some(libc::ENOSPC) { return Err("plus assez de place : la restauration s’est arrêtée, rien n’a été remplacé".into()); }
                let _ = e;
                r.failed += 1;
            }
        }
    }
    Ok(r)
}

fn real(app: &tauri::AppHandle, items: &[Item], must: bool) -> Result<Vec<(PathBuf, String)>, String> {
    use tauri::Manager;
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    items.iter().filter_map(|i| {
        let v = match safe(&i.path) { Some(v) if !i.label.is_empty() && !i.label.contains('/') && !i.label.starts_with('.') => v, _ => return Some(Err("dossier refusé".to_string())) };
        let mut p = home.clone();
        p.extend(&v);
        (!must || p.exists()).then(|| Ok((p, i.label.clone())))
    }).collect()
}

fn ou_cle(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("sauvegarde.cle"))
}
/// Clé des sauvegardes chiffrées. Un fichier de clé abîmé arrête tout : ne jamais écrire en clair à la place.
fn gardee(app: &tauri::AppHandle) -> Result<Option<Cle>, String> {
    let p = ou_cle(app)?;
    if !p.exists() { return Ok(None); }
    chiffre::lire(&p).map(Some).ok_or("la clé des sauvegardes est abîmée : choisissez de nouveau un mot de passe dans Paramètres › Sauvegarde".into())
}

/// Les prochaines sauvegardes seront-elles chiffrées ?
#[tauri::command]
pub fn backup_chiffree(app: tauri::AppHandle) -> bool { ou_cle(&app).is_ok_and(|p| p.exists()) }

/// Choisit le mot de passe des prochaines sauvegardes ; None : les prochaines ne seront plus chiffrées.
#[tauri::command]
pub async fn backup_mot_de_passe(app: tauri::AppHandle, mdp: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = ou_cle(&app)?;
        match mdp {
            None => match std::fs::remove_file(&p) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(files_cmd::io_text(&e)), _ => Ok(()) },
            Some(m) if m.chars().count() < 8 => Err("8 caractères au moins".into()),
            Some(m) => chiffre::garder(&p, &chiffre::nouvelle(&m)?),
        }
    }).await.map_err(|e| e.to_string())?
}

/// `disk` : « disque:NOM » d'un disque externe branché, sinon le dossier personnel.
#[tauri::command]
pub async fn backup_create(app: tauri::AppHandle, name: String, items: Vec<Item>, settings: String, disk: Option<String>, auto: bool) -> Result<Made, String> {
    if !name.starts_with("Sauvegarde ") || name.contains(['/', '\\', ':']) || name.len() > 120 { return Err("nom refusé".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let root = files_cmd::resolve_dir(&app, disk.as_deref().unwrap_or_default())?;
        let dir = root.join(DIR);
        let r = pack(&real(&app, &items, true)?, &settings, &dir, &name, gardee(&app)?.as_ref());
        if auto && r.is_ok() { rotate(&dir, KEEP); }
        r
    }).await.map_err(|e| e.to_string())?
}

/// Réglages contenus dans une sauvegarde.
#[tauri::command]
pub async fn backup_settings(app: tauri::AppHandle, path: String, mdp: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut z = ouvrir(&files_cmd::resolve(&app, &path)?, gardee(&app).ok().flatten().as_ref(), mdp.as_deref())?;
        let f = z.by_name(SETTINGS).map_err(|_| "cette sauvegarde ne contient pas de réglages".to_string())?;
        let mut s = String::new();
        f.take(20 << 20).read_to_string(&mut s).map_err(|e| e.to_string())?;
        Ok(s)
    }).await.map_err(|e| e.to_string())?
}

/// Remet les fichiers d'une sauvegarde dans les dossiers donnés.
#[tauri::command]
pub async fn backup_restore(app: tauri::AppHandle, path: String, items: Vec<Item>, mdp: Option<String>) -> Result<Restored, String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let home = app.path().home_dir().map_err(|e| e.to_string())?;
        unpack(ouvrir(&files_cmd::resolve(&app, &path)?, gardee(&app).ok().flatten().as_ref(), mdp.as_deref())?, &real(&app, &items, false)?, &home)
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn sauvegarde_puis_restauration_sans_rien_remplacer() {
        let d = tempfile::tempdir().unwrap();
        let (home, doc) = (d.path().to_path_buf(), d.path().join("Documents"));
        fs::create_dir_all(doc.join("Été/vide")).unwrap();
        fs::write(doc.join("Été/a.txt"), "ancien").unwrap();
        fs::write(doc.join("b.txt"), "b").unwrap();
        fs::write(doc.join("c.txt"), "c").unwrap();
        fs::write(doc.join(".cache"), "x").unwrap();
        fs::File::options().write(true).open(doc.join("c.txt")).unwrap().set_modified(UNIX_EPOCH + Duration::from_secs(1_000_000_001)).unwrap();
        let items = [(doc.clone(), "Documents".to_string())];
        let dir = home.join(DIR);
        let m = pack(&items, "{\"set\":\"{}\"}", &dir, "Sauvegarde 1", None).unwrap();
        assert_eq!((m.files, m.skipped, m.name.as_str()), (3, 0, "Sauvegarde 1.zip"));
        assert_eq!(pack(&items, "{}", &dir, "Sauvegarde 1", None).unwrap().name, "Sauvegarde 1 (2).zip");

        fs::write(doc.join("Été/a.txt"), "nouveau").unwrap();
        fs::remove_file(doc.join("c.txt")).unwrap();
        fs::remove_dir(doc.join("Été/vide")).unwrap();
        let z = dir.join("Sauvegarde 1.zip");
        assert_eq!(unpack(ouvrir(&z, None, None).unwrap(), &items, &home).unwrap(), Restored { added: 1, same: 1, beside: 1, failed: 0 });
        assert_eq!(fs::read_to_string(doc.join("Été/a.txt")).unwrap(), "nouveau");
        assert_eq!(fs::read_to_string(doc.join("Été/a (sauvegarde).txt")).unwrap(), "ancien");
        assert_eq!(secs(&fs::metadata(doc.join("c.txt")).unwrap()), 1_000_000_001);
        assert!(doc.join("Été/vide").is_dir());
        // Une seconde fois : rien de nouveau.
        assert_eq!(unpack(ouvrir(&z, None, None).unwrap(), &items, &home).unwrap(), Restored { added: 0, same: 3, beside: 0, failed: 0 });
    }

    #[test]
    fn sauvegarde_chiffree() {
        let d = tempfile::tempdir().unwrap();
        let (home, doc) = (d.path().to_path_buf(), d.path().join("Documents"));
        fs::create_dir_all(&doc).unwrap();
        let gros: Vec<u8> = (0..900_000u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8).collect();
        fs::write(doc.join("photo.jpg"), &gros).unwrap();
        fs::write(doc.join("secret.txt"), "phrase secrète").unwrap();
        let items = [(doc.clone(), "Documents".to_string())];
        let c = chiffre::nouvelle("cheval agrafe").unwrap();
        let m = pack(&items, "{\"a\":1}", &home.join(DIR), "Sauvegarde 1", Some(&c)).unwrap();
        assert_eq!((m.name.as_str(), m.files), ("Sauvegarde 1.lumensav", 2));
        let p = home.join(DIR).join(&m.name);
        let brut = fs::read(&p).unwrap();
        for s in ["secret", "photo", "Documents"] { assert!(!brut.windows(s.len()).any(|w| w == s.as_bytes()), "{s} est lisible"); }
        fs::remove_file(doc.join("photo.jpg")).unwrap();
        assert_eq!(ouvrir(&p, None, None).err().unwrap(), MDP);
        assert!(ouvrir(&p, None, Some("cheval agraffe")).is_err());
        assert_eq!(unpack(ouvrir(&p, None, Some("cheval agrafe")).unwrap(), &items, &home).unwrap(), Restored { added: 1, same: 1, beside: 0, failed: 0 });
        assert_eq!(fs::read(doc.join("photo.jpg")).unwrap(), gros);
        // Sur le même ordinateur, la clé gardée suffit.
        let k = home.join("app/sauvegarde.cle");
        chiffre::garder(&k, &c).unwrap();
        assert!(ouvrir(&p, chiffre::lire(&k).as_ref(), None).is_ok());
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(&k).unwrap().permissions()) & 0o777, 0o600);
    }

    #[test]
    fn garde_les_dernieres_sauvegardes_automatiques() {
        let d = tempfile::tempdir().unwrap();
        for n in ["Sauvegarde auto 2026-01-01.zip", "Sauvegarde auto 2026-01-02.zip", "Sauvegarde auto 2026-01-03.lumensav", "Sauvegarde 2025-01-01.zip"] { fs::write(d.path().join(n), "").unwrap(); }
        rotate(d.path(), 2);
        let mut v: Vec<_> = fs::read_dir(d.path()).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect();
        v.sort();
        assert_eq!(v, ["Sauvegarde 2025-01-01.zip", "Sauvegarde auto 2026-01-02.zip", "Sauvegarde auto 2026-01-03.lumensav"]);
    }

    #[test]
    fn chemins_dangereux_ignores() {
        assert!(safe("../x").is_none() && safe("a/../../x").is_none() && safe("a\\b").is_none() && safe("Documents/.ssh/id").is_none());
        assert_eq!(safe("/etc/passwd"), Some(vec!["etc", "passwd"]));
    }
}
