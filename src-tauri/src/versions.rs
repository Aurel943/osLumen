//! Versions précédentes des documents : chaque état enregistré d'un fichier de Documents ou du Bureau est gardé, sans
//! rien demander ni brancher.
//!
//! - Les copies sont dans `app_local_data_dir/versions`, lisibles par le compte seul, sans droits d'administrateur. Sur un
//!   disque Btrfs (celui d'une installation de Lumen OS), une copie partage sa place avec le fichier : elle ne prend que ce
//!   qui change ensuite. Ailleurs, elle prend sa vraie taille : les gros fichiers et les Images sont alors laissés de côté.
//! - Le noyau prévient des changements (inotify) ; un passage au début de la session rattrape ce qui a changé sans Lumen,
//!   et reconnaît un fichier renommé à son numéro (inode).
//! - Avec l'âge, les états s'espacent : toutes les 10 minutes pendant un jour, un par jour pendant un mois, un par semaine
//!   pendant un an. Un fichier supprimé est oublié au bout de 30 jours.

use crate::sur::Lu;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

const MIN: i64 = 60_000;
const JOUR: i64 = 24 * 60 * MIN;
const FICHIERS: usize = 30_000;
const IGNORES: [&str; 4] = ["node_modules", "target", "Sauvegardes", "__pycache__"];
/// Taille d'un fichier suivi : avec des copies qui partagent leur place, puis sans.
const MAX: (u64, u64) = (1 << 30, 25 << 20);

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Version { /** Date de cet état (ms) : son identifiant. */ pub id: i64, pub taille: u64 }
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
struct Fiche {
    /// Dossier des copies.
    cle: String,
    ino: u64,
    /// Date (ns) et taille du dernier état gardé : inchangées, rien à faire.
    ns: i128,
    versions: Vec<Version>,
    /// Depuis quand le fichier n'est plus là (0 : il y est).
    #[serde(default)]
    disparu: i64,
}
#[derive(Serialize, Deserialize, Default)]
struct Index { fichiers: BTreeMap<String, Fiche> }

pub struct Reserve { home: PathBuf, base: PathBuf, index: Mutex<Index>, reflink: bool, quota: Mutex<u64> }

fn maintenant() -> i64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }
fn ns(m: &fs::Metadata) -> i128 { m.mtime() as i128 * 1_000_000_000 + m.mtime_nsec() as i128 }

/// Copie qui partage sa place avec l'original (Btrfs, XFS).
pub(crate) fn partager(de: &File, vers: &File) -> bool {
    use std::os::fd::AsRawFd;
    const FICLONE: libc::c_ulong = 0x4004_9409;
    // SAFETY : deux descripteurs ouverts ; le noyau vérifie le reste.
    unsafe { libc::ioctl(vers.as_raw_fd(), FICLONE as _, de.as_raw_fd()) == 0 }
}
fn copier(de: &Path, vers: &Path, mode: u32) -> std::io::Result<u64> {
    let mut a = fs::OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW).open(de)?;
    let mut b = fs::OpenOptions::new().write(true).create_new(true).mode(mode).open(vers)?;
    let r = if partager(&a, &b) { b.metadata().map(|m| m.len()) } else { std::io::copy(&mut a, &mut b).and_then(|n| b.sync_all().map(|()| n)) };
    if r.is_err() { let _ = fs::remove_file(vers); }
    r
}

/// États à garder, du plus ancien au plus récent. L'âge d'un état compte à partir du moment où il a été remplacé ; de
/// chaque période, on garde le premier : celui d'avant la séance de travail. Le dernier est toujours gardé.
pub fn a_garder(l: &[Version], t: i64) -> Vec<bool> {
    let mut vue = None;
    (0..l.len()).map(|i| {
        let Some(suivant) = l.get(i + 1) else { return true };
        let age = t - suivant.id;
        let pas = if age < JOUR { 10 * MIN } else if age < 30 * JOUR { JOUR } else if age < 365 * JOUR { 7 * JOUR } else { return false };
        let p = (pas, suivant.id.div_euclid(pas));
        if vue == Some(p) { false } else { vue = Some(p); true }
    }).collect()
}

/// Fichier suivi ? (chemin relatif au dossier personnel)
fn suivi(rel: &Path) -> bool {
    rel.components().all(|c| { let s = c.as_os_str().to_string_lossy(); !s.starts_with('.') && !s.starts_with("~$") && !s.ends_with('~') && !IGNORES.contains(&s.as_ref()) })
        && !rel.extension().is_some_and(|e| ["part", "crdownload", "tmp", "swp", "lock", "wkdownload"].contains(&e.to_string_lossy().to_ascii_lowercase().as_str()))
}

/// Le numéro d'un fichier effacé sert de nouveau pour un autre (ext4) : celui-ci serait né après le dernier état connu.
fn meme_fichier(f: &Fiche, m: &fs::Metadata) -> bool {
    let ne = m.created().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64);
    f.ns == ns(m) || ne.is_none_or(|t| f.versions.last().is_none_or(|v| t <= v.id))
}

impl Reserve {
    pub fn ouvrir(home: PathBuf, base: PathBuf, quota: u64) -> Result<Reserve, String> {
        fs::DirBuilder::new().recursive(true).mode(0o700).create(&base).map_err(|e| e.to_string())?;
        // Essai : le disque sait-il partager la place, du dossier personnel vers la réserve ?
        let (a, b) = (base.join(".essai-a"), base.join(".essai-b"));
        let _ = fs::remove_file(&b);
        let reflink = fs::write(&a, [7u8; 8192]).is_ok() && File::open(&a).and_then(|x| Ok((x, File::create(&b)?))).is_ok_and(|(x, y)| partager(&x, &y));
        let _ = (fs::remove_file(&a), fs::remove_file(&b));
        let mut sain = false;
        let index: Index = match crate::sur::lire_json(&base.join("index.json")) {
            Lu::Bon(i) => { sain = true; i }
            Lu::Abime(i) => i.unwrap_or_default(),
            Lu::Rien => Index::default(),
            // Disque en panne passagère : réécrire l'index effacerait la mémoire de toutes les versions.
            Lu::Illisible(e) => return Err(e),
        };
        // Dossiers sans fiche : restes d'un arrêt au mauvais moment.
        let connus: std::collections::HashSet<&str> = index.fichiers.values().map(|f| f.cle.as_str()).collect();
        // Seulement si la liste est sûre : avec une liste abîmée, ce sont peut-être toutes les versions.
        for e in fs::read_dir(&base).into_iter().flatten().flatten().filter(|_| sain) {
            let n = e.file_name(); let n = n.to_string_lossy();
            if n.len() == 32 && n.bytes().all(|b| b.is_ascii_hexdigit()) && !connus.contains(n.as_ref()) { let _ = fs::remove_dir_all(e.path()); }
        }
        Ok(Reserve { home, base, index: Mutex::new(index), reflink, quota: Mutex::new(quota) })
    }
    fn ecrire(&self, i: &Index) {
        let _ = crate::sur::ecrire_json(&self.base.join("index.json"), i);
    }
    fn copie(&self, f: &Fiche, id: i64) -> PathBuf { self.base.join(&f.cle).join(id.to_string()) }

    /// Garde l’état actuel d’un fichier s’il a changé.
    fn garder_un(&self, i: &mut Index, rel: &str, t: i64) -> bool {
        let p = self.home.join(rel);
        let Ok(m) = p.symlink_metadata() else { return false };
        if !m.is_file() || m.len() == 0 && !i.fichiers.contains_key(rel) || m.len() > if self.reflink { MAX.0 } else { MAX.1 } { return false; }
        // Renommé ou déplacé : ses versions le suivent.
        if !i.fichiers.contains_key(rel) {
            let ancien = i.fichiers.iter().find(|(k, f)| f.ino == m.ino() && meme_fichier(f, &m) && !self.home.join(k).exists()).map(|(k, _)| k.clone());
            if let Some(f) = ancien.and_then(|k| i.fichiers.remove(&k)) { i.fichiers.insert(rel.into(), f); }
            else if i.fichiers.len() >= FICHIERS { return false; }
        }
        let f = i.fichiers.entry(rel.into()).or_insert_with(|| Fiche { cle: crate::media_srv::jeton().unwrap_or_default()[..32].into(), ..Default::default() });
        (f.ino, f.disparu) = (m.ino(), 0);
        let dernier = f.versions.last().copied();
        if f.ns == ns(&m) && dernier.is_some_and(|v| v.taille == m.len()) { return true; }
        let dir = self.base.join(&f.cle);
        if fs::DirBuilder::new().recursive(true).mode(0o700).create(&dir).is_err() { return false; }
        let quand = (ns(&m) / 1_000_000) as i64;
        let id = match dernier { Some(v) if quand <= v.id => t.max(v.id + 1), _ => quand.min(t) };
        let vers = dir.join(id.to_string());
        let Ok(taille) = copier(&p, &vers, 0o600) else { if f.versions.is_empty() { let _ = fs::remove_dir(&dir); i.fichiers.remove(rel); } return false };
        // Enregistré sans rien changer : seule la date bouge.
        if dernier.is_some_and(|v| v.taille == taille && meme(&dir.join(v.id.to_string()), &vers)) { let _ = fs::remove_file(&vers); f.ns = ns(&m); return true; }
        f.ns = ns(&m);
        f.versions.push(Version { id, taille });
        true
    }
    fn eclaircir(&self, f: &mut Fiche, t: i64) {
        let g = a_garder(&f.versions, t);
        if g.iter().all(|x| *x) { return; }
        for (v, g) in f.versions.iter().zip(&g) { if !g { let _ = fs::remove_file(self.base.join(&f.cle).join(v.id.to_string())); } }
        let mut g = g.into_iter(); f.versions.retain(|_| g.next().unwrap_or(true));
    }
    /// Place prise : l'état actuel n'en prend pas quand il la partage avec le fichier.
    fn place(&self, f: &Fiche) -> u64 { let n = f.versions.len(); f.versions.iter().take(if self.reflink && f.disparu == 0 { n.saturating_sub(1) } else { n }).map(|v| v.taille).sum() }
    /// Revient sous la limite en oubliant les états les plus anciens, jamais l'état actuel d'un fichier présent.
    fn limiter(&self, i: &mut Index) {
        let quota = *self.quota.lock().unwrap();
        let mut total: u64 = i.fichiers.values().map(|f| self.place(f)).sum();
        if total <= quota { return; }
        let mut l: Vec<(i64, u64, String)> = i.fichiers.iter().flat_map(|(k, f)| {
            let n = if f.disparu == 0 { f.versions.len().saturating_sub(1) } else { f.versions.len() };
            f.versions[..n].iter().map(move |v| (v.id, v.taille, k.clone()))
        }).collect();
        l.sort();
        for (id, taille, k) in l {
            if total <= quota * 9 / 10 { break; }
            let Some(f) = i.fichiers.get_mut(&k) else { continue };
            let _ = fs::remove_file(self.base.join(&f.cle).join(id.to_string()));
            f.versions.retain(|v| v.id != id); total -= taille.min(total);
        }
    }
    fn assez(&self) -> bool { libre(&self.base).is_none_or(|(l, t)| l > 1 << 30 && l > t / 20) }

    pub fn garder(&self, l: &[PathBuf]) {
        if !self.assez() { return; }
        let (mut i, t) = (self.index.lock().unwrap(), maintenant());
        for p in l {
            let Some(rel) = p.strip_prefix(&self.home).ok().filter(|r| suivi(r)).and_then(|r| r.to_str()) else { continue };
            if self.garder_un(&mut i, rel, t) { if let Some(mut f) = i.fichiers.remove(rel) { self.eclaircir(&mut f, t); i.fichiers.insert(rel.into(), f); } }
        }
        self.limiter(&mut i);
        self.ecrire(&i);
    }
    /// Coupure de courant : la liste a pu être écrite sans la copie qu'elle annonce. Celle-ci est oubliée, et l'état actuel
    /// du fichier sera gardé de nouveau.
    fn verifier(&self) {
        let l: Vec<(String, String, Vec<Version>)> = self.index.lock().unwrap().fichiers.iter().map(|(k, f)| (k.clone(), f.cle.clone(), f.versions.clone())).collect();
        let entiere = |cle: &str, v: &Version| fs::metadata(self.base.join(cle).join(v.id.to_string())).map_or_else(|e| e.kind() != std::io::ErrorKind::NotFound, |m| m.len() == v.taille);
        // Disque lu sans bloquer la liste ; seules les fiches douteuses sont revues.
        let mut change = false;
        for (k, cle, v) in l {
            if v.iter().all(|v| entiere(&cle, v)) { continue; }
            let mut i = self.index.lock().unwrap();
            let Some(f) = i.fichiers.get_mut(&k).filter(|f| f.cle == cle) else { continue };
            f.versions.retain(|v| entiere(&cle, v) || { let _ = fs::remove_file(self.base.join(&cle).join(v.id.to_string())); false });
            f.ns = 0; change = true;
        }
        if change { let i = self.index.lock().unwrap(); self.ecrire(&i); }
    }
    /// Début de session : tout ce qui a changé sans Lumen, les disparus et l'âge des copies.
    pub fn passage(&self, dirs: &[PathBuf], stop: &AtomicBool) {
        self.verifier();
        let mut todo = dirs.to_vec();
        let mut lot = Vec::new();
        while let Some(d) = todo.pop() {
            for e in fs::read_dir(&d).into_iter().flatten().flatten() {
                if !stop.load(Ordering::Relaxed) { return; }
                let Ok(ty) = e.file_type() else { continue };
                if ty.is_dir() { if e.path().strip_prefix(&self.home).is_ok_and(suivi) { todo.push(e.path()); } } else if ty.is_file() { lot.push(e.path()); }
            }
            // Par petits paquets : la liste reste disponible pendant ce temps.
            if lot.len() > 200 { self.garder(&std::mem::take(&mut lot)); std::thread::sleep(std::time::Duration::from_millis(30)); }
        }
        self.garder(&lot);
        let (mut i, t) = (self.index.lock().unwrap(), maintenant());
        let mut partis = Vec::new();
        for (k, f) in i.fichiers.iter_mut() {
            if self.home.join(k).exists() { f.disparu = 0; } else if f.disparu == 0 { f.disparu = t; }
            self.eclaircir(f, t);
            if (f.disparu > 0 && t - f.disparu > 30 * JOUR) || f.versions.is_empty() { partis.push(k.clone()); }
        }
        for k in partis { if let Some(f) = i.fichiers.remove(&k) { let _ = fs::remove_dir_all(self.base.join(f.cle)); } }
        self.limiter(&mut i);
        self.ecrire(&i);
    }

    fn liste(&self, rel: &str) -> Liste {
        let mut i = self.index.lock().unwrap();
        // L'état actuel en fait toujours partie, même enregistré à l'instant.
        if suivi(Path::new(rel)) && self.assez() && self.garder_un(&mut i, rel, maintenant()) { self.ecrire(&i); }
        Liste { present: self.home.join(rel).is_file(), versions: i.fichiers.get(rel).map(|f| f.versions.clone()).unwrap_or_default() }
    }
    #[cfg(test)]
    pub fn identifiants(&self, rel: &str) -> Vec<i64> { self.index.lock().unwrap().fichiers.get(rel).map(|f| f.versions.iter().map(|v| v.id).collect()).unwrap_or_default() }
    fn trouver(&self, rel: &str, id: i64) -> Result<PathBuf, String> {
        let i = self.index.lock().unwrap();
        let f = i.fichiers.get(rel).filter(|f| f.versions.iter().any(|v| v.id == id)).ok_or("cette version n’existe plus")?;
        Ok(self.copie(f, id))
    }
    /// Remet un ancien état à sa place ; l'état remplacé est gardé d'abord. Renvoie celui-ci, pour annuler.
    pub fn revenir(&self, rel: &str, id: i64) -> Result<Option<i64>, String> {
        let p = self.home.join(rel);
        let avant = if p.exists() {
            let l = self.liste(rel);
            // Jamais remplacer un état qu'on n'a pas pu garder.
            Some(l.versions.last().filter(|_| self.a_jour(rel)).ok_or("l’état actuel n’a pas pu être gardé : rien n’a été changé")?.id)
        } else { None };
        let de = self.trouver(rel, id)?;
        let dir = p.parent().ok_or("dossier inconnu")?;
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        if !dir.canonicalize().map_err(|e| e.to_string())?.starts_with(self.home.canonicalize().map_err(|e| e.to_string())?) { return Err("hors du dossier personnel".into()); }
        let tmp = crate::sur::provisoire(&p);
        copier(&de, &tmp, p.metadata().map_or(0o644, |m| m.mode() & 0o777)).map_err(|e| e.to_string())?;
        // Le document actuel n'est remplacé qu'une fois l'ancien état vraiment écrit.
        File::open(&tmp).and_then(|f| f.sync_all()).and_then(|()| fs::rename(&tmp, &p)).map_err(|e| { let _ = fs::remove_file(&tmp); e.to_string() })?;
        crate::sur::sync_dossier(&p);
        self.garder(&[p]);
        Ok(avant)
    }
    fn a_jour(&self, rel: &str) -> bool {
        let i = self.index.lock().unwrap();
        self.home.join(rel).metadata().is_ok_and(|m| i.fichiers.get(rel).is_some_and(|f| f.ns == ns(&m) && f.versions.last().is_some_and(|v| v.taille == m.len())))
    }
    pub fn dupliquer(&self, rel: &str, id: i64, nom: &str) -> Result<PathBuf, String> {
        let de = self.trouver(rel, id)?;
        let dir = self.home.join(rel); let dir = dir.parent().filter(|d| d.is_dir()).ok_or("le dossier n’existe plus")?;
        let p = crate::web_cmd::unique(dir, nom);
        copier(&de, &p, 0o644).map_err(|e| e.to_string())?;
        Ok(p)
    }
    fn oublier(&self, rel: Option<&str>) {
        let mut i = self.index.lock().unwrap();
        let l: Vec<String> = match rel { Some(r) => vec![r.into()], None => i.fichiers.keys().cloned().collect() };
        for k in l { if let Some(f) = i.fichiers.remove(&k) { let _ = fs::remove_dir_all(self.base.join(f.cle)); } }
        self.ecrire(&i);
    }
    fn disparus(&self, dir: &str) -> Vec<Disparu> {
        let i = self.index.lock().unwrap();
        let mut l: Vec<Disparu> = i.fichiers.iter().filter(|(k, _)| dir.is_empty() || k.strip_prefix(dir).is_some_and(|r| r.starts_with('/')))
            .filter(|(k, _)| !self.home.join(k).exists()).filter_map(|(k, f)| f.versions.last().map(|v| Disparu { chemin: k.clone(), version: *v })).collect();
        l.sort_by_key(|d| -d.version.id);
        l.truncate(500); l
    }
}

fn meme(a: &Path, b: &Path) -> bool {
    use std::io::Read;
    let (Ok(mut a), Ok(mut b)) = (File::open(a), File::open(b)) else { return false };
    let (mut x, mut y) = (vec![0u8; 256 << 10], vec![0u8; 256 << 10]);
    loop {
        let Ok(n) = a.read(&mut x) else { return false };
        if n == 0 { return true; }
        if b.read_exact(&mut y[..n]).is_err() || x[..n] != y[..n] { return false; }
    }
}
/// Place libre et taille du disque.
pub(crate) fn libre(p: &Path) -> Option<(u64, u64)> {
    use std::os::unix::ffi::OsStrExt;
    let c = std::ffi::CString::new(p.as_os_str().as_bytes()).ok()?;
    let mut s: libc::statvfs = unsafe { std::mem::zeroed() };
    // SAFETY : chaîne terminée par un zéro, structure à nous.
    (unsafe { libc::statvfs(c.as_ptr(), &mut s) } == 0).then(|| (s.f_bavail as u64 * s.f_frsize as u64, s.f_blocks as u64 * s.f_frsize as u64))
}

#[derive(Serialize)]
pub struct Liste { versions: Vec<Version>, present: bool }
#[derive(Serialize)]
pub struct Disparu { chemin: String, version: Version }
#[derive(Serialize)]
pub struct Etat { actif: bool, fichiers: usize, versions: usize, place: u64, /** Les copies partagent leur place avec les fichiers. */ partage: bool }

struct Service { r: Arc<Reserve>, marche: Arc<AtomicBool> }
static SERVICE: Mutex<Option<Service>> = Mutex::new(None);
fn reserve() -> Result<Arc<Reserve>, String> { SERVICE.lock().unwrap().as_ref().map(|s| s.r.clone()).ok_or_else(|| "les versions des documents sont coupées (Paramètres › Sauvegarde)".into()) }
async fn faire<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> { tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())? }
/// Chemin de l'interface, vérifié même si le fichier n'existe plus.
fn sain(p: &str) -> Result<(), String> {
    if p.starts_with(crate::drives_cmd::PREFIX) { return Err("les disques externes n’ont pas de versions précédentes".into()); }
    if !p.is_empty() && Path::new(p).components().all(|c| matches!(c, std::path::Component::Normal(_))) { Ok(()) } else { Err("chemin refusé".into()) }
}

/// Démarre ou coupe la surveillance (session Lumen OS). Couper ne supprime rien.
#[tauri::command]
pub fn versions_regler(app: tauri::AppHandle, actif: bool, go: u64) -> Result<(), String> {
    let mut s = SERVICE.lock().unwrap();
    let quota = go.clamp(1, 500) << 30;
    if let Some(x) = s.as_ref() { *x.r.quota.lock().unwrap() = quota; if actif && x.marche.load(Ordering::Relaxed) { return Ok(()); } }
    if let Some(x) = s.take() { x.marche.store(false, Ordering::Relaxed); }
    if !actif || !std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") { return Ok(()); }
    let p = app.path();
    let home = p.home_dir().map_err(|e| e.to_string())?;
    let r = Arc::new(Reserve::ouvrir(home.clone(), p.app_local_data_dir().map_err(|e| e.to_string())?.join("versions"), quota)?);
    let mut dirs: Vec<PathBuf> = [p.document_dir(), p.desktop_dir()].into_iter().flatten().collect();
    if r.reflink { dirs.extend(p.picture_dir()); }
    dirs.retain(|d| *d != home && d.starts_with(&home));
    let marche = Arc::new(AtomicBool::new(true));
    *s = Some(Service { r: r.clone(), marche: marche.clone() });
    std::thread::spawn(move || {
        let (r2, m2, d2) = (r.clone(), marche.clone(), dirs.clone());
        std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_secs(20)); while m2.load(Ordering::Relaxed) { r2.passage(&d2, &m2); for _ in 0..720 { if !m2.load(Ordering::Relaxed) { return; } std::thread::sleep(std::time::Duration::from_secs(30)); } } });
        crate::av_cmd::watch::run(&dirs, &marche, &mut |l| r.garder(&l));
        marche.store(false, Ordering::Relaxed);
    });
    Ok(())
}
#[tauri::command]
pub async fn versions_etat() -> Option<Etat> {
    let r = reserve().ok()?;
    faire(move || { let i = r.index.lock().unwrap(); Ok(Etat { actif: true, fichiers: i.fichiers.len(), versions: i.fichiers.values().map(|f| f.versions.len()).sum(), place: i.fichiers.values().map(|f| r.place(f)).sum(), partage: r.reflink }) }).await.ok()
}
#[tauri::command]
pub async fn versions_liste(path: String) -> Result<Liste, String> { sain(&path)?; let r = reserve()?; faire(move || Ok(r.liste(&path))).await }
/// Contenu d'une version, pour l'aperçu.
#[tauri::command]
pub async fn versions_lire(path: String, id: i64) -> Result<tauri::ipc::Response, String> {
    sain(&path)?; let r = reserve()?;
    faire(move || { let p = r.trouver(&path, id)?; if p.metadata().is_ok_and(|m| m.len() > 40 << 20) { return Err("trop gros pour l’aperçu".into()); } fs::read(p).map(tauri::ipc::Response::new).map_err(|e| e.to_string()) }).await
}
/// Texte d'un document (PDF, traitement de texte, tableur) dans une version.
#[tauri::command]
pub async fn versions_texte(path: String, id: i64) -> Result<String, String> { sain(&path)?; let r = reserve()?; faire(move || crate::contenu::texte_de(&r.trouver(&path, id)?, &path).ok_or_else(|| "pas d’aperçu".into())).await }
#[tauri::command]
pub async fn versions_revenir(path: String, id: i64) -> Result<Option<i64>, String> { sain(&path)?; let r = reserve()?; faire(move || r.revenir(&path, id)).await }
#[tauri::command]
pub async fn versions_copie(path: String, id: i64, nom: String) -> Result<Option<Vec<String>>, String> { sain(&path)?; let r = reserve()?; faire(move || Ok(crate::web_cmd::relatif(&r.home, &r.dupliquer(&path, id, &nom)?))).await }
#[tauri::command]
pub async fn versions_disparus(path: String) -> Result<Vec<Disparu>, String> { if !path.is_empty() { sain(&path)?; } let r = reserve()?; faire(move || Ok(r.disparus(&path))).await }
/// Oublie les versions d'un fichier, ou toutes.
#[tauri::command]
pub async fn versions_oublier(path: Option<String>) -> Result<(), String> { let r = reserve()?; faire(move || { r.oublier(path.as_deref()); Ok(()) }).await }

#[cfg(test)]
mod tests {
    use super::*;

    fn essai() -> (tempfile::TempDir, Reserve) {
        let d = tempfile::tempdir().unwrap();
        fs::create_dir_all(d.path().join("Documents")).unwrap();
        let r = Reserve::ouvrir(d.path().into(), d.path().join(".v"), 1 << 30).unwrap();
        (d, r)
    }
    /// Écrit un état daté (ms).
    fn etat(d: &Path, rel: &str, t: &str, quand: i64) -> PathBuf {
        let p = d.join(rel); fs::write(&p, t).unwrap();
        File::options().write(true).open(&p).unwrap().set_modified(UNIX_EPOCH + std::time::Duration::from_millis(quand as u64)).unwrap(); p
    }

    #[test]
    fn age_des_versions() {
        let t = 400 * JOUR;
        let v = |l: &[i64]| l.iter().map(|id| Version { id: *id, taille: 1 }).collect::<Vec<_>>();
        // Une séance de travail : l'état d'avant (très ancien) et le dernier restent.
        let s = t - 60 * MIN;
        assert_eq!(a_garder(&v(&[JOUR, s, s + MIN, s + 2 * MIN, s + 3 * MIN]), t), [true, false, false, false, true]);
        assert_eq!(a_garder(&v(&[JOUR, s, s + 11 * MIN, s + 22 * MIN]), t), [true; 4]);
        // Il y a une semaine : un par jour.
        let j = t - 7 * JOUR;
        assert_eq!(a_garder(&v(&[j, j + 60 * MIN, j + 120 * MIN, j + JOUR + MIN]), t), [true, false, true, true]);
        // Remplacé il y a plus d'un an : oublié ; seul état d'un fichier : gardé.
        assert_eq!(a_garder(&v(&[1, 2 * JOUR]), t), [false, true]);
        assert_eq!(a_garder(&v(&[1]), t), [true]);
        assert!(a_garder(&[], t).is_empty());
    }

    #[test]
    fn garde_revient_et_suit_un_fichier_renomme() {
        let (d, r) = essai(); let d = d.path(); let t = maintenant();
        let p = etat(d, "Documents/lettre.txt", "un", t - 3 * JOUR); r.garder(std::slice::from_ref(&p));
        etat(d, "Documents/lettre.txt", "deux", t - 2 * JOUR); r.garder(std::slice::from_ref(&p));
        // Même contenu enregistré à nouveau : pas de version de plus.
        etat(d, "Documents/lettre.txt", "deux", t - JOUR); r.garder(std::slice::from_ref(&p));
        etat(d, "Documents/lettre.txt", "trois", t - 60 * MIN);
        let l = r.liste("Documents/lettre.txt");
        assert_eq!(l.versions.iter().map(|v| v.id).collect::<Vec<_>>(), [t - 3 * JOUR, t - 2 * JOUR, t - 60 * MIN]);

        let avant = r.revenir("Documents/lettre.txt", t - 3 * JOUR).unwrap().unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "un");
        assert_eq!(r.liste("Documents/lettre.txt").versions.len(), 4);
        r.revenir("Documents/lettre.txt", avant).unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "trois");

        fs::create_dir(d.join("Documents/Courrier")).unwrap();
        let q = d.join("Documents/Courrier/à Zoé.txt"); fs::rename(&p, &q).unwrap(); r.garder(std::slice::from_ref(&q));
        assert!(r.liste("Documents/Courrier/à Zoé.txt").versions.len() >= 4 && r.liste("Documents/lettre.txt").versions.is_empty());

        // Supprimé : listé, récupérable, puis oublié après un mois.
        fs::remove_file(&q).unwrap();
        assert_eq!(r.disparus("Documents").len(), 1); assert!(r.disparus("Documents/Cour").is_empty());
        let on = AtomicBool::new(true);
        r.passage(&[d.join("Documents")], &on);
        let v = r.disparus("")[0].version.id; assert_eq!(r.revenir("Documents/Courrier/à Zoé.txt", v).unwrap(), None);
        assert!(q.is_file() && r.disparus("").is_empty());
        fs::remove_file(&q).unwrap(); r.passage(&[d.join("Documents")], &on);
        r.index.lock().unwrap().fichiers.values_mut().for_each(|f| f.disparu -= 31 * JOUR);
        r.passage(&[d.join("Documents")], &on);
        assert_eq!(fs::read_dir(d.join(".v")).unwrap().count(), 1, "seul l'index reste");

        // La liste survit à un redémarrage ; un dossier sans fiche est effacé.
        etat(d, "Documents/a.txt", "x", t - JOUR); r.passage(&[d.join("Documents")], &on);
        fs::create_dir(d.join(".v").join("0".repeat(32))).unwrap();
        let r2 = Reserve::ouvrir(d.into(), d.join(".v"), 1 << 30).unwrap();
        assert_eq!(r2.liste("Documents/a.txt").versions.len(), 1);
        assert!(!d.join(".v").join("0".repeat(32)).exists());
        let c = r2.dupliquer("Documents/a.txt", t - JOUR, "a (hier).txt").unwrap();
        assert_eq!(fs::read_to_string(c).unwrap(), "x");
    }

    #[test]
    fn un_index_abime_n_efface_aucune_version() {
        let (d, r) = essai();
        let (home, base) = (r.home.clone(), r.base.clone());
        let p = home.join("Documents/lettre.txt");
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, "un").unwrap(); r.garder(std::slice::from_ref(&p));
        // Une session normale, puis un index coupé par une panne : le secours prend le relais, et aucune copie ne part.
        drop(Reserve::ouvrir(home.clone(), base.clone(), 1 << 30).unwrap());
        let copies = || fs::read_dir(&base).unwrap().flatten().filter(|e| e.file_name().len() == 32).count();
        fs::write(base.join("index.json"), "{\"fichiers\":{\"Docu").unwrap();
        let r = Reserve::ouvrir(home.clone(), base.clone(), 1 << 30).unwrap();
        assert_eq!((copies(), r.liste("Documents/lettre.txt").versions.len()), (1, 1));
        // Même sans secours, les copies restent sur le disque.
        fs::write(base.join("index.json"), "").unwrap(); let _ = fs::remove_file(base.join("index.json.secours"));
        drop(Reserve::ouvrir(home, base.clone(), 1 << 30).unwrap());
        assert_eq!(copies(), 1);
        drop(d);
    }

    #[test]
    fn un_numero_de_fichier_reemploye_ne_vole_pas_les_versions() {
        let (_d, r) = essai();
        let (a, b) = (r.home.join("Documents/a.txt"), r.home.join("Documents/b.txt"));
        fs::create_dir_all(a.parent().unwrap()).unwrap();
        fs::write(&a, "précieux").unwrap(); r.garder(std::slice::from_ref(&a));
        std::thread::sleep(std::time::Duration::from_millis(30));
        fs::remove_file(&a).unwrap(); fs::write(&b, "autre chose").unwrap();
        // Tous les disques ne réemploient pas les numéros : le cas est imposé.
        r.index.lock().unwrap().fichiers.get_mut("Documents/a.txt").unwrap().ino = b.metadata().unwrap().ino();
        r.garder(std::slice::from_ref(&b));
        assert_eq!(r.disparus("").iter().map(|x| x.chemin.as_str()).collect::<Vec<_>>(), ["Documents/a.txt"]);
        assert_eq!(r.liste("Documents/b.txt").versions.len(), 1);
    }

    #[test]
    fn limite_de_place_et_fichiers_ignores() {
        let (d, r) = essai(); let d = d.path(); let t = maintenant();
        *r.quota.lock().unwrap() = 25_000;
        let gros = |c: char| c.to_string().repeat(10_000);
        for (n, c) in ['a', 'b', 'c', 'd'].into_iter().enumerate() { let p = etat(d, "Documents/g.txt", &gros(c), t - (10 - n as i64) * JOUR); r.garder(&[p]); }
        let l = r.liste("Documents/g.txt").versions;
        assert!(l.len() < 4 && l.last().unwrap().id == t - 7 * JOUR, "{l:?}");
        assert_eq!(fs::read_to_string(d.join("Documents/g.txt")).unwrap(), gros('d'));
        for n in [".cache.txt", "~$x.docx", "a.txt~", "x.part"] { r.garder(&[etat(d, &format!("Documents/{n}"), "x", t)]); assert!(r.liste(&format!("Documents/{n}")).versions.is_empty(), "{n}"); }
        assert!(sain("../x").is_err() && sain("/etc/passwd").is_err() && sain("disque:X/a").is_err() && sain("Documents/a").is_ok());
    }
}
