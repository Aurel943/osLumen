//! Sauvegardes de l'appli de bureau : archive .zip écrite et relue au fil de l'eau (rien n'est gardé en mémoire),
//! dans le dossier « Sauvegardes » du dossier personnel ou d'un disque externe.

use crate::files_cmd;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

const DIR: &str = "Sauvegardes";
const SETTINGS: &str = "Réglages Lumen OS.json";
/// Dates des fichiers (secondes), que le format .zip arrondit et ne situe dans aucun fuseau.
const DATES: &str = ".lumen-dates.json";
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

struct Pack<W: Write + std::io::Seek> { zip: ZipWriter<W>, dates: BTreeMap<String, u64>, made: Made, skip: PathBuf }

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
                // Fichier devenu illisible en route (partage réseau…) : retiré de l'archive.
                Err(_) => { self.zip.abort_file().map_err(zerr)?; self.made.skipped += 1; return Ok(()); }
            }
        }
        self.dates.insert(name.to_string(), secs(&m));
        self.made.files += 1;
        Ok(())
    }
}

/// Écrit l'archive sous un nom provisoire, puis lui donne son nom : une sauvegarde visible est complète.
pub fn pack(items: &[(PathBuf, String)], settings: &str, dir: &Path, name: &str) -> Result<Made, String> {
    std::fs::create_dir_all(dir).map_err(|e| files_cmd::io_text(&e))?;
    let mut fin = format!("{name}.zip");
    for i in 2.. { if !dir.join(&fin).exists() { break; } fin = format!("{name} ({i}).zip"); }
    let tmp = dir.join(format!(".{fin}.partiel"));
    let run = || -> Result<Made, String> {
        let f = std::fs::File::create(&tmp).map_err(|e| files_cmd::io_text(&e))?;
        let mut p = Pack { zip: ZipWriter::new(f), dates: BTreeMap::new(), made: Made::default(), skip: dir.to_path_buf() };
        for (path, label) in items { p.add(path, label)?; }
        for (n, data) in [(SETTINGS, settings.to_string()), (DATES, serde_json::to_string(&p.dates).map_err(|e| e.to_string())?)] {
            p.zip.start_file(n, SimpleFileOptions::default()).map_err(zerr)?;
            p.zip.write_all(data.as_bytes()).map_err(|e| files_cmd::io_text(&e))?;
        }
        let f = p.zip.finish().map_err(zerr)?;
        f.sync_all().map_err(|e| files_cmd::io_text(&e))?;
        std::fs::rename(&tmp, dir.join(&fin)).map_err(|e| files_cmd::io_text(&e))?;
        p.made.size = f.metadata().map(|m| m.len()).unwrap_or(0);
        p.made.name = fin.clone();
        Ok(p.made)
    };
    let r = run();
    if r.is_err() { let _ = std::fs::remove_file(&tmp); }
    r
}

/// Garde les dernières sauvegardes automatiques ; celles faites à la main ne sont jamais retirées.
pub fn rotate(dir: &Path, keep: usize) {
    let mut v: Vec<String> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.starts_with("Sauvegarde auto ") && n.ends_with(".zip")).collect();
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
pub fn unpack(archive: &Path, items: &[(PathBuf, String)], home: &Path) -> Result<Restored, String> {
    let home = home.canonicalize().map_err(|e| e.to_string())?;
    let mut z = ZipArchive::new(std::fs::File::open(archive).map_err(|e| files_cmd::io_text(&e))?).map_err(zerr)?;
    let dates: BTreeMap<String, u64> = z.by_name(DATES).ok().and_then(|f| serde_json::from_reader(f).ok()).unwrap_or_default();
    let mut r = Restored::default();
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(zerr)?;
        let name = f.name().to_string();
        let Some(parts) = safe(&name) else { continue };
        let Some((base, _)) = items.iter().find(|(_, l)| l == parts[0]) else { continue };
        let mut to = base.clone();
        to.extend(&parts[1..]);
        let dir = if f.is_dir() { to.clone() } else { to.parent().map(Path::to_path_buf).unwrap_or_default() };
        // Un lien symbolique ne doit pas faire écrire hors du dossier personnel.
        if std::fs::create_dir_all(&dir).is_err() || !dir.canonicalize().is_ok_and(|d| d.starts_with(&home)) { r.failed += 1; continue; }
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

/// `disk` : « disque:NOM » d'un disque externe branché, sinon le dossier personnel.
#[tauri::command]
pub async fn backup_create(app: tauri::AppHandle, name: String, items: Vec<Item>, settings: String, disk: Option<String>, auto: bool) -> Result<Made, String> {
    if !name.starts_with("Sauvegarde ") || name.contains(['/', '\\', ':']) || name.len() > 120 { return Err("nom refusé".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let root = files_cmd::resolve_dir(&app, disk.as_deref().unwrap_or_default())?;
        let dir = root.join(DIR);
        let r = pack(&real(&app, &items, true)?, &settings, &dir, &name);
        if auto && r.is_ok() { rotate(&dir, KEEP); }
        r
    }).await.map_err(|e| e.to_string())?
}

/// Réglages contenus dans une sauvegarde.
#[tauri::command]
pub async fn backup_settings(app: tauri::AppHandle, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut z = ZipArchive::new(std::fs::File::open(files_cmd::resolve(&app, &path)?).map_err(|e| files_cmd::io_text(&e))?).map_err(zerr)?;
        let f = z.by_name(SETTINGS).map_err(|_| "cette sauvegarde ne contient pas de réglages".to_string())?;
        let mut s = String::new();
        f.take(20 << 20).read_to_string(&mut s).map_err(|e| e.to_string())?;
        Ok(s)
    }).await.map_err(|e| e.to_string())?
}

/// Remet les fichiers d'une sauvegarde dans les dossiers donnés.
#[tauri::command]
pub async fn backup_restore(app: tauri::AppHandle, path: String, items: Vec<Item>) -> Result<Restored, String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let home = app.path().home_dir().map_err(|e| e.to_string())?;
        unpack(&files_cmd::resolve(&app, &path)?, &real(&app, &items, false)?, &home)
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
        let m = pack(&items, "{\"set\":\"{}\"}", &dir, "Sauvegarde 1").unwrap();
        assert_eq!((m.files, m.skipped, m.name.as_str()), (3, 0, "Sauvegarde 1.zip"));
        assert_eq!(pack(&items, "{}", &dir, "Sauvegarde 1").unwrap().name, "Sauvegarde 1 (2).zip");

        fs::write(doc.join("Été/a.txt"), "nouveau").unwrap();
        fs::remove_file(doc.join("c.txt")).unwrap();
        fs::remove_dir(doc.join("Été/vide")).unwrap();
        let z = dir.join("Sauvegarde 1.zip");
        assert_eq!(unpack(&z, &items, &home).unwrap(), Restored { added: 1, same: 1, beside: 1, failed: 0 });
        assert_eq!(fs::read_to_string(doc.join("Été/a.txt")).unwrap(), "nouveau");
        assert_eq!(fs::read_to_string(doc.join("Été/a (sauvegarde).txt")).unwrap(), "ancien");
        assert_eq!(secs(&fs::metadata(doc.join("c.txt")).unwrap()), 1_000_000_001);
        assert!(doc.join("Été/vide").is_dir());
        // Une seconde fois : rien de nouveau.
        assert_eq!(unpack(&z, &items, &home).unwrap(), Restored { added: 0, same: 3, beside: 0, failed: 0 });
    }

    #[test]
    fn garde_les_dernieres_sauvegardes_automatiques() {
        let d = tempfile::tempdir().unwrap();
        for n in ["Sauvegarde auto 2026-01-01.zip", "Sauvegarde auto 2026-01-02.zip", "Sauvegarde auto 2026-01-03.zip", "Sauvegarde 2025-01-01.zip"] { fs::write(d.path().join(n), "").unwrap(); }
        rotate(d.path(), 2);
        let mut v: Vec<_> = fs::read_dir(d.path()).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect();
        v.sort();
        assert_eq!(v, ["Sauvegarde 2025-01-01.zip", "Sauvegarde auto 2026-01-02.zip", "Sauvegarde auto 2026-01-03.zip"]);
    }

    #[test]
    fn chemins_dangereux_ignores() {
        assert!(safe("../x").is_none() && safe("a/../../x").is_none() && safe("a\\b").is_none() && safe("Documents/.ssh/id").is_none());
        assert_eq!(safe("/etc/passwd"), Some(vec!["etc", "passwd"]));
    }
}
