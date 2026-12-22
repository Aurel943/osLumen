//! Numérisation (Linux, SANE) : scanners branchés ou du réseau (sane-airscan), pages en PNG.

use crate::ctl_cmd::ok_for;
use serde::Serialize;
use std::io::Read;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Scanner { pub id: String, pub name: String }
/// Réglages proposés par un scanner ; les valeurs sont celles de l'appareil.
#[derive(Serialize, Debug, PartialEq, Default)]
pub struct Reglages { pub modes: Vec<String>, pub sources: Vec<String>, pub resolutions: Vec<u32> }

/// Lignes de « scanimage -f "%d|%v|%m%n" ».
pub fn lire_liste(s: &str) -> Vec<Scanner> {
    s.lines().filter_map(|l| {
        let mut c = l.splitn(3, '|');
        let (id, marque, modele) = (c.next()?, c.next()?.trim(), c.next()?.trim());
        if id.is_empty() { return None; }
        let m = modele.replace('_', " ");
        Some(Scanner { id: id.into(), name: if marque.is_empty() || m.to_lowercase().starts_with(&marque.to_lowercase()) || marque.eq_ignore_ascii_case("eSCL") || marque.eq_ignore_ascii_case("WSD") { m } else { format!("{marque} {m}") } })
    }).collect()
}
/// Options de « scanimage -A » : « --mode Color|Gray [Color] », « --resolution 75|150|300dpi [150] » ou « 1..1200dpi ».
pub fn lire_reglages(s: &str) -> Reglages {
    let choix = |k: &str| s.lines().find_map(|l| l.trim().strip_prefix(k)?.strip_prefix(' ')).filter(|v| !v.contains("[inactive]")).map(|v| v.rsplit_once(" [").map_or(v, |x| x.0).trim().to_string());
    let mots = |k: &str| choix(k).map(|v| v.split('|').map(str::to_string).filter(|x| !x.is_empty()).collect()).unwrap_or_default();
    let r = choix("--resolution").unwrap_or_default().replace("dpi", "");
    const USUELLES: [u32; 5] = [75, 150, 300, 600, 1200];
    let resolutions = match r.split_once("..") {
        Some((a, b)) => {
            let n = |x: &str| x.split(|c: char| !c.is_ascii_digit()).next().and_then(|x| x.parse::<u32>().ok()).unwrap_or(0);
            USUELLES.into_iter().filter(|x| (n(a)..=n(b)).contains(x)).collect()
        }
        None => r.split('|').filter_map(|x| x.trim().parse().ok()).collect(),
    };
    Reglages { modes: mots("--mode"), sources: mots("--source"), resolutions }
}

fn expliquer(e: &str) -> String {
    let m = e.to_lowercase();
    if m.contains("scanimage :") || m.contains("no such file") { "numérisation indisponible (paquet sane-utils manquant)".into() }
    else if m.contains("device busy") { "le scanner est occupé : réessayez dans un instant".into() }
    else if m.contains("out of documents") || m.contains("feeder") { "plus de feuille dans le chargeur".into() }
    else if m.contains("cover") { "le capot du scanner est ouvert".into() }
    else if m.contains("jam") { "bourrage papier dans le scanner".into() }
    else if m.contains("i/o") || m.contains("invalid argument") || m.contains("open of device") { "le scanner ne répond pas : vérifiez qu’il est allumé et relié".into() }
    else { e.lines().last().unwrap_or("échec").trim().trim_start_matches("scanimage: ").to_string() }
}

/// Numérisation en cours, pour pouvoir l'arrêter.
static EN_COURS: Mutex<Option<Child>> = Mutex::new(None);

fn dossier(app: &tauri::AppHandle) -> Result<PathBuf, String> { Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("numerisation")) }
fn hors_option(s: &str) -> Result<&str, String> { if s.starts_with('-') || s.contains(['\n', '\0']) { Err("réglage refusé".into()) } else { Ok(s) } }

fn numeriser(d: &std::path::Path, id: &str, args: &[String], chargeur: bool, avancer: impl Fn(u32)) -> Result<Vec<PathBuf>, String> {
    let _ = std::fs::remove_dir_all(d);
    std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    let mut c = Command::new("scanimage");
    c.args(["-d", id, "--format=png", "-p"]).args(args);
    // Chargeur : une page après l'autre, jusqu'à ce qu'il soit vide.
    if chargeur { c.arg(format!("--batch={}/page-%03d.png", d.display())).arg("--batch-count=100"); } else { c.arg("-o").arg(d.join("page-001.png")); }
    let mut enfant = c.env("LC_ALL", "C.UTF-8").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|e| expliquer(&format!("scanimage : {e}")))?;
    let mut sortie = enfant.stderr.take().ok_or("scanner illisible")?;
    { let mut g = EN_COURS.lock().unwrap_or_else(|e| e.into_inner()); if g.is_some() { let _ = enfant.kill(); let _ = enfant.wait(); return Err("une numérisation est déjà en cours".into()); } *g = Some(enfant); }
    // « Progress: 12.3% » séparés par des retours chariot, puis d'éventuelles erreurs.
    let (mut texte, mut b, mut ligne) = (String::new(), [0u8; 512], String::new());
    while let Ok(n) = sortie.read(&mut b) {
        if n == 0 { break; }
        for ch in String::from_utf8_lossy(&b[..n]).chars() {
            if ch != '\r' && ch != '\n' { ligne.push(ch); continue; }
            match ligne.trim().strip_prefix("Progress: ").and_then(|x| x.trim_end_matches('%').parse::<f32>().ok()) { Some(p) => avancer(p as u32), None => if texte.len() < 10_000 && !ligne.trim().is_empty() { texte += ligne.trim(); texte.push('\n') } }
            ligne.clear();
        }
    }
    texte += ligne.trim();
    let fin = EN_COURS.lock().unwrap_or_else(|e| e.into_inner()).take().and_then(|mut e| e.wait().ok());
    let mut l: Vec<PathBuf> = std::fs::read_dir(d).map_err(|e| e.to_string())?.flatten().map(|e| e.path()).filter(|p| p.metadata().is_ok_and(|m| m.len() > 0)).collect();
    l.sort();
    use std::os::unix::process::ExitStatusExt;
    if fin.is_some_and(|f| f.signal().is_some()) { return Err("numérisation arrêtée".into()); }
    // Un chargeur vide finit toujours par une erreur : les pages déjà faites comptent.
    if l.is_empty() || (!chargeur && !fin.is_some_and(|f| f.success())) { return Err(expliquer(&texte)); }
    Ok(l)
}

/// Scanners trouvés (jusqu'à une vingtaine de secondes : le réseau est interrogé).
#[tauri::command]
pub async fn scan_list() -> Result<Vec<Scanner>, String> {
    tauri::async_runtime::spawn_blocking(|| ok_for("scanimage", &["-f", "%d|%v|%m%n"], 40).map(|s| lire_liste(&s)).or_else(|e| if e.contains("scanimage :") { Err(expliquer(&e)) } else { Ok(vec![]) })).await.map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn scan_options(id: String) -> Result<Reglages, String> {
    hors_option(&id)?;
    tauri::async_runtime::spawn_blocking(move || ok_for("scanimage", &["-d", &id, "-A"], 30).map(|s| lire_reglages(&s)).map_err(|e| expliquer(&e))).await.map_err(|e| e.to_string())?
}
/// Numérise ; renvoie le nombre de pages, à lire avec `scan_page`. L'avancement est annoncé par l'événement « scan ».
#[tauri::command]
pub async fn scan_run(app: tauri::AppHandle, id: String, mode: String, source: String, resolution: u32) -> Result<usize, String> {
    hors_option(&id)?; hors_option(&mode)?; hors_option(&source)?;
    if resolution > 4800 { return Err("réglage refusé".into()); }
    let mut a = vec![];
    if !mode.is_empty() { a.push(format!("--mode={mode}")); }
    if !source.is_empty() { a.push(format!("--source={source}")); }
    if resolution > 0 { a.push(format!("--resolution={resolution}")); }
    let chargeur = { let s = source.to_lowercase(); s.contains("adf") || s.contains("feeder") || s.contains("duplex") };
    let d = dossier(&app)?;
    tauri::async_runtime::spawn_blocking(move || numeriser(&d, &id, &a, chargeur, |p| { let _ = app.emit_to("main", "scan", p); }).map(|l| l.len())).await.map_err(|e| e.to_string())?
}
/// Page numérisée (PNG), puis effacée du dossier de travail : l'interface la garde jusqu'à l'enregistrement.
#[tauri::command]
pub async fn scan_page(app: tauri::AppHandle, n: u32) -> Result<tauri::ipc::Response, String> {
    let p = dossier(&app)?.join(format!("page-{n:03}.png"));
    let b = std::fs::read(&p).map_err(|_| "page introuvable".to_string())?;
    let _ = std::fs::remove_file(&p);
    Ok(tauri::ipc::Response::new(b))
}
#[tauri::command]
pub fn scan_stop() { if let Some(e) = EN_COURS.lock().unwrap_or_else(|e| e.into_inner()).as_mut() { let _ = e.kill(); } }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scanners() {
        let l = lire_liste("airscan:e0:HP DeskJet 2700|eSCL|HP DeskJet 2700\nepson2:libusb:001:004|Epson|GT-X820\ngenesys:x|Canon|Canon_LiDE 210\n");
        assert_eq!(l.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["HP DeskJet 2700", "Epson GT-X820", "Canon LiDE 210"]);
    }
    #[test]
    fn reglages() {
        let r = lire_reglages("  Scan Mode:\n    --mode Gray|Color [Gray]\n    --resolution 75|150|300dpi [150]\n    --source Flatbed|ADF Duplex [Flatbed]\n");
        assert_eq!(r, Reglages { modes: vec!["Gray".into(), "Color".into()], sources: vec!["Flatbed".into(), "ADF Duplex".into()], resolutions: vec![75, 150, 300] });
        assert_eq!(lire_reglages("    --resolution 100..700dpi (in steps of 1) [150]\n    --source Flatbed [inactive]\n"), Reglages { resolutions: vec![150, 300, 600], ..Default::default() });
    }
    /// Scanner d'essai de SANE : SANE_CONFIG_DIR (dll.conf contenant « test ») puis cargo test --lib -- --ignored vrai_scanner
    #[test]
    #[ignore]
    fn vrai_scanner() {
        let l = lire_liste(&ok_for("scanimage", &["-f", "%d|%v|%m%n"], 40).unwrap());
        println!("{l:?}");
        let r = lire_reglages(&ok_for("scanimage", &["-d", &l[0].id, "-A"], 30).unwrap());
        println!("{r:?}");
        assert!(r.modes.contains(&"Color".to_string()) && r.resolutions.contains(&300) && r.sources.len() == 2);
        let d = tempfile::tempdir().unwrap();
        let vu = std::cell::Cell::new(0);
        let p = numeriser(d.path(), &l[0].id, &["--mode=Color".into(), "--resolution=75".into()], false, |p| vu.set(p.max(vu.get()))).unwrap();
        assert_eq!(p.len(), 1);
        assert!(std::fs::read(&p[0]).unwrap().starts_with(b"\x89PNG") && vu.get() > 50);
        let p = numeriser(d.path(), &l[0].id, &["--source=Automatic Document Feeder".into(), "--resolution=30".into()], true, |_| {}).unwrap();
        assert_eq!(p.len(), 10, "chargeur vide après 10 pages");
        assert!(numeriser(d.path(), "absent:0", &[], false, |_| {}).is_err());
    }
}
