//! Enregistrement vidéo de l'écran (session Lumen OS) : GStreamer, en WebM (VP8 et Opus), lisible par le Lecteur et
//! par tous les navigateurs. Le son est celui que joue l'ordinateur, celui du micro, ou les deux mélangés.
//! Un seul enregistrement à la fois ; il s'arrête au verrouillage, et si Lumen OS s'arrête, le fichier est terminé proprement.

use serde::Serialize;

#[derive(Serialize, Clone, Debug)]
pub struct Fini { taille: u64, /** Arrêté tout seul : raison. */ erreur: Option<String> }

/// Rectangle filmé : x, y, largeur, hauteur.
type Cadre = (i32, i32, u32, u32);

/// Taille de l'image : 1920 points au plus en largeur (au-delà, un ordinateur ordinaire ne suit pas), toujours paire.
fn taille(w: u32, h: u32) -> (u32, u32) {
    let (a, b) = if w > 1920 { (1920, (h as u64 * 1920 / w as u64) as u32) } else { (w, h) };
    ((a & !1).max(16), (b & !1).max(16))
}

fn arguments(c: Cadre, son: bool, micro: bool, coeurs: usize, fichier: &str) -> Vec<String> {
    let (l, h) = taille(c.2, c.3);
    let debit = (l as u64 * h as u64 * 25 * 7 / 100).clamp(600_000, 8_000_000);
    let mut a: Vec<String> = Vec::new();
    let mut add = |s: &str| a.extend(s.split(' ').filter(|x| !x.is_empty()).map(str::to_string));
    add("-e -q webmmux name=m !");
    // À part : le chemin contient des espaces.
    a.extend(["filesink".to_string(), format!("location={fichier}")]);
    let mut add = |s: &str| a.extend(s.split(' ').filter(|x| !x.is_empty()).map(str::to_string));
    add(&format!("ximagesrc use-damage=false show-pointer=true startx={} starty={} endx={} endy={}", c.0, c.1, c.0 + c.2 as i32 - 1, c.1 + c.3 as i32 - 1));
    add("! video/x-raw,framerate=25/1 ! queue max-size-buffers=8 leaky=downstream ! videoscale ! videoconvert");
    add(&format!("! video/x-raw,format=I420,width={l},height={h} ! vp8enc deadline=1 cpu-used=8 threads={} end-usage=vbr target-bitrate={debit} min-quantizer=4 max-quantizer=50 keyframe-max-dist=125 static-threshold=100", coeurs.clamp(1, 8)));
    add("! queue max-size-time=0 max-size-bytes=0 max-size-buffers=0 ! m.");
    const PRISE: &str = "! audio/x-raw,rate=48000,channels=2 ! audioconvert ! audioresample";
    const FIN: &str = "opusenc bitrate=128000 ! queue max-size-time=0 max-size-bytes=0 max-size-buffers=0 ! m.";
    let source = |n: &str| format!("pulsesrc device={n} client-name=LumenOS {PRISE}");
    match (son, micro) {
        (false, false) => {}
        (true, true) => {
            add(&format!("audiomixer name=a ! audio/x-raw,rate=48000,channels=2 ! {FIN}"));
            for s in ["@DEFAULT_MONITOR@", "@DEFAULT_SOURCE@"] { add(&format!("{} ! queue ! a.", source(s))); }
        }
        (s, _) => add(&format!("{} ! {FIN}", source(if s { "@DEFAULT_MONITOR@" } else { "@DEFAULT_SOURCE@" }))),
    }
    a
}

/// Raison d'un échec, dite simplement.
fn raison(t: &str) -> String {
    let b = t.to_lowercase();
    if b.contains("no space left") { "le disque est plein".into() }
    else if b.contains("pulse") { "le son n’est pas disponible : réessayez sans le son ni le micro".into() }
    else if b.contains("no element") { "il manque un composant de GStreamer".into() }
    else { t.lines().map(str::trim).find(|l| l.starts_with("ERROR") || l.starts_with("WARNING")).map(|l| l.to_string()).unwrap_or_else(|| "l’enregistrement s’est arrêté tout seul".into()) }
}

#[cfg(target_os = "linux")]
mod linux {
    use super::*;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::sync::{mpsc, Mutex};
    use std::time::Duration;

    struct Prise { pid: i32, fini: mpsc::Receiver<Fini> }
    static PRISE: Mutex<Option<Prise>> = Mutex::new(None);

    fn signal(pid: i32, s: i32) { unsafe { libc::kill(pid, s); } }

    /// Lance GStreamer. `seul` est appelé si l'enregistrement s'arrête sans qu'on l'ait demandé.
    pub fn debut(cadre: Cadre, son: bool, micro: bool, fichier: &Path, seul: impl FnOnce(Fini) + Send + 'static) -> Result<(), String> {
        use std::os::unix::process::CommandExt;
        let mut g = PRISE.lock().unwrap_or_else(|e| e.into_inner());
        if g.is_some() { return Err("un enregistrement est déjà en cours".into()); }
        if fichier.exists() { return Err("ce fichier existe déjà".into()); }
        let args = arguments(cadre, son, micro, std::thread::available_parallelism().map_or(2, |n| n.get()), fichier.to_str().ok_or("nom refusé")?);
        let (parti, attendre) = mpsc::channel::<Result<i32, String>>();
        let (tx, fini) = mpsc::channel::<Fini>();
        let f: PathBuf = fichier.to_path_buf();
        // Un fil à lui seul : le système interrompt GStreamer proprement si ce fil, donc Lumen OS, disparaît.
        std::thread::spawn(move || {
            let mut c = Command::new("gst-launch-1.0");
            c.args(&args).env("LC_ALL", "C").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
            unsafe { c.pre_exec(|| { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGINT); Ok(()) }); }
            let mut enfant = match c.spawn() { Ok(e) => e, Err(e) => { let _ = parti.send(Err(if e.kind() == std::io::ErrorKind::NotFound { "GStreamer n’est pas installé".into() } else { e.to_string() })); return; } };
            let _ = parti.send(Ok(enfant.id() as i32));
            let mut t = String::new();
            if let Some(e) = enfant.stderr.take() { use std::io::Read; let mut e = e; let _ = e.read_to_string(&mut t); }
            let ok = enfant.wait().is_ok_and(|s| s.success());
            let fini = Fini { taille: f.metadata().map_or(0, |m| m.len()), erreur: (!ok || t.contains("ERROR")).then(|| raison(&t)) };
            // Personne n'attend plus : l'arrêt est venu tout seul.
            let seule = PRISE.lock().unwrap_or_else(|e| e.into_inner()).take().is_some();
            if seule { seul(fini); } else { let _ = tx.send(fini); }
        });
        let pid = attendre.recv().map_err(|e| e.to_string())??;
        *g = Some(Prise { pid, fini });
        Ok(())
    }

    /// Termine le fichier ; None s'il n'y avait rien en cours.
    pub fn fin() -> Option<Fini> {
        let p = PRISE.lock().unwrap_or_else(|e| e.into_inner()).take()?;
        signal(p.pid, libc::SIGINT);
        Some(p.fini.recv_timeout(Duration::from_secs(15)).unwrap_or_else(|_| {
            signal(p.pid, libc::SIGKILL);
            Fini { taille: 0, erreur: Some("la fin du fichier n’a pas pu être écrite".into()) }
        }))
    }
    pub fn en_cours() -> bool { PRISE.lock().unwrap_or_else(|e| e.into_inner()).is_some() }
}

/// Démarre l'enregistrement de l'écran où se trouve Lumen OS. `path` : fichier .webm à créer, dans le dossier personnel.
#[tauri::command]
pub async fn enregistrer_debut(app: tauri::AppHandle, path: String, son: bool, micro: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        use tauri::{Emitter, Manager};
        if !crate::lock_cmd::in_session() { return Err("disponible dans la session Lumen OS".into()); }
        if crate::lock_cmd::verrouille() { return Err("l’écran est verrouillé".into()); }
        let (dossier, nom) = path.rsplit_once('/').ok_or("nom refusé")?;
        if nom.starts_with('.') || nom.contains(['\0', '\\']) || !nom.to_lowercase().ends_with(".webm") { return Err("nom refusé".into()); }
        let f = crate::files_cmd::resolve_dir(&app, dossier)?.join(nom);
        let m = app.get_webview_window("main").and_then(|w| w.current_monitor().ok().flatten()).ok_or("écran introuvable")?;
        let cadre = (m.position().x, m.position().y, m.size().width, m.size().height);
        tauri::async_runtime::spawn_blocking(move || {
            let a = app.clone();
            linux::debut(cadre, son, micro, &f, move |x| { let _ = a.emit("lumen:enregistrement", x); })?;
            // Une source absente se voit tout de suite.
            std::thread::sleep(std::time::Duration::from_millis(700));
            if linux::en_cours() { Ok(()) } else { let _ = std::fs::metadata(&f).ok().filter(|m| m.len() < 4096).map(|_| std::fs::remove_file(&f)); Err("arret".into()) }
        }).await.map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "linux"))]
    { let _ = (app, path, son, micro); Err("disponible dans la session Lumen OS".into()) }
}

/// Arrête l'enregistrement et termine le fichier.
#[tauri::command]
pub async fn enregistrer_fin() -> Option<Fini> {
    #[cfg(target_os = "linux")]
    { tauri::async_runtime::spawn_blocking(linux::fin).await.ok().flatten() }
    #[cfg(not(target_os = "linux"))]
    None
}

/// Écran verrouillé : plus rien n'est filmé ni écouté.
pub fn arreter(app: &tauri::AppHandle) {
    #[cfg(target_os = "linux")]
    {
        use tauri::Emitter;
        let app = app.clone();
        std::thread::spawn(move || if let Some(f) = linux::fin() { let _ = app.emit("lumen:enregistrement", f); });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn taille_paire_et_bornee() {
        assert_eq!(taille(1366, 768), (1366, 768));
        assert_eq!(taille(1367, 769), (1366, 768));
        assert_eq!(taille(3840, 2160), (1920, 1080));
        assert_eq!(taille(2560, 1600), (1920, 1200));
    }

    #[test]
    fn sources_du_son() {
        let a = |s, m| arguments((1920, 0, 1280, 800), s, m, 16, "/home/a/Mes vidéos/un film.webm");
        let v = a(false, false);
        assert!(v.contains(&"location=/home/a/Mes vidéos/un film.webm".to_string()) && v.contains(&"endx=3199".to_string()) && v.contains(&"threads=8".to_string()));
        assert!(!v.iter().any(|x| x.contains("pulsesrc")));
        assert_eq!(a(true, false).iter().filter(|x| *x == "device=@DEFAULT_MONITOR@").count(), 1);
        assert_eq!(a(false, true).iter().filter(|x| *x == "device=@DEFAULT_SOURCE@").count(), 1);
        assert_eq!(a(true, true).iter().filter(|x| *x == "pulsesrc").count(), 2);
        assert_eq!(raison("ERROR: from element pulsesrc0: Connection refused\nPulseSrc"), "le son n’est pas disponible : réessayez sans le son ni le micro");
    }

    /// Vrai enregistrement de 3 secondes : `DISPLAY=:77 SON=1 cargo test --lib -- --ignored vrai_enregistrement --nocapture`.
    #[cfg(target_os = "linux")]
    #[test]
    #[ignore = "demande un écran X"]
    fn vrai_enregistrement() {
        let d = tempfile::tempdir().unwrap();
        let (f, son) = (d.path().join("un essai.webm"), std::env::var_os("SON").is_some());
        linux::debut((0, 0, 1280, 800), son, son, &f, |x| panic!("arrêt : {x:?}")).unwrap();
        assert!(linux::debut((0, 0, 1280, 800), false, false, &f, |_| ()).is_err());
        std::thread::sleep(std::time::Duration::from_secs(3));
        let r = linux::fin().unwrap();
        println!("{r:?}");
        assert!(r.erreur.is_none() && r.taille > 5000);
        assert!(linux::fin().is_none());
        if let Some(p) = std::env::var_os("COPIE") { std::fs::copy(&f, p).unwrap(); }
    }
}
