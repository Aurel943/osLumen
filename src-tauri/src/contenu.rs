//! Recherche dans le contenu des documents du dossier personnel : textes, PDF, documents de bureau.
//!
//! - Une copie du texte de chaque document (200 Ko au plus) est gardée dans le cache de l'appli, lisible par le compte
//!   seul, et tenue à jour en relisant uniquement les fichiers qui ont changé. Rien ne sort de l'ordinateur.
//! - Les PDF sont lus par `pdftotext` sans réseau ni écriture (bwrap), jamais sans ce bac à sable. Les autres formats
//!   sont lus ici.
//! - Fichiers et dossiers cachés, liens et autres disques : ignorés, comme dans Fichiers.

use serde::Serialize;
use std::collections::HashMap;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};

const MAGIE: &[u8; 8] = b"LUMTXT1\n";
/// Texte gardé par document, puis pour tous.
const PAR_DOC: usize = 200 * 1024;
const TOTAL: usize = 48 * 1024 * 1024;
const FICHIERS: usize = 20_000;
/// Dossiers techniques, comme dans la recherche par nom, et sauvegardes.
const IGNORES: [&str; 5] = ["node_modules", "Library", "AppData", "target", "Sauvegardes"];

const TEXTES: [&str; 41] = ["txt", "md", "markdown", "json", "csv", "tsv", "log", "xml", "yml", "yaml", "ini", "cfg", "conf", "toml", "html", "htm", "css", "js", "mjs", "ts", "tsx", "jsx", "py", "rs", "go", "c", "h", "cpp", "hpp", "java", "kt", "sh", "bash", "zsh", "ps1", "bat", "sql", "srt", "tex", "ics", "vcf"];

#[derive(Clone, Copy, PartialEq, Debug)]
enum Genre { Texte, Bureau, Pdf }
/// Façon de lire un fichier, et taille maximale.
fn genre(nom: &str) -> Option<(Genre, u64)> {
    let e = nom.rsplit_once('.')?.1.to_lowercase();
    Some(match e.as_str() {
        "docx" | "docm" | "xlsx" | "xlsm" | "pptx" | "odt" | "ods" | "odp" => (Genre::Bureau, 40 << 20),
        "pdf" => (Genre::Pdf, 60 << 20),
        e if TEXTES.contains(&e) => (Genre::Texte, 2 << 20),
        _ => return None,
    })
}

// ---------------------------------------------------------------- Texte plié (sans accents ni majuscules)

fn plier_car(c: char, out: &mut String) {
    if c.is_ascii() { out.push(c.to_ascii_lowercase()); return; }
    // Accents écrits à part (textes venus d'un Mac).
    if ('\u{300}'..='\u{36f}').contains(&c) { return; }
    for l in c.to_lowercase() {
        if ('\u{300}'..='\u{36f}').contains(&l) { continue; }
        let c = match l {
            'à'..='å' | 'ā' | 'ă' | 'ą' => 'a', 'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => 'c', 'ď' => 'd', 'è'..='ë' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => 'e', 'ĝ' | 'ğ' | 'ġ' | 'ģ' => 'g', 'ĥ' => 'h',
            'ì'..='ï' | 'ĩ' | 'ī' | 'ĭ' | 'į' => 'i', 'ĵ' => 'j', 'ķ' => 'k', 'ĺ' | 'ļ' | 'ľ' => 'l', 'ñ' | 'ń' | 'ņ' | 'ň' => 'n', 'ò'..='ö' | 'ō' | 'ŏ' | 'ő' => 'o', 'ŕ' | 'ŗ' | 'ř' => 'r',
            'ś' | 'ŝ' | 'ş' | 'š' | 'ș' => 's', 'ţ' | 'ť' | 'ț' => 't', 'ù'..='ü' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => 'u', 'ŵ' => 'w', 'ý' | 'ÿ' | 'ŷ' => 'y', 'ź' | 'ż' | 'ž' => 'z',
            'œ' => { out.push('o'); 'e' }
            'æ' => { out.push('a'); 'e' }
            '’' => '\'', '\u{a0}' | '\u{202f}' => ' ', l => l,
        };
        out.push(c);
    }
}
pub fn plier(t: &str) -> String { let mut o = String::with_capacity(t.len()); for c in t.chars() { plier_car(c, &mut o); } o }

/// Position dans l'original du caractère qui donne l'octet `p` du texte plié.
fn origine(t: &str, p: usize) -> usize {
    let (mut n, mut o) = (0, String::new());
    for (i, c) in t.char_indices() {
        if n >= p && !('\u{300}'..='\u{36f}').contains(&c) { return i; }
        o.clear(); plier_car(c, &mut o); n += o.len();
    }
    t.len()
}

// ---------------------------------------------------------------- Lecture des documents

/// Espaces et sauts de ligne réduits à un seul, texte coupé à PAR_DOC.
fn tasser(t: &str) -> String {
    let mut o = String::with_capacity(t.len().min(PAR_DOC));
    let mut espace = true;
    for c in t.chars() {
        if o.len() >= PAR_DOC { break; }
        if c.is_whitespace() || c.is_control() { if !espace { o.push(' '); } espace = true; } else { o.push(c); espace = false; }
    }
    o.truncate(o.trim_end().len());
    o
}

fn decoder(b: &[u8]) -> Option<String> {
    if let Some(r) = b.strip_prefix(&[0xff, 0xfe]) { return Some(char::decode_utf16(r.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]]))).map(|c| c.unwrap_or(' ')).collect()); }
    // Un octet nul : fichier binaire mal nommé.
    if b.iter().take(4096).any(|x| *x == 0) { return None; }
    Some(match std::str::from_utf8(b) { Ok(s) => s.to_string(), Err(_) => b.iter().map(|x| *x as char).collect() })
}

/// Texte d'un XML ou d'un HTML : balises retirées ; une fin de paragraphe, de cellule ou de ligne sépare les mots.
fn sans_balises(x: &str) -> String {
    let mut o = String::with_capacity(x.len() / 3);
    let mut reste = x;
    while let Some(i) = reste.find('<') {
        entites(&reste[..i], &mut o);
        let Some(j) = reste[i..].find('>') else { return o };
        let b = &reste[i + 1..i + j];
        let nom = b.trim_start_matches('/').split([' ', '/', '\n', '\t']).next().unwrap_or_default();
        let nom = nom.rsplit(':').next().unwrap_or_default();
        // Les morceaux d'un même mot (mise en forme) se touchent ; tout le reste est séparé.
        if !matches!(nom, "r" | "t" | "rPr" | "span" | "b" | "i" | "u" | "em" | "strong" | "a" | "lang" | "proofErr" | "bookmarkStart" | "bookmarkEnd" | "rFonts" | "sz" | "szCs" | "color" | "bCs" | "iCs" | "font") { o.push(' '); }
        reste = &reste[i + j + 1..];
        for bloc in ["script", "style"] {
            if nom.eq_ignore_ascii_case(bloc) && !b.starts_with('/') { if let Some(k) = reste.find("</") { reste = &reste[k..]; } }
        }
        if o.len() > PAR_DOC * 2 { return o; }
    }
    entites(reste, &mut o);
    o
}
fn entites(t: &str, o: &mut String) {
    let mut r = t;
    while let Some(i) = r.find('&') {
        o.push_str(&r[..i]);
        let Some(j) = r[i..].find(';').filter(|j| *j <= 10) else { o.push('&'); r = &r[i + 1..]; continue };
        let e = &r[i + 1..i + j];
        let c = match e {
            "amp" => Some('&'), "lt" => Some('<'), "gt" => Some('>'), "quot" => Some('"'), "apos" => Some('\''), "nbsp" => Some(' '),
            "eacute" => Some('é'), "egrave" => Some('è'), "agrave" => Some('à'), "ecirc" => Some('ê'), "ccedil" => Some('ç'), "rsquo" => Some('’'),
            _ => e.strip_prefix('#').and_then(|n| n.strip_prefix(['x', 'X']).map_or_else(|| n.parse().ok(), |h| u32::from_str_radix(h, 16).ok())).and_then(char::from_u32),
        };
        match c { Some(c) => { o.push(c); r = &r[i + j + 1..]; } None => { o.push('&'); r = &r[i + 1..]; } }
    }
    o.push_str(r);
}

fn bureau(p: &Path) -> Option<String> {
    let mut z = zip::ZipArchive::new(BufReader::new(std::fs::File::open(p).ok()?)).ok()?;
    let mut noms: Vec<String> = z.file_names().filter(|n| {
        matches!(*n, "content.xml" | "word/document.xml" | "word/footnotes.xml" | "xl/sharedStrings.xml") || (n.starts_with("ppt/slides/slide") && n.ends_with(".xml")) || (n.starts_with("word/header") && n.ends_with(".xml"))
    }).map(str::to_string).collect();
    noms.sort_by_key(|n| (n.len(), n.clone()));
    let mut o = String::new();
    for n in noms.iter().take(300) {
        let mut b = Vec::new();
        // Taille bornée : une archive piégée ne remplit pas la mémoire.
        z.by_name(n).ok()?.take(12 << 20).read_to_end(&mut b).ok()?;
        o.push_str(&sans_balises(&String::from_utf8_lossy(&b)));
        o.push(' ');
        if o.len() > PAR_DOC * 2 { break; }
    }
    Some(o)
}

#[cfg(target_os = "linux")]
fn pdf(p: &Path) -> Option<String> {
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    if !crate::av_cmd::sandbox() { return None; }
    let mut c = Command::new("nice").args(["-n", "15", "bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "pdftotext", "-q", "-l", "150", "-enc", "UTF-8"])
        .arg(p).arg("-").env("LC_ALL", "C.UTF-8").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let s = c.stdout.take()?;
    let t = std::thread::spawn(move || { let mut b = Vec::new(); let _ = s.take(PAR_DOC as u64 * 2).read_to_end(&mut b); b });
    // Texte complet, assez de texte ou trop long : dans tous les cas, on s'arrête.
    let fin = Instant::now() + Duration::from_secs(20);
    while !t.is_finished() && Instant::now() < fin { std::thread::sleep(Duration::from_millis(15)); }
    let _ = c.kill();
    let _ = c.wait();
    t.join().ok().map(|b| String::from_utf8_lossy(&b).into_owned())
}
#[cfg(not(target_os = "linux"))]
fn pdf(_: &Path) -> Option<String> { None }

fn lire(p: &Path, g: Genre) -> String {
    let t = match g {
        Genre::Texte => std::fs::read(p).ok().and_then(|b| decoder(&b)).map(|t| if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("html") || e.eq_ignore_ascii_case("htm")) { sans_balises(&t) } else { t }),
        Genre::Bureau => bureau(p),
        Genre::Pdf => pdf(p),
    };
    tasser(&t.unwrap_or_default())
}

/// Texte d'un document gardé sous un autre nom : `nom` donne son type.
pub fn texte_de(p: &Path, nom: &str) -> Option<String> { let (g, max) = genre(nom)?; (p.metadata().ok()?.len() <= max).then(|| lire(p, g)).filter(|t| !t.is_empty()) }

// ---------------------------------------------------------------- Copie du texte

#[derive(Debug, Clone, PartialEq)]
struct Doc { chemin: String, date: i64, taille: u64, texte: String }

struct Lecture<R: Read>(R);
impl<R: Read> Iterator for Lecture<R> {
    type Item = Doc;
    fn next(&mut self) -> Option<Doc> {
        let mut e = [0u8; 24];
        self.0.read_exact(&mut e).ok()?;
        let n = |i: usize| u32::from_le_bytes([e[i], e[i + 1], e[i + 2], e[i + 3]]) as usize;
        let g = |i: usize| u64::from_le_bytes(e[i..i + 8].try_into().expect("8 octets"));
        if n(0) > 16 * 1024 || n(4) > PAR_DOC + 8 { return None; }
        let mut b = vec![0; n(0) + n(4)];
        self.0.read_exact(&mut b).ok()?;
        let texte = String::from_utf8(b.split_off(n(0))).ok()?;
        Some(Doc { chemin: String::from_utf8(b).ok()?, date: g(8) as i64, taille: g(16), texte })
    }
}
fn ouvrir(index: &Path) -> Option<Lecture<BufReader<std::fs::File>>> {
    let mut f = BufReader::with_capacity(1 << 20, std::fs::File::open(index).ok()?);
    let mut m = [0; 8];
    (f.read_exact(&mut m).is_ok() && &m == MAGIE).then_some(Lecture(f))
}
fn ecrire(w: &mut impl Write, d: &Doc) -> std::io::Result<()> {
    w.write_all(&(d.chemin.len() as u32).to_le_bytes())?; w.write_all(&(d.texte.len() as u32).to_le_bytes())?;
    w.write_all(&d.date.to_le_bytes())?; w.write_all(&d.taille.to_le_bytes())?;
    w.write_all(d.chemin.as_bytes())?; w.write_all(d.texte.as_bytes())
}

/// Documents du dossier `racine`, les plus récents d'abord.
fn parcourir(racine: &Path) -> Vec<(String, i64, u64, Genre)> {
    let (mut l, mut pile, mut dossiers) = (Vec::new(), vec![(racine.to_path_buf(), String::new(), 0)], 0);
    #[cfg(unix)]
    let disque = std::os::unix::fs::MetadataExt::dev(&match racine.metadata() { Ok(m) => m, Err(_) => return l });
    while let Some((d, rel, prof)) = pile.pop() {
        dossiers += 1;
        if dossiers > FICHIERS || l.len() > FICHIERS * 2 { break; }
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            let Ok(nom) = e.file_name().into_string() else { continue };
            // `metadata` d'une entrée ne suit pas les liens.
            let Ok(m) = e.metadata() else { continue };
            if nom.starts_with('.') || m.is_symlink() { continue; }
            let chemin = if rel.is_empty() { nom.clone() } else { format!("{rel}/{nom}") };
            if m.is_dir() {
                #[cfg(unix)]
                if std::os::unix::fs::MetadataExt::dev(&m) != disque { continue; }
                if prof < 10 && !IGNORES.contains(&nom.as_str()) { pile.push((e.path(), chemin, prof + 1)); }
            } else if let Some((g, max)) = genre(&nom).filter(|_| m.is_file()) {
                let date = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
                if m.len() > 0 && m.len() <= max { l.push((chemin, date, m.len(), g)); }
            }
        }
    }
    l.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    l.truncate(FICHIERS);
    l
}

/// Met la copie à jour ; renvoie le nombre de documents relus. `pause` : arrêt demandé.
pub fn indexer(racine: &Path, index: &Path, pause: &dyn Fn() -> bool) -> Result<usize, String> {
    let io = |e: std::io::Error| crate::files_cmd::io_text(&e);
    let docs = parcourir(racine);
    let anciens: HashMap<String, (i64, u64)> = ouvrir(index).map(|l| l.map(|d| (d.chemin, (d.date, d.taille))).collect()).unwrap_or_default();
    let voulus: HashMap<&str, (i64, u64)> = docs.iter().map(|(c, d, t, _)| (c.as_str(), (*d, *t))).collect();
    let garde = |c: &str, d: i64, t: u64| voulus.get(c) == Some(&(d, t));
    let neufs: Vec<_> = docs.iter().filter(|(c, d, t, _)| anciens.get(c) != Some(&(*d, *t))).collect();
    if neufs.is_empty() && anciens.iter().all(|(c, (d, t))| garde(c, *d, *t)) && index.exists() { return Ok(0); }
    if let Some(d) = index.parent() { std::fs::create_dir_all(d).map_err(io)?; }
    let tmp = index.with_extension("tmp");
    let _ = std::fs::remove_file(&tmp);
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    { use std::os::unix::fs::OpenOptionsExt; o.mode(0o600); }
    let mut w = BufWriter::with_capacity(1 << 20, o.open(&tmp).map_err(io)?);
    w.write_all(MAGIE).map_err(io)?;
    let (mut total, mut lus) = (0, 0);
    for (c, date, taille, g) in &neufs {
        if pause() || total > TOTAL { break; }
        let d = Doc { chemin: c.clone(), date: *date, taille: *taille, texte: lire(&racine.join(c), *g) };
        total += d.texte.len(); lus += 1;
        ecrire(&mut w, &d).map_err(io)?;
    }
    for d in ouvrir(index).into_iter().flatten().filter(|d| garde(&d.chemin, d.date, d.taille)) {
        total += d.texte.len();
        if total > TOTAL { break; }
        ecrire(&mut w, &d).map_err(io)?;
    }
    w.into_inner().map_err(|e| io(e.into_error()))?.sync_all().map_err(io)?;
    std::fs::rename(&tmp, index).map_err(io)?;
    Ok(lus)
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Trouve { chemin: Vec<String>, avant: String, trouve: String, apres: String, #[serde(skip)] rang: (bool, i64) }

/// Tous les mots sont dans le document (ou dans son nom) ; l'expression exacte passe devant.
fn examiner(d: &Doc, q: &str, mots: &[&str]) -> Option<Trouve> {
    let t = plier(&d.texte);
    let exact = t.find(q);
    let (p, n) = match exact {
        Some(p) => (p, q.len()),
        None => {
            let nom = plier(&d.chemin);
            let mut premier = None;
            for m in mots { match t.find(m) { Some(p) => { premier.get_or_insert((p, m.len())); } None if nom.contains(m) => {} None => return None } }
            premier?
        }
    };
    let (a, b) = (origine(&d.texte, p), origine(&d.texte, p + n));
    let debut = d.texte[..a].char_indices().rev().take(45).last().map_or(a, |x| x.0);
    let fin = d.texte[b..].char_indices().nth(90).map_or(d.texte.len(), |x| b + x.0);
    // Sans couper le premier mot.
    let debut = if debut == 0 { 0 } else { d.texte[debut..a].find(' ').map_or(debut, |x| debut + x + 1) };
    Some(Trouve { chemin: d.chemin.split('/').map(str::to_string).collect(), avant: format!("{}{}", if debut > 0 { "…" } else { "" }, &d.texte[debut..a]), trouve: d.texte[a..b].into(), apres: format!("{}{}", &d.texte[b..fin], if fin < d.texte.len() { "…" } else { "" }), rang: (exact.is_some(), d.date) })
}

pub fn chercher(racine: &Path, index: &Path, q: &str, limite: usize) -> Vec<Trouve> {
    let q = plier(q.trim());
    let mots: Vec<&str> = q.split_whitespace().collect();
    if q.chars().count() < 3 { return Vec::new(); }
    let Some(l) = ouvrir(index) else { return Vec::new() };
    let mut r = Vec::new();
    // Par paquets, sur plusieurs cœurs : 48 Mo restent sous le dixième de seconde.
    let (tx, rx) = std::sync::mpsc::sync_channel::<Vec<Doc>>(4);
    let rx = std::sync::Mutex::new(rx);
    std::thread::scope(|s| {
        let n = std::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 4));
        let fils: Vec<_> = (0..n).map(|_| s.spawn(|| {
            let mut v = Vec::new();
            loop {
                let Ok(p) = rx.lock().unwrap_or_else(|e| e.into_inner()).recv() else { return v };
                v.extend(p.iter().filter_map(|d| examiner(d, &q, &mots)));
            }
        })).collect();
        let (mut paquet, mut poids) = (Vec::new(), 0);
        for d in l { poids += d.texte.len(); paquet.push(d); if poids > 1 << 20 { let _ = tx.send(std::mem::take(&mut paquet)); poids = 0; } }
        let _ = tx.send(paquet);
        drop(tx);
        for f in fils { r.extend(f.join().unwrap_or_default()); }
    });
    r.sort_by(|a, b| b.rang.cmp(&a.rang).then_with(|| a.chemin.cmp(&b.chemin)));
    // Supprimé ou déplacé depuis la dernière mise à jour.
    r.into_iter().filter(|t| racine.join(t.chemin.join("/")).is_file()).take(limite).collect()
}

// ---------------------------------------------------------------- Commandes

fn lieux(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    use tauri::Manager;
    Ok((app.path().home_dir().map_err(|e| e.to_string())?, app.path().app_cache_dir().map_err(|e| e.to_string())?.join("contenu.txt")))
}
static EN_COURS: std::sync::Mutex<()> = std::sync::Mutex::new(());
static ARRET: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Tient la copie à jour ; sans effet si une mise à jour est déjà en cours. `actif` faux : tout est effacé.
#[tauri::command]
pub async fn contenu_indexer(app: tauri::AppHandle, actif: bool) -> Result<usize, String> {
    use std::sync::atomic::Ordering::Relaxed;
    ARRET.store(!actif, Relaxed);
    tauri::async_runtime::spawn_blocking(move || {
        let (racine, index) = lieux(&app)?;
        if !actif {
            let _g = EN_COURS.lock();
            return match std::fs::remove_file(&index) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(crate::files_cmd::io_text(&e)), _ => Ok(0) };
        }
        let Ok(_g) = EN_COURS.try_lock() else { return Ok(0) };
        indexer(&racine, &index, &|| ARRET.load(Relaxed))
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn contenu_chercher(app: tauri::AppHandle, q: String, limite: usize) -> Result<Vec<Trouve>, String> {
    tauri::async_runtime::spawn_blocking(move || { let (racine, index) = lieux(&app)?; Ok(chercher(&racine, &index, &q, limite.min(50))) }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn zip_de(p: &Path, l: &[(&str, &str)]) {
        let mut z = zip::ZipWriter::new(fs::File::create(p).unwrap());
        for (n, t) in l { z.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap(); z.write_all(t.as_bytes()).unwrap(); }
        z.finish().unwrap();
    }

    #[test]
    fn plie_et_retrouve_la_place() {
        assert_eq!(plier("Été À l’ÉCOLE, Œuvre"), "ete a l'ecole, oeuvre");
        assert_eq!(plier("e\u{301}te\u{301}"), "ete");
        let t = "Déjà vu à Orléans";
        let p = plier(t).find("orleans").unwrap();
        assert_eq!(&t[origine(t, p)..], "Orléans");
    }

    #[test]
    fn lit_les_formats() {
        assert_eq!(tasser(&sans_balises("<w:p><w:r><w:t>Bon</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>jour</w:t></w:r></w:p><w:p><w:r><w:t>l&#233;gumes &amp; fruits</w:t></w:r></w:p>")), "Bonjour légumes & fruits");
        assert_eq!(tasser(&sans_balises("<style>p{color:red}</style><p>Salut</p><script>if(a<b)x()</script>toi")), "Salut toi");
        assert_eq!(decoder(b"\xe9t\xe9").unwrap(), "été");
        assert_eq!(decoder(b"\xff\xfeA\0\xe9\0").unwrap(), "Aé");
        assert!(decoder(b"PNG\0\0").is_none());
        assert_eq!(genre("Rapport.PDF").unwrap().0, Genre::Pdf);
        assert!(genre("photo.jpg").is_none() && genre("LISEZMOI").is_none());
    }

    #[test]
    fn indexe_cherche_et_suit_les_changements() {
        let d = tempfile::tempdir().unwrap();
        let (h, i) = (d.path().join("home"), d.path().join("cache/contenu.txt"));
        fs::create_dir_all(h.join("Documents/Factures")).unwrap();
        fs::create_dir_all(h.join(".secret")).unwrap();
        fs::write(h.join("Documents/a.txt"), "La facture d’électricité\n\nde février est réglée.").unwrap();
        fs::write(h.join(".secret/b.txt"), "électricité").unwrap();
        zip_de(&h.join("Documents/Factures/c.odt"), &[("content.xml", "<text:p>Réglée en février : facture de gaz</text:p>")]);
        zip_de(&h.join("Documents/d.docx"), &[("word/document.xml", "<w:p><w:t>Recette de crêpes</w:t></w:p>")]);
        #[cfg(unix)]
        std::os::unix::fs::symlink("/etc", h.join("lien")).unwrap();
        let non = || false;
        assert_eq!(indexer(&h, &i, &non).unwrap(), 3);
        assert_eq!(indexer(&h, &i, &non).unwrap(), 0);
        let r = chercher(&h, &i, "ELECTRICITE", 10);
        assert_eq!(r.len(), 1);
        assert_eq!((r[0].avant.as_str(), r[0].trouve.as_str(), r[0].apres.as_str()), ("La facture d’", "électricité", " de février est réglée."));
        assert_eq!(chercher(&h, &i, "facture fevrier", 10).len(), 2);
        // L'expression exacte d'abord ; un mot peut être dans le nom du dossier.
        assert_eq!(chercher(&h, &i, "facture de gaz", 10)[0].chemin.last().unwrap(), "c.odt");
        assert_eq!(chercher(&h, &i, "factures gaz", 10).len(), 1);
        assert!(chercher(&h, &i, "ga", 10).is_empty());
        fs::write(h.join("Documents/a.txt"), "Rien à voir").unwrap();
        fs::remove_file(h.join("Documents/d.docx")).unwrap();
        assert!(chercher(&h, &i, "crepes", 10).is_empty());
        assert_eq!(indexer(&h, &i, &non).unwrap(), 1);
        assert!(chercher(&h, &i, "electricite", 10).is_empty());
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(&i).unwrap().permissions()) & 0o777, 0o600);
    }

    /// Vitesse sur 48 Mo de texte : `cargo test --release --lib -- --ignored vitesse_contenu --nocapture`.
    #[test]
    #[ignore = "mesure"]
    fn vitesse_contenu() {
        let d = tempfile::tempdir().unwrap();
        let i = d.path().join("i");
        let mut w = BufWriter::new(fs::File::create(&i).unwrap());
        w.write_all(MAGIE).unwrap();
        for k in 0..240 { ecrire(&mut w, &Doc { chemin: format!("{k}.txt"), date: k, taille: 1, texte: "Le cœur a ses raisons que la raison ne connaît point. ".repeat(3600) }).unwrap(); }
        w.flush().unwrap();
        let t = std::time::Instant::now();
        assert!(chercher(d.path(), &i, "introuvable", 10).is_empty());
        println!("{:?}", t.elapsed());
    }
}
