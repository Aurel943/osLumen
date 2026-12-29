//! Antivirus de la session Lumen OS (Linux) : analyses avec le moteur libre ClamAV, quarantaine, surveillance des
//! téléchargements et vérification d'un programme .exe avant son lancement.
//!
//! clamscan charge ses signatures à chaque analyse (une dizaine de secondes, environ 1 Go de mémoire, rendus aussitôt) :
//! un moteur résident prendrait cette mémoire en permanence. Un fichier sain et inchangé n'est pas analysé deux fois.
//! L'analyseur lit des fichiers hostiles : il tourne donc sans réseau, avec un disque en lecture seule (bwrap).

use crate::ctl_cmd::run_for;
use crate::exe_cmd::which;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::{Emitter, Manager};

const DB: &str = "/var/lib/clamav";
/// Au-delà, un fichier n'est pas analysé (et l'interface le dit).
const MAX_FILE: u64 = 500 * 1024 * 1024;
const MAX_FILES: usize = 2_000_000;

fn in_session() -> bool { std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") }
fn now_ms() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

// ---------------------------------------------------------------- Signatures

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Signatures { pub version: u32, pub count: u64, /** Date de publication, en millisecondes. */ pub date: u64 }

/// Jours écoulés depuis 1970 (calendrier grégorien).
fn days(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}

/// En-tête d'une base ClamAV : « ClamAV-VDB:22 Dec 2026 08-23 +0000:28219:355000:90:… ».
pub fn parse_cvd(head: &str) -> Option<Signatures> {
    let f: Vec<&str> = head.strip_prefix("ClamAV-VDB:")?.split(':').collect();
    let d: Vec<&str> = f.first()?.split_whitespace().collect();
    let m = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].iter().position(|x| x == d.get(1).unwrap_or(&""))? as i64 + 1;
    let (h, min) = d.get(3)?.split_once('-')?;
    let min_utc = days(d.get(2)?.parse().ok()?, m, d.first()?.parse().ok()?) * 1440 + h.parse::<i64>().ok()? * 60 + min.parse::<i64>().ok()?;
    let tz: i64 = d.get(4).and_then(|z| z.parse().ok()).unwrap_or(0);
    Some(Signatures { version: f.get(1)?.parse().ok()?, count: f.get(2)?.parse().ok()?, date: ((min_utc - (tz / 100 * 60 + tz % 100)) * 60_000).max(0) as u64 })
}

fn read_cvd(name: &str) -> Option<Signatures> {
    // « .cld » : base mise à jour morceau par morceau. La plus récente compte.
    ["cvd", "cld"].iter().filter_map(|x| {
        let mut b = [0u8; 512];
        let n = File::open(format!("{DB}/{name}.{x}")).ok()?.read(&mut b).ok()?;
        parse_cvd(&String::from_utf8_lossy(&b[..n]))
    }).max_by_key(|s| s.version)
}

/// Signatures du jour, avec le nombre total de menaces connues ; None si elles ne sont pas encore téléchargées.
fn signatures() -> Option<Signatures> {
    let (daily, main) = (read_cvd("daily")?, read_cvd("main")?);
    Some(Signatures { count: daily.count + main.count, ..daily })
}

// ---------------------------------------------------------------- Fichiers à analyser

/// Fichiers ordinaires sous `roots`, sans suivre les liens. `skip` : dossiers laissés de côté.
/// Renvoie la liste, et le nombre de fichiers trop gros ou au nom illisible, qui ne seront pas analysés.
pub fn collect(roots: &[PathBuf], skip: &[PathBuf], keep: &dyn Fn(&Path) -> bool, stop: &AtomicBool) -> (Vec<PathBuf>, u32) {
    let (mut out, mut left, mut todo) = (Vec::new(), 0, roots.to_vec());
    while let Some(p) = todo.pop() {
        if stop.load(Ordering::Relaxed) || out.len() >= MAX_FILES { break; }
        if skip.contains(&p) { continue; }
        let Ok(m) = fs::symlink_metadata(&p) else { continue };
        if m.is_dir() { todo.extend(fs::read_dir(&p).into_iter().flatten().flatten().map(|e| e.path())); }
        else if m.is_file() && m.len() > 0 && keep(&p) {
            // La liste donnée à clamscan contient un chemin par ligne.
            if m.len() > MAX_FILE || p.to_str().map_or(true, |s| s.contains(['\n', '\r'])) { left += 1; } else { out.push(p); }
        }
    }
    (out, left)
}

/// Fichiers qui peuvent exécuter quelque chose, seuls regardés sur une clé USB qu'on vient de brancher.
pub fn risky(p: &Path) -> bool {
    const X: &[&str] = &["exe", "msi", "dll", "scr", "com", "pif", "cpl", "bat", "cmd", "ps1", "vbs", "vbe", "js", "jse", "wsf", "hta", "lnk", "inf", "jar", "apk", "sh", "run", "deb", "rpm",
        "appimage", "desktop", "py", "pl", "doc", "docm", "xls", "xlsm", "xlsb", "ppt", "pptm", "rtf", "pdf", "zip", "rar", "7z", "gz", "tar", "iso", "img", "cab", "html", "htm", "svg"];
    p.extension().map_or(true, |e| X.contains(&e.to_string_lossy().to_ascii_lowercase().as_str()))
}

/// Téléchargement encore en cours.
fn partial(p: &Path) -> bool { p.extension().is_some_and(|e| ["part", "crdownload", "partial", "tmp", "wkdownload"].contains(&e.to_string_lossy().to_ascii_lowercase().as_str())) }

// ---------------------------------------------------------------- Moteur

#[derive(Debug, PartialEq)]
pub enum Line { Clean(PathBuf), Threat(PathBuf, String), Error(PathBuf) }

/// Une ligne de clamscan : « chemin: OK », « chemin: Nom FOUND », « chemin: Empty file », « chemin: Access denied ».
pub fn parse_line(l: &str) -> Option<Line> {
    let (p, r) = l.rsplit_once(": ")?;
    if !p.starts_with('/') { return None; }
    let p = PathBuf::from(p);
    Some(if let Some(t) = r.strip_suffix(" FOUND") { Line::Threat(p, t.to_string()) }
        else if matches!(r, "OK" | "Empty file" | "Excluded" | "Symbolic link") { Line::Clean(p) } else { Line::Error(p) })
}

/// Le bac à sable marche-t-il ici ? (bwrap peut être absent ou interdit)
pub(crate) fn sandbox() -> bool {
    static OK: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *OK.get_or_init(|| which("bwrap").is_some() && run_for("bwrap", &["--unshare-all", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "true"], 5).is_ok_and(|o| o.status.success()))
}

/// Lance clamscan sur la liste `list`. `tmp` : dossier où il décompresse les archives.
fn spawn(list: &Path, tmp: &Path, background: bool) -> Result<Child, String> {
    let (list, tmp) = (list.to_string_lossy().into_owned(), tmp.to_string_lossy().into_owned());
    let mut a: Vec<String> = Vec::new();
    let mut add = |l: &[&str]| a.extend(l.iter().map(|s| s.to_string()));
    add(&["nice", "-n", if background { "15" } else { "5" }]);
    if sandbox() { add(&["bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--bind", &tmp, &tmp]); }
    add(&["clamscan", "--stdout", "--no-summary", "--max-filesize=500M", "--max-scansize=1000M", "--max-files=20000", "--alert-encrypted=no", &format!("--tempdir={tmp}"), &format!("--file-list={list}")]);
    Command::new(&a[0]).args(&a[1..]).env("LC_ALL", "C.UTF-8").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| format!("analyseur : {e}"))
}

/// Analyse `files` et appelle `each` pour chaque résultat. Une erreur si l'analyseur n'a rien pu faire.
fn scan_files(work: &Path, files: &[PathBuf], background: bool, stop: &AtomicBool, each: &mut dyn FnMut(Line)) -> Result<(), String> {
    if files.is_empty() { return Ok(()); }
    if which("clamscan").is_none() { return Err("l’antivirus n’est pas installé".into()); }
    if signatures().is_none() { return Err("les signatures ne sont pas encore téléchargées : l’antivirus est prêt quelques minutes après la première connexion à Internet".into()); }
    // Dossiers laissés par un Lumen arrêté net en pleine analyse.
    for e in fs::read_dir(work).into_iter().flatten().flatten() {
        let mort = e.file_name().to_str().and_then(|n| n.split_once('-')?.0.parse::<u32>().ok()).is_some_and(|n| n != std::process::id() && !Path::new(&format!("/proc/{n}")).exists());
        if mort { let _ = fs::remove_dir_all(e.path()); }
    }
    let dir = work.join(format!("{}-{}", std::process::id(), now_ms()));
    fs::DirBuilder::new().recursive(true).mode(0o700).create(&dir).map_err(|e| e.to_string())?;
    let list = dir.join("liste");
    let r = (|| {
        let text: String = files.iter().filter_map(|p| p.to_str()).map(|s| format!("{s}\n")).collect();
        fs::write(&list, text).map_err(|e| e.to_string())?;
        let mut child = spawn(&list, &dir, background)?;
        let mut err = child.stderr.take().expect("erreurs redirigées");
        let te = std::thread::spawn(move || { let mut b = String::new(); let _ = err.read_to_string(&mut b); b });
        let mut n = 0u32;
        // Un autre fil surveille l'annulation : la lecture attend parfois longtemps une ligne.
        let done = AtomicBool::new(false);
        let out = child.stdout.take().expect("sortie redirigée");
        let code = std::thread::scope(|s| {
            let killer = s.spawn(|| {
                while !done.load(Ordering::Relaxed) {
                    if stop.load(Ordering::Relaxed) { let _ = child.kill(); break; }
                    std::thread::sleep(std::time::Duration::from_millis(100));
                }
                child.wait().ok().and_then(|s| s.code())
            });
            let mut lines = BufReader::new(out);
            let mut buf = Vec::new();
            while lines.read_until(b'\n', &mut buf).is_ok_and(|n| n > 0) {
                if let Some(l) = parse_line(String::from_utf8_lossy(&buf).trim_end()) { n += 1; each(l); }
                buf.clear();
            }
            done.store(true, Ordering::Relaxed);
            killer.join().ok().flatten()
        });
        let err = te.join().unwrap_or_default();
        if stop.load(Ordering::Relaxed) { return Ok(()); }
        // 0 : rien trouvé ; 1 : menace trouvée ; 2 : au moins un fichier illisible, ou échec complet.
        match code { Some(0 | 1) => Ok(()), Some(2) if n > 0 => Ok(()), _ => Err(format!("l’analyseur s’est arrêté ({})", err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("mémoire insuffisante ?").trim())) }
    })();
    let _ = fs::remove_dir_all(&dir);
    r
}

// ---------------------------------------------------------------- Quarantaine

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Item { pub id: String, pub name: String, /** Emplacement d'origine. */ pub path: String, pub threat: String, pub date: u64, pub size: u64, mode: u32, sha256: String }

#[derive(Serialize, Deserialize, Default)]
struct Index {
    items: Vec<Item>,
    /// Empreintes des fichiers rendus par l'utilisateur : ils ne sont plus signalés.
    #[serde(default)]
    allowed: Vec<String>,
}

/// Dossier de quarantaine : contenu brouillé (ni lançable, ni détecté à nouveau), lisible par l'utilisateur seul.
pub struct Quarantine(pub PathBuf);
static Q_LOCK: Mutex<()> = Mutex::new(());

fn scramble(from: &mut dyn Read, to: &mut dyn Write) -> std::io::Result<u64> {
    let (mut b, mut total) = (vec![0u8; 1 << 16], 0);
    loop {
        let n = from.read(&mut b)?;
        if n == 0 { return Ok(total); }
        b[..n].iter_mut().for_each(|x| *x ^= 0xA5);
        to.write_all(&b[..n])?;
        total += n as u64;
    }
}

/// Premier nom libre : « x.exe », « x (2).exe »…
fn free_name(dir: &Path, name: &str) -> PathBuf {
    let (stem, ext) = match name.rsplit_once('.') { Some((s, e)) if !s.is_empty() => (s, format!(".{e}")), _ => (name, String::new()) };
    std::iter::once(name.to_string()).chain((2..).map(|i| format!("{stem} ({i}){ext}"))).map(|n| dir.join(n)).find(|p| fs::symlink_metadata(p).is_err()).expect("suite sans fin")
}

impl Quarantine {
    fn load(&self) -> Index { crate::sur::lire_ou_defaut(&self.0.join("index.json")) }
    fn save(&self, i: &Index) -> Result<(), String> { crate::sur::ecrire_json(&self.0.join("index.json"), i) }
    fn file(&self, id: &str) -> Result<PathBuf, String> {
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') { return Err("élément inconnu".into()); }
        Ok(self.0.join(format!("{id}.q")))
    }
    pub fn list(&self) -> Vec<Item> { self.load().items }
    fn allowed(&self, p: &Path) -> bool { let a = self.load().allowed; !a.is_empty() && crate::maj_cmd::sha256(p).is_ok_and(|h| a.contains(&h)) }

    /// Met un fichier de côté : copie brouillée, puis retrait de l'original.
    pub fn add(&self, p: &Path, threat: &str) -> Result<Item, String> {
        let _g = Q_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        fs::DirBuilder::new().recursive(true).mode(0o700).create(&self.0).map_err(|e| e.to_string())?;
        let fail = |e: std::io::Error| format!("mise en quarantaine impossible ({e})");
        // Jamais à travers un lien : seul le fichier détecté est touché.
        let mut src = OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW).open(p).map_err(fail)?;
        let m = src.metadata().map_err(fail)?;
        if !m.is_file() { return Err("ce n’est pas un fichier".into()); }
        let sha256 = crate::maj_cmd::sha256(p)?;
        let mut idx = self.load();
        let id = (0..).map(|i| format!("{}-{i}", now_ms())).find(|i| !self.0.join(format!("{i}.q")).exists()).expect("suite sans fin");
        let q = self.file(&id)?;
        let r = (|| {
            let mut dst = OpenOptions::new().write(true).create_new(true).mode(0o600).open(&q).map_err(fail)?;
            let size = scramble(&mut src, &mut dst).map_err(fail)?;
            dst.sync_all().map_err(fail)?;
            let it = Item { id: id.clone(), name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), path: p.to_string_lossy().into_owned(), threat: threat.into(), date: now_ms(), size, mode: m.mode() & 0o777, sha256 };
            idx.items.insert(0, it.clone());
            self.save(&idx)?;
            // Le fichier a changé pendant la copie : on ne supprime pas ce qu'on n'a pas gardé.
            let same = fs::symlink_metadata(p).is_ok_and(|n| n.ino() == m.ino() && n.dev() == m.dev() && n.len() == size);
            if !same { return Err("le fichier a changé pendant l’opération".to_string()); }
            fs::remove_file(p).map_err(fail)?;
            Ok(it)
        })();
        if r.is_err() { idx.items.retain(|i| i.id != id); let _ = self.save(&idx); let _ = fs::remove_file(&q); }
        r
    }

    /// Rend un fichier à son emplacement d'origine (ou dans `fallback`), sans jamais en remplacer un autre.
    pub fn restore(&self, id: &str, fallback: &Path) -> Result<PathBuf, String> {
        let _g = Q_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut idx = self.load();
        let it = idx.items.iter().find(|i| i.id == id).cloned().ok_or("élément inconnu")?;
        let q = self.file(id)?;
        let dir = Path::new(&it.path).parent().filter(|d| d.is_dir()).unwrap_or(fallback);
        let to = free_name(dir, &it.name);
        let fail = |e: std::io::Error| format!("restauration impossible ({e})");
        let mut dst = OpenOptions::new().write(true).create_new(true).mode(it.mode).open(&to).map_err(fail)?;
        if let Err(e) = File::open(&q).and_then(|mut s| scramble(&mut s, &mut dst)).and_then(|_| dst.sync_all()) { let _ = fs::remove_file(&to); return Err(fail(e)); }
        let _ = fs::set_permissions(&to, fs::Permissions::from_mode(it.mode));
        idx.items.retain(|i| i.id != id);
        if !idx.allowed.contains(&it.sha256) { idx.allowed.push(it.sha256); }
        self.save(&idx)?;
        let _ = fs::remove_file(&q);
        Ok(to)
    }

    /// Efface définitivement des éléments.
    pub fn purge(&self, ids: &[String]) -> Result<(), String> {
        let _g = Q_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let mut idx = self.load();
        for id in ids {
            if !idx.items.iter().any(|i| &i.id == id) { continue; }
            let q = self.file(id)?;
            if q.exists() { fs::remove_file(&q).map_err(|e| e.to_string())?; }
            idx.items.retain(|i| &i.id != id);
        }
        self.save(&idx)
    }
}

// ---------------------------------------------------------------- État et analyses

#[derive(Serialize, Clone, Debug)]
pub struct Found { pub path: String, /** Chemin court, pour l'affichage. */ pub label: String, pub threat: String, /** « trouve », « quarantaine » ou « erreur ». */ pub state: String }

#[derive(Serialize, Clone, Default, Debug)]
pub struct Scan {
    pub running: bool,
    /// « rapide », « complete », « choix » ou « cle ».
    pub kind: String,
    pub total: usize,
    pub done: usize,
    pub current: String,
    pub found: Vec<Found>,
    /// Fichiers trop gros, et fichiers illisibles.
    pub skipped: u32,
    pub errors: u32,
    pub cancelled: bool,
    pub error: Option<String>,
    pub ended: u64,
}

/// Fichier inchangé depuis sa dernière analyse : ni son contenu ni ses attributs n'ont bougé, avec les mêmes signatures.
type Stamp = (u64, u64, u64, i64, i64, u32);
fn avant(s: &Stamp, ms: u64) -> bool { (s.3.max(0) as u64) * 1000 + s.4.max(0) as u64 / 1_000_000 < ms }
fn stamp(p: &Path, sig: u32) -> Option<Stamp> { fs::symlink_metadata(p).ok().map(|m| (m.dev(), m.ino(), m.len(), m.ctime(), m.ctime_nsec(), sig)) }

#[derive(Default)]
pub struct Av {
    scan: Mutex<Scan>,
    stop: AtomicBool,
    /// Une seule vérification à la fois, en plus de l'analyse demandée : chaque clamscan prend environ 1 Go de mémoire.
    /// Une analyse complète peut durer une heure : elle ne doit pas retenir le lancement d'un programme.
    engine: Mutex<()>,
    clean: Mutex<HashMap<PathBuf, Stamp>>,
    /// Surveillance en cours ; chaque fil a son propre drapeau, pour ne pas en ranimer un ancien.
    watching: Mutex<Option<Arc<AtomicBool>>>,
}

fn quarantine(app: &tauri::AppHandle) -> Result<Quarantine, String> { Ok(Quarantine(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("quarantaine"))) }
fn work(app: &tauri::AppHandle) -> Result<PathBuf, String> { Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("antivirus")) }
fn home(app: &tauri::AppHandle) -> Result<PathBuf, String> { app.path().home_dir().map_err(|e| e.to_string()) }
fn short(home: &Path, p: &Path) -> String { p.strip_prefix(home).unwrap_or(p).to_string_lossy().into_owned() }

impl Av {
    /// `debut` : début de l'analyse (ms). Un fichier changé depuis n'a pas été lu tel qu'il est : il sera analysé de nouveau.
    fn remember(&self, p: &Path, sig: u32, debut: u64) { if let Some(s) = stamp(p, sig).filter(|s| avant(s, debut)) { let mut c = self.clean.lock().unwrap(); if c.len() > 100_000 { c.clear(); } c.insert(p.into(), s); } }
    fn known_clean(&self, p: &Path, sig: u32) -> bool { stamp(p, sig).is_some_and(|s| self.clean.lock().unwrap().get(p) == Some(&s)) }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AvStatus {
    pub installed: bool,
    pub signatures: Option<Signatures>,
    /// Les signatures se mettent à jour toutes seules (service clamav-freshclam).
    pub updating: bool,
    pub watching: bool,
    pub quarantine: Vec<Item>,
    pub scan: Scan,
}

/// None hors de la session Lumen OS.
#[tauri::command]
pub async fn av_status(app: tauri::AppHandle) -> Option<AvStatus> {
    if !in_session() { return None; }
    tauri::async_runtime::spawn_blocking(move || {
        let av = app.state::<Av>();
        let scan = av.scan.lock().unwrap().clone();
        let watching = av.watching.lock().unwrap().as_ref().is_some_and(|w| w.load(Ordering::Relaxed));
        AvStatus {
            installed: which("clamscan").is_some(),
            signatures: signatures(),
            updating: run_for("systemctl", &["is-active", "clamav-freshclam"], 5).is_ok_and(|o| o.status.success()),
            watching,
            quarantine: quarantine(&app).map(|q| q.list()).unwrap_or_default(),
            scan,
        }
    }).await.ok()
}

/// Lance une analyse : « rapide », « complete », « choix » (`path`, venu de Fichiers) ou « cle » (disque externe `path`).
#[tauri::command]
pub async fn av_scan(app: tauri::AppHandle, kind: String, path: Option<String>) -> Result<(), String> {
    if !in_session() { return Err("disponible seulement dans la session Lumen OS".into()); }
    let home = home(&app)?;
    let roots = match (kind.as_str(), &path) {
        // Là où arrivent les fichiers, et ce qui se lance tout seul ou depuis le menu.
        ("rapide", _) => [app.path().download_dir().ok(), app.path().desktop_dir().ok(), app.path().document_dir().ok()].into_iter().flatten()
            .chain([".config/autostart", ".local/share/applications", ".local/bin", ".wine/drive_c/users", ".wine/drive_c/ProgramData"].iter().map(|d| home.join(d)))
            // Dossier absent de la configuration : il vaut alors le dossier personnel entier.
            .filter(|p| *p != home).collect(),
        ("complete", _) => vec![home.clone()],
        ("choix", Some(p)) => vec![crate::files_cmd::resolve(&app, p)?],
        ("cle", Some(p)) => vec![crate::files_cmd::resolve_dir(&app, p)?],
        _ => return Err("analyse inconnue".into()),
    };
    let av = app.state::<Av>();
    {
        let mut s = av.scan.lock().unwrap();
        if s.running { return Err("une analyse est déjà en cours".into()); }
        *s = Scan { running: true, kind: kind.clone(), ..Default::default() };
        av.stop.store(false, Ordering::Relaxed);
    }
    let _ = app.emit("av:scan", av.scan.lock().unwrap().clone());
    std::thread::spawn(move || {
        let av = app.state::<Av>();
        let r = run_scan(&app, &av, &home, &kind, &roots);
        let mut s = av.scan.lock().unwrap();
        s.running = false; s.current.clear(); s.error = r.err(); s.cancelled = av.stop.load(Ordering::Relaxed); s.ended = now_ms();
        let _ = app.emit("av:scan", s.clone());
    });
    Ok(())
}

fn run_scan(app: &tauri::AppHandle, av: &Av, home: &Path, kind: &str, roots: &[PathBuf]) -> Result<(), String> {
    let q = quarantine(app)?;
    // Caches et applis Flatpak (déjà vérifiées par leur signature) : des dizaines de milliers de fichiers sans intérêt.
    let skip = [q.0.clone(), home.join(".cache"), home.join(".local/share/flatpak"), home.join(".local/share/Trash/info")];
    let all = |_: &Path| true;
    let (files, skipped) = collect(roots, &skip, if kind == "cle" { &risky } else { &all }, &av.stop);
    { let mut s = av.scan.lock().unwrap(); s.total = files.len(); s.skipped = skipped; let _ = app.emit("av:scan", s.clone()); }
    let sig = signatures().map(|s| s.version).unwrap_or(0);
    let (mut last, debut) = (Instant::now(), now_ms());
    scan_files(&work(app)?, &files, kind == "cle", &av.stop, &mut |l| {
        let mut s = av.scan.lock().unwrap();
        s.done += 1;
        let threat = match l {
            Line::Clean(p) => { s.current = short(home, &p); av.remember(&p, sig, debut); false }
            Line::Error(p) => { s.current = short(home, &p); s.errors += 1; false }
            Line::Threat(p, t) => {
                let known = q.allowed(&p);
                if !known { s.found.push(Found { path: p.to_string_lossy().into_owned(), label: short(home, &p), threat: t, state: "trouve".into() }); }
                !known
            }
        };
        if threat || last.elapsed().as_millis() > 250 { last = Instant::now(); let _ = app.emit("av:scan", s.clone()); }
    })
}

#[tauri::command]
pub fn av_cancel(av: tauri::State<Av>) { av.stop.store(true, Ordering::Relaxed); }

/// Met en quarantaine les menaces de la dernière analyse (l'interface ne donne aucun chemin).
#[tauri::command]
pub async fn av_isolate(app: tauri::AppHandle) -> Result<Scan, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (av, q) = (app.state::<Av>(), quarantine(&app)?);
        let todo: Vec<Found> = av.scan.lock().unwrap().found.iter().filter(|f| f.state != "quarantaine").cloned().collect();
        let mut failed = None;
        for f in todo {
            let r = q.add(Path::new(&f.path), &f.threat);
            if let Some(x) = av.scan.lock().unwrap().found.iter_mut().find(|x| x.path == f.path) { x.state = if r.is_ok() { "quarantaine" } else { "erreur" }.into(); }
            if let Err(e) = r { failed = Some(format!("« {} » : {e}", f.label)); }
        }
        let s = av.scan.lock().unwrap().clone();
        let _ = app.emit("av:scan", s.clone());
        failed.map_or(Ok(s), Err)
    }).await.map_err(|e| e.to_string())?
}

/// Rend un fichier ; il ne sera plus signalé. Renvoie son emplacement.
#[tauri::command]
pub async fn av_restore(app: tauri::AppHandle, id: String) -> Result<String, String> {
    let home = home(&app)?;
    let to = quarantine(&app)?.restore(&id, &app.path().download_dir().unwrap_or_else(|_| home.clone()))?;
    Ok(short(&home, &to))
}

#[tauri::command]
pub async fn av_purge(app: tauri::AppHandle, ids: Vec<String>) -> Result<(), String> { quarantine(&app)?.purge(&ids) }

// ---------------------------------------------------------------- Arrivée d'un fichier, lancement d'un programme

#[derive(Serialize, Clone)]
struct Blocked { name: String, threat: String, label: String, isolated: bool }

/// Analyse des fichiers et met en quarantaine ceux qui sont infectés ; renvoie les menaces trouvées.
fn check(app: &tauri::AppHandle, files: Vec<PathBuf>, background: bool) -> Result<Vec<Blocked>, String> {
    let (av, home, q) = (app.state::<Av>(), home(app)?, quarantine(app)?);
    let sig = signatures().map(|s| s.version).unwrap_or(0);
    let _e = av.engine.lock().unwrap_or_else(|e| e.into_inner());
    let files: Vec<PathBuf> = files.into_iter().filter(|p| !av.known_clean(p, sig)).collect();
    let (mut out, debut) = (Vec::new(), now_ms());
    scan_files(&work(app)?, &files, background, &AtomicBool::new(false), &mut |l| match l {
        Line::Clean(p) => av.remember(&p, sig, debut),
        Line::Threat(p, t) if !q.allowed(&p) => {
            let isolated = q.add(&p, &t).is_ok();
            out.push(Blocked { name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), threat: t, label: short(&home, &p), isolated });
        }
        _ => {}
    })?;
    if !out.is_empty() { let _ = app.emit("av:menace", out.clone()); }
    Ok(out)
}

/// Avant de lancer un programme : une erreur s'il est infecté. Sans antivirus prêt, le programme se lance quand même
/// (l'appli Sécurité signale ce manque) ; si l'analyse échoue, une notification le dit.
pub fn gate(app: &tauri::AppHandle, p: &Path) -> Result<(), String> {
    if !in_session() || which("clamscan").is_none() || signatures().is_none() { return Ok(()); }
    let found = check(app, vec![p.into()], false).unwrap_or_else(|e| { let _ = app.emit("av:echec", e); vec![] });
    match found.first() {
        Some(b) => Err(format!("menace détectée ({}){}", b.threat, if b.isolated { " : le fichier est en quarantaine" } else { "" })),
        None => Ok(()),
    }
}

/// Surveille Téléchargements et Bureau : tout fichier qui y arrive est analysé.
#[tauri::command]
pub fn av_watch(app: tauri::AppHandle, on: bool) {
    let av = app.state::<Av>();
    let Ok(home) = home(&app) else { return };
    let mut w = av.watching.lock().unwrap();
    if on && w.as_ref().is_some_and(|w| w.load(Ordering::Relaxed)) { return; }
    if let Some(w) = w.take() { w.store(false, Ordering::Relaxed); }
    if !on || !in_session() { return; }
    let flag = Arc::new(AtomicBool::new(true));
    *w = Some(flag.clone());
    drop(w);
    let dirs: Vec<PathBuf> = [app.path().download_dir().ok(), app.path().desktop_dir().ok()].into_iter().flatten().filter(|p| *p != home).collect();
    let app2 = app.clone();
    std::thread::spawn(move || {
        watch::run(&dirs, &flag, &mut |files| {
            // Mémoire presque pleine : mieux vaut attendre que faire tomber une appli.
            for _ in 0..10 { if available_mb().is_none_or(|m| m > 1200) { break; } std::thread::sleep(std::time::Duration::from_secs(30)); }
            // Sans signatures (première connexion à venir), l'appli Sécurité le dit déjà.
            if let Err(e) = check(&app2, files, true) { if signatures().is_some() { let _ = app2.emit("av:echec", e); } }
        });
        flag.store(false, Ordering::Relaxed);
    });
}

fn available_mb() -> Option<u64> { fs::read_to_string("/proc/meminfo").ok()?.lines().find_map(|l| l.strip_prefix("MemAvailable:"))?.trim().trim_end_matches(" kB").trim().parse::<u64>().ok().map(|k| k / 1024) }

/// Surveillance de dossiers par le noyau (inotify).
pub(crate) mod watch {
    use super::*;
    use std::ffi::{CString, OsStr};
    use std::os::unix::ffi::OsStrExt;

    const MASK: u32 = libc::IN_CLOSE_WRITE | libc::IN_MOVED_TO | libc::IN_CREATE | libc::IN_ONLYDIR | libc::IN_DONT_FOLLOW;

    fn add(fd: i32, dir: &Path, map: &mut HashMap<i32, PathBuf>) {
        let mut todo = vec![dir.to_path_buf()];
        while let Some(d) = todo.pop() {
            if map.len() > 4000 { return; }
            let Ok(c) = CString::new(d.as_os_str().as_bytes()) else { continue };
            // SAFETY : fd vient d'inotify_init1 et c est une chaîne terminée par un zéro.
            let wd = unsafe { libc::inotify_add_watch(fd, c.as_ptr(), MASK) };
            if wd < 0 { continue; }
            map.insert(wd, d.clone());
            todo.extend(fs::read_dir(&d).into_iter().flatten().flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).map(|e| e.path()));
        }
    }

    /// Appelle `f` avec les fichiers arrivés, une fois le calme revenu. S'arrête quand `on` devient faux, ou tout de suite si c'est impossible.
    pub fn run(dirs: &[PathBuf], on: &AtomicBool, f: &mut dyn FnMut(Vec<PathBuf>)) {
        // SAFETY : appels système simples ; le descripteur est fermé en fin de fonction.
        let fd = unsafe { libc::inotify_init1(libc::IN_NONBLOCK | libc::IN_CLOEXEC) };
        if fd < 0 { return; }
        let mut map = HashMap::new();
        dirs.iter().for_each(|d| add(fd, d, &mut map));
        let (mut wait, mut since): (Vec<PathBuf>, Option<Instant>) = (Vec::new(), None);
        let mut buf = vec![0u8; 64 * 1024];
        while on.load(Ordering::Relaxed) {
            let mut p = libc::pollfd { fd, events: libc::POLLIN, revents: 0 };
            unsafe { libc::poll(&mut p, 1, 500) };
            let n = unsafe { libc::read(fd, buf.as_mut_ptr().cast(), buf.len()) };
            let mut i = 0usize;
            while n > 0 && i + 16 <= n as usize {
                let int = |o: usize| u32::from_ne_bytes(buf[i + o..i + o + 4].try_into().expect("quatre octets"));
                let (wd, mask, len) = (int(0) as i32, int(4), int(12) as usize);
                let name = &buf[i + 16..i + 16 + len];
                let name = OsStr::from_bytes(&name[..name.iter().position(|b| *b == 0).unwrap_or(len)]);
                i += 16 + len;
                // Trop d'arrivées d'un coup : le noyau en a oublié. On relit les dossiers, pour ce qui vient de changer.
                if mask & libc::IN_Q_OVERFLOW != 0 {
                    let depuis = now_ms().saturating_sub(600_000);
                    dirs.iter().for_each(|d| add(fd, d, &mut map));
                    wait.extend(collect(dirs, &[], &|p| !partial(p) && stamp(p, 0).is_some_and(|s| !avant(&s, depuis)), &AtomicBool::new(false)).0);
                    since = Some(Instant::now());
                    continue;
                }
                if mask & libc::IN_IGNORED != 0 { map.remove(&wd); continue; }
                let Some(p) = map.get(&wd).map(|d| d.join(name)) else { continue };
                if mask & libc::IN_ISDIR != 0 {
                    // Dossier créé ou déplacé ici : son contenu a pu arriver avant que la surveillance commence.
                    add(fd, &p, &mut map);
                    wait.extend(collect(&[p], &[], &|p| !partial(p), &AtomicBool::new(false)).0);
                } else if mask & (libc::IN_CLOSE_WRITE | libc::IN_MOVED_TO) != 0 && !partial(&p) { wait.push(p); } else { continue; }
                since = Some(Instant::now());
            }
            if since.is_some_and(|t| t.elapsed().as_millis() > 1500) {
                since = None;
                let mut l = std::mem::take(&mut wait);
                l.sort(); l.dedup();
                l.retain(|p| fs::symlink_metadata(p).is_ok_and(|m| m.is_file() && m.len() > 0 && m.len() <= MAX_FILE) && p.to_str().is_some_and(|s| !s.contains(['\n', '\r'])));
                if !l.is_empty() { f(l); }
            }
        }
        unsafe { libc::close(fd) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Fichier d'essai standard des antivirus, inoffensif ; écrit en deux morceaux pour ne pas faire réagir un antivirus sur ce code.
    fn eicar() -> String { ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-", "ANTIVIRUS-TEST-FILE!$H+H*"].concat() }

    #[test]
    fn date_des_signatures() {
        let s = parse_cvd("ClamAV-VDB:22 Dec 2026 08-23 +0100:28219:355000:90:X:Y:builder:1").unwrap();
        assert_eq!(s, Signatures { version: 28219, count: 355000, date: 1_797_924_180_000 });
        assert!(parse_cvd("autre chose").is_none());
    }

    #[test]
    fn lignes_du_moteur() {
        assert_eq!(parse_line("/a/b: c.txt: OK"), Some(Line::Clean("/a/b: c.txt".into())));
        assert_eq!(parse_line("/a/x.exe: Win.Test.EICAR_HDB-1 FOUND"), Some(Line::Threat("/a/x.exe".into(), "Win.Test.EICAR_HDB-1".into())));
        assert_eq!(parse_line("/a/x: Access denied"), Some(Line::Error("/a/x".into())));
        assert_eq!(parse_line("LibClamAV Warning: vieux"), None);
    }

    #[test]
    fn fichiers_a_analyser() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path();
        fs::create_dir_all(d.join("garde/profond")).unwrap(); fs::create_dir(d.join("saute")).unwrap();
        for f in ["garde/a.exe", "garde/profond/b.txt", "saute/c.exe", "garde/li\ngne"] { fs::write(d.join(f), "x").unwrap(); }
        fs::write(d.join("garde/vide"), "").unwrap();
        std::os::unix::fs::symlink(d.join("saute"), d.join("garde/lien")).unwrap();
        let stop = AtomicBool::new(false);
        let (mut l, left) = collect(&[d.into()], &[d.join("saute")], &|_| true, &stop);
        l.sort();
        assert_eq!((l, left), (vec![d.join("garde/a.exe"), d.join("garde/profond/b.txt")], 1));
        assert_eq!(collect(&[d.into()], &[], &risky, &stop).0.len(), 2);
        assert!(risky(Path::new("SETUP.EXE")) && risky(Path::new("sans_extension")) && !risky(Path::new("photo.jpg")));
    }

    #[test]
    fn quarantaine() {
        let t = tempfile::tempdir().unwrap();
        let (d, q) = (t.path().join("docs"), Quarantine(t.path().join("q")));
        fs::create_dir(&d).unwrap();
        let p = d.join("mauvais.exe");
        fs::write(&p, eicar()).unwrap(); fs::set_permissions(&p, fs::Permissions::from_mode(0o755)).unwrap();
        let it = q.add(&p, "Eicar").unwrap();
        assert!(!p.exists());
        let kept = q.file(&it.id).unwrap();
        assert!(!String::from_utf8_lossy(&fs::read(&kept).unwrap()).contains("EICAR"));
        assert_eq!((fs::metadata(&kept).unwrap().mode() & 0o777, fs::metadata(&q.0).unwrap().mode() & 0o777), (0o600, 0o700));
        // Un autre fichier a pris sa place : il n'est pas remplacé.
        fs::write(&p, "autre").unwrap();
        let back = q.restore(&it.id, &d).unwrap();
        assert_eq!((back.clone(), fs::read_to_string(&back).unwrap(), fs::metadata(&back).unwrap().mode() & 0o777), (d.join("mauvais (2).exe"), eicar(), 0o755));
        assert!(q.allowed(&back) && !q.allowed(&p) && q.list().is_empty() && !kept.exists());
        // Effacer, lien refusé, identifiant piégé.
        let it = q.add(&back, "Eicar").unwrap();
        q.purge(&[it.id.clone(), "../index".into()]).unwrap();
        assert!(q.list().is_empty() && !q.file(&it.id).unwrap().exists());
        std::os::unix::fs::symlink(&p, d.join("lien")).unwrap();
        assert!(q.add(&d.join("lien"), "x").is_err() && p.exists());
        assert!(q.restore("../../x", &d).is_err() && q.file("../x").is_err());
    }

    #[test]
    fn un_fichier_change_pendant_l_analyse_n_est_pas_retenu() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("a");
        fs::write(&p, "x").unwrap();
        let s = stamp(&p, 1).unwrap();
        assert!(avant(&s, now_ms() + 1000) && !avant(&s, now_ms() - 5000));
    }

    #[test]
    fn surveillance() {
        let t = tempfile::tempdir().unwrap();
        let (d, on) = (t.path().to_path_buf(), AtomicBool::new(true));
        let got = Mutex::new(Vec::new());
        std::thread::scope(|s| {
            s.spawn(|| watch::run(&[d.clone()], &on, &mut |l| got.lock().unwrap().extend(l)));
            std::thread::sleep(std::time::Duration::from_millis(200));
            fs::write(d.join("film.crdownload"), "x").unwrap();
            fs::write(d.join("a.txt"), "x").unwrap();
            fs::create_dir_all(d.join("sous/dossier")).unwrap();
            fs::write(d.join("sous/dossier/b.exe"), "x").unwrap();
            for _ in 0..60 { if got.lock().unwrap().len() >= 2 { break; } std::thread::sleep(std::time::Duration::from_millis(100)); }
            on.store(false, Ordering::Relaxed);
        });
        let mut l = got.into_inner().unwrap(); l.sort(); l.dedup();
        assert_eq!(l, [d.join("a.txt"), d.join("sous/dossier/b.exe")]);
    }

    /// Vraie analyse, avec le vrai moteur et ses signatures : cargo test -- --ignored vraie_analyse
    #[test]
    #[ignore]
    fn vraie_analyse() {
        let t = tempfile::tempdir().unwrap();
        let (a, b) = (t.path().join("été: piège.com"), t.path().join("bon.txt"));
        fs::write(&a, eicar()).unwrap(); fs::write(&b, "bonjour").unwrap();
        let mut l = Vec::new();
        scan_files(&t.path().join("w"), &[a.clone(), b.clone()], false, &AtomicBool::new(false), &mut |x| l.push(x)).unwrap();
        assert!(sandbox());
        assert_eq!(l.len(), 2);
        assert!(l.contains(&Line::Clean(b)) && l.iter().any(|x| matches!(x, Line::Threat(p, n) if *p == a && n.to_lowercase().contains("eicar"))));
        assert_eq!(fs::read_dir(t.path().join("w")).unwrap().count(), 0);
        // Annulation : l'analyseur s'arrête tout de suite.
        let stop = AtomicBool::new(true);
        let i = Instant::now();
        scan_files(&t.path().join("w"), &[a], false, &stop, &mut |_| {}).unwrap();
        assert!(i.elapsed().as_secs() < 3);
    }
}
