//! Caméra et dictaphone (Linux) : GStreamer, comme l'enregistrement de l'écran. La vue web de Lumen OS ne reçoit pas la
//! caméra : elle vient chercher ici les images une à une (JPEG), ce qui règle aussi le débit sur ce qu'elle peut afficher.
//! Au verrouillage, caméra et micro sont coupés et le fichier en cours est terminé proprement.

use serde::Serialize;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Camera { /** « /dev/video0 ». */ pub id: String, pub nom: String }

/// Une caméra a souvent deux fichiers : celui des images porte l'index 0, l'autre ne donne que des mesures.
pub fn lister(racine: &std::path::Path) -> Vec<Camera> {
    let lu = |p: std::path::PathBuf| std::fs::read_to_string(p).unwrap_or_default().trim().to_string();
    let mut v: Vec<(u32, Camera)> = std::fs::read_dir(racine).into_iter().flatten().flatten().filter_map(|e| {
        let n: u32 = e.file_name().to_str()?.strip_prefix("video")?.parse().ok()?;
        if lu(e.path().join("index")) != "0" { return None; }
        let nom = lu(e.path().join("name"));
        // « Integrated Camera: Integrated C » : le nom est répété.
        let nom = nom.split(": ").next().unwrap_or_default().to_string();
        Some((n, Camera { id: format!("/dev/video{n}"), nom: if nom.is_empty() { format!("Caméra {}", n + 1) } else { nom } }))
    }).collect();
    v.sort_by_key(|x| x.0);
    v.into_iter().map(|x| x.1).collect()
}

/// Formats essayés l'un après l'autre : JPEG de la caméra (seul moyen d'avoir la HD en USB 2), puis images brutes.
const FORMATS: [&str; 4] = [
    "image/jpeg,width=1280,height=720 ! jpegdec",
    "image/jpeg ! jpegdec",
    "video/x-raw,width=1280,height=720,framerate=[15/1,60/1]",
    "video/x-raw",
];
const FILE: &str = "queue max-size-time=0 max-size-bytes=0 max-size-buffers=0";
const VOIX: &str = "pulsesrc device=@DEFAULT_SOURCE@ client-name=LumenOS ! audio/x-raw,rate=48000 ! audioconvert ! audioresample";

/// Arguments de gst-launch : aperçu en JPEG sur la sortie, et film WebM si `fichier` est donné.
fn chaine(source: &str, format: &str, film: Option<(&str, bool)>, coeurs: usize) -> Vec<String> {
    let mots = |s: &str| s.split(' ').filter(|x| !x.is_empty()).map(str::to_string).collect::<Vec<_>>();
    let mut a = mots(&format!("-e -q {source} ! {format} ! videoconvert ! video/x-raw,format=I420 ! tee name=t"));
    a.extend(mots("t. ! queue max-size-buffers=2 leaky=downstream ! jpegenc quality=88 ! fdsink fd=1 sync=false"));
    if let Some((f, son)) = film {
        a.extend(mots(&format!("t. ! queue max-size-buffers=8 leaky=downstream ! vp8enc deadline=1 cpu-used=8 threads={} end-usage=vbr target-bitrate=3500000 keyframe-max-dist=60 ! {FILE} ! m.", coeurs.clamp(1, 8))));
        if son { a.extend(mots(&format!("{VOIX} ! opusenc bitrate=96000 ! {FILE} ! m."))); }
        a.extend(mots("webmmux name=m ! filesink"));
        a.push(format!("location={f}"));
    }
    a
}
/// Micro écouté sans rien enregistrer : seul son volume est mesuré.
fn ecoute(source: &str) -> Vec<String> { format!("-e -m {source} ! audio/x-raw,channels=1 ! level interval=100000000 ! fakesink").split(' ').map(str::to_string).collect() }
fn dictee(source: &str, fichier: &str) -> Vec<String> {
    let mut a: Vec<String> = format!("-e -m {source} ! audio/x-raw,channels=1 ! level interval=100000000 ! opusenc bitrate=64000 ! oggmux ! filesink").split(' ').map(str::to_string).collect();
    a.push(format!("location={fichier}"));
    a
}

/// Sépare les images JPEG d'un flux : renvoie la dernière complète et garde la suite dans `reste`.
pub fn derniere(reste: &mut Vec<u8>) -> Option<Vec<u8>> {
    let (mut fin, mut avant) = (None, None);
    let mut i = 0;
    while i + 1 < reste.len() { if reste[i] == 0xff && reste[i + 1] == 0xd9 { avant = fin; fin = Some(i + 2); i += 2; } else { i += 1; } }
    let f = fin?;
    let suite = reste.split_off(f);
    let image = std::mem::replace(reste, suite).split_off(avant.unwrap_or(0));
    image.starts_with(&[0xff, 0xd8]).then_some(image)
}
/// Volume du micro (dB) dans un message de « level », de 0 (silence) à 1 (très fort).
pub fn niveau(l: &str) -> Option<f64> {
    if !l.contains("level") { return None; }
    let v = &l[l.find("rms=")? + 4..];
    let v = &v[v.find(['{', '<'])? + 1..];
    let db: f64 = v.trim_start().split(|c: char| !(c.is_ascii_digit() || "-.e+inf".contains(c))).next()?.parse().ok()?;
    Some(((db + 55.) / 55.).clamp(0., 1.))
}
fn raison(t: &str) -> String {
    let b = t.to_lowercase();
    if b.contains("no space left") { "le disque est plein" }
    else if b.contains("busy") { "une autre appli utilise déjà la caméra" }
    else if b.contains("pulse") { "aucun micro disponible" }
    else if b.contains("permission") { "accès à la caméra refusé par le système" }
    else if b.contains("no element") { "il manque un composant de GStreamer" }
    else if b.contains("no such file") || b.contains("cannot identify device") { "caméra débranchée" }
    else { "la caméra ou le micro ne répond pas" }.into()
}

#[cfg(target_os = "linux")]
mod linux {
    use super::*;
    use std::io::{BufRead, Read};
    use std::process::{Child, Command, Stdio};
    use std::sync::{Arc, Condvar, Mutex};
    use std::time::{Duration, Instant};

    /// Dernière image reçue et son numéro ; volume du micro ; raison de l'arrêt.
    #[derive(Default)]
    struct Etat { n: u64, image: Arc<Vec<u8>>, niveau: f64, fini: Option<String> }
    type Partage = Arc<(Mutex<Etat>, Condvar)>;
    struct Marche { enfant: Child, etat: Partage }

    static CAMERA: Mutex<Option<Marche>> = Mutex::new(None);
    static MICRO: Mutex<Option<Marche>> = Mutex::new(None);
    fn pris<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> { m.lock().unwrap_or_else(|e| e.into_inner()) }

    fn lancer(args: &[String], images: bool) -> Result<Marche, String> {
        use std::os::unix::process::CommandExt;
        let etat: Partage = Default::default();
        let (tx, rx) = std::sync::mpsc::channel();
        let (args, e) = (args.to_vec(), etat.clone());
        // Un fil à lui seul : si Lumen OS disparaît, le système interrompt GStreamer, qui termine son fichier.
        std::thread::spawn(move || {
            let mut c = Command::new("gst-launch-1.0");
            c.args(&args).env("LC_ALL", "C").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
            unsafe { c.pre_exec(|| { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGINT); Ok(()) }); }
            let mut enfant = match c.spawn() { Ok(x) => x, Err(x) => { let _ = tx.send(Err(if x.kind() == std::io::ErrorKind::NotFound { "GStreamer n’est pas installé".to_string() } else { x.to_string() })); return; } };
            let (mut sortie, mut erreurs) = (enfant.stdout.take().unwrap(), enfant.stderr.take().unwrap());
            let _ = tx.send(Ok(enfant));
            let lu = std::thread::spawn(move || { let mut t = String::new(); let _ = erreurs.read_to_string(&mut t); t });
            if images {
                let (mut reste, mut bloc) = (Vec::new(), vec![0u8; 256 * 1024]);
                while let Ok(n) = sortie.read(&mut bloc) {
                    if n == 0 { break; }
                    reste.extend_from_slice(&bloc[..n]);
                    if let Some(i) = derniere(&mut reste) { let mut g = pris(&e.0); g.n += 1; g.image = Arc::new(i); e.1.notify_all(); }
                    if reste.len() > 20_000_000 { reste.clear(); }
                }
            } else {
                for l in std::io::BufReader::new(sortie).split(b'\n').map_while(Result::ok) {
                    if let Some(v) = niveau(&String::from_utf8_lossy(&l)) { let mut g = pris(&e.0); g.n += 1; g.niveau = v; e.1.notify_all(); }
                }
            }
            let t = lu.join().unwrap_or_default();
            pris(&e.0).fini = Some(raison(&t)); e.1.notify_all();
        });
        Ok(Marche { enfant: rx.recv().map_err(|e| e.to_string())??, etat })
    }
    impl Marche {
        /// Attend une donnée plus récente que `n`.
        fn attendre(etat: &Partage, n: u64, ms: u64) -> Result<(u64, Arc<Vec<u8>>, f64), String> {
            let g = pris(&etat.0);
            let (g, _) = etat.1.wait_timeout_while(g, Duration::from_millis(ms), |e| e.n <= n && e.fini.is_none()).unwrap_or_else(|e| e.into_inner());
            if g.n > n { return Ok((g.n, g.image.clone(), g.niveau)); }
            Err(g.fini.clone().unwrap_or_else(|| "la caméra ne donne pas d’image".into()))
        }
        /// Demande la fin, et laisse le temps de terminer le fichier.
        fn arreter(mut self) {
            unsafe { libc::kill(self.enfant.id() as i32, libc::SIGINT); }
            let fin = Instant::now() + Duration::from_secs(8);
            while Instant::now() < fin { if !matches!(self.enfant.try_wait(), Ok(None)) { return; } std::thread::sleep(Duration::from_millis(30)); }
            let _ = self.enfant.kill(); let _ = self.enfant.wait();
        }
    }

    pub fn camera_arret() { if let Some(m) = pris(&CAMERA).take() { m.arreter(); } }
    pub fn micro_arret() -> bool { pris(&MICRO).take().map(Marche::arreter).is_some() }
    /// Démarre la caméra, avec ou sans film ; essaie les formats jusqu'à recevoir une image.
    pub fn camera(source: &str, film: Option<(&str, bool)>) -> Result<(), String> {
        let mut g = pris(&CAMERA);
        if let Some(m) = g.take() { m.arreter(); }
        let coeurs = std::thread::available_parallelism().map_or(2, |n| n.get());
        let mut pourquoi = String::new();
        for f in FORMATS {
            let m = lancer(&chaine(source, f, film, coeurs), true)?;
            match Marche::attendre(&m.etat, 0, 6000) {
                Ok(_) => { *g = Some(m); return Ok(()); }
                Err(e) => { m.arreter(); if let Some((f, _)) = film { let _ = std::fs::remove_file(f); } pourquoi = e; }
            }
            if ["utilise", "refusé", "débranchée", "composant", "micro disponible"].iter().any(|x| pourquoi.contains(x)) { break; }
        }
        Err(pourquoi)
    }
    fn etat(m: &Mutex<Option<Marche>>) -> Result<Partage, String> { pris(m).as_ref().map(|m| m.etat.clone()).ok_or_else(|| "arret".to_string()) }
    pub fn image(n: u64) -> Result<Vec<u8>, String> {
        let (n, i, _) = Marche::attendre(&etat(&CAMERA)?, n, 4000)?;
        Ok([&n.to_le_bytes()[..], &i].concat())
    }
    /// Ouvre le micro ; sans `fichier`, il est seulement écouté.
    pub fn micro(source: &str, fichier: Option<&str>) -> Result<(), String> {
        let mut g = pris(&MICRO);
        if g.is_some() { return Err("le micro sert déjà dans Lumen OS".into()); }
        let m = lancer(&fichier.map_or_else(|| ecoute(source), |f| dictee(source, f)), false)?;
        if let Err(e) = Marche::attendre(&m.etat, 0, 5000) { m.arreter(); if let Some(f) = fichier { let _ = std::fs::remove_file(f); } return Err(if e.contains("caméra") { "aucun micro disponible".into() } else { e }); }
        *g = Some(m);
        Ok(())
    }
    pub fn micro_niveau() -> Result<f64, String> { let e = etat(&MICRO)?; let g = pris(&e.0); match &g.fini { Some(r) => Err(r.clone()), None => Ok(g.niveau) } }
}

#[cfg(target_os = "linux")]
async fn a_part<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> { tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())? }
#[cfg(target_os = "linux")]
fn permis() -> Result<(), String> { if crate::lock_cmd::verrouille() { Err("l’écran est verrouillé".into()) } else { Ok(()) } }
/// Fichier à créer dans un dossier de l'utilisateur ; jamais un fichier qui existe.
#[cfg(target_os = "linux")]
fn nouveau(app: &tauri::AppHandle, path: &str, ext: &str) -> Result<String, String> {
    let (dossier, nom) = path.rsplit_once('/').ok_or("nom refusé")?;
    if nom.starts_with('.') || nom.contains(['\0', '\\']) || !nom.to_lowercase().ends_with(ext) { return Err("nom refusé".into()); }
    let f = crate::files_cmd::resolve_dir(app, dossier)?.join(nom);
    if f.symlink_metadata().is_ok() { return Err("ce fichier existe déjà".into()); }
    f.to_str().map(str::to_string).ok_or_else(|| "nom refusé".into())
}

#[tauri::command]
pub async fn cameras() -> Vec<Camera> { lister(std::path::Path::new("/sys/class/video4linux")) }

/// Allume la caméra ; avec `film`, enregistre aussi une vidéo WebM (et le micro si `son`).
#[tauri::command]
pub async fn camera_debut(app: tauri::AppHandle, id: String, film: Option<String>, son: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        permis()?;
        if !cameras().await.iter().any(|c| c.id == id) { return Err("caméra débranchée".into()); }
        let f = film.map(|p| nouveau(&app, &p, ".webm")).transpose()?;
        a_part(move || linux::camera(&format!("v4l2src device={id}"), f.as_deref().map(|f| (f, son)))).await
    }
    #[cfg(not(target_os = "linux"))]
    { let _ = (app, id, film, son); Err("indisponible sur ce système".into()) }
}
/// Image plus récente que la numéro `n` : son numéro (u64) puis le JPEG. Erreur « arret » : caméra éteinte.
#[tauri::command]
pub async fn camera_image(n: u64) -> Result<tauri::ipc::Response, String> {
    #[cfg(target_os = "linux")]
    { a_part(move || linux::image(n)).await.map(tauri::ipc::Response::new) }
    #[cfg(not(target_os = "linux"))]
    { let _ = n; Err("indisponible sur ce système".into()) }
}
#[tauri::command]
pub async fn camera_fin() {
    #[cfg(target_os = "linux")]
    let _ = a_part(|| { linux::camera_arret(); Ok(()) }).await;
}
#[tauri::command]
pub async fn dictee_debut(app: tauri::AppHandle, path: String) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    { permis()?; let f = nouveau(&app, &path, ".ogg")?; a_part(move || linux::micro(VOIX, Some(&f))).await }
    #[cfg(not(target_os = "linux"))]
    { let _ = (app, path); Err("indisponible sur ce système".into()) }
}
/// Écoute le micro sans rien garder (« Tester mon ordinateur ») ; volume et fin par `dictee_niveau` et `dictee_fin`.
#[tauri::command]
pub async fn micro_essai() -> Result<(), String> {
    #[cfg(target_os = "linux")]
    { permis()?; a_part(|| linux::micro(VOIX, None)).await }
    #[cfg(not(target_os = "linux"))]
    Err("indisponible sur ce système".into())
}
/// Volume du micro (0 à 1) ; erreur si l'enregistrement s'est arrêté.
#[tauri::command]
pub async fn dictee_niveau() -> Result<f64, String> {
    #[cfg(target_os = "linux")]
    { linux::micro_niveau() }
    #[cfg(not(target_os = "linux"))]
    Err("indisponible sur ce système".into())
}
#[tauri::command]
pub async fn dictee_fin() -> bool {
    #[cfg(target_os = "linux")]
    { a_part(|| Ok(linux::micro_arret())).await.unwrap_or(false) }
    #[cfg(not(target_os = "linux"))]
    false
}
/// Écran verrouillé : plus rien n'est filmé ni écouté.
pub fn arreter() {
    #[cfg(target_os = "linux")]
    std::thread::spawn(|| { linux::camera_arret(); linux::micro_arret(); });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn separe_les_images() {
        let i = |n: u8| vec![0xff, 0xd8, n, 0xff, 0x00, n, 0xff, 0xd9];
        let mut r = [i(1), i(2), vec![0xff, 0xd8, 3]].concat();
        assert_eq!(derniere(&mut r), Some(i(2)));
        assert_eq!(r, [0xff, 0xd8, 3]);
        assert_eq!(derniere(&mut r), None);
        r.extend([0xff, 0xd9]);
        assert_eq!(derniere(&mut r), Some(vec![0xff, 0xd8, 3, 0xff, 0xd9]));
        assert!(r.is_empty());
    }
    #[test]
    fn volume_du_micro() {
        let l = |v: &str| format!("Got message #37 from element \"level0\" (element): level, endtime=(guint64)1, rms=(GValueArray)< {v} >, peak=(GValueArray)< -1 >;");
        assert_eq!(niveau(&l("-55")), Some(0.));
        assert!((niveau(&l("-27.5")).unwrap() - 0.5).abs() < 1e-9);
        assert_eq!(niveau(&l("-inf")), Some(0.));
        assert!((niveau("(element): level, rms=(double){ -11, -12 }").unwrap() - 0.8).abs() < 1e-9);
        assert_eq!(niveau("Got message #3 from element \"pipeline0\" (state-changed): x"), None);
    }
    #[test]
    fn cameras_du_systeme() {
        let d = tempfile::tempdir().unwrap();
        for (n, i, nom) in [("video2", "0", "Webcam HD"), ("video0", "0", "Integrated Camera: Integrated C"), ("video1", "1", "Integrated Camera: Integrated C"), ("v4l-subdev0", "0", "x")] {
            std::fs::create_dir(d.path().join(n)).unwrap();
            std::fs::write(d.path().join(n).join("index"), format!("{i}\n")).unwrap();
            std::fs::write(d.path().join(n).join("name"), format!("{nom}\n")).unwrap();
        }
        let l = lister(d.path());
        assert_eq!(l.iter().map(|c| (c.id.as_str(), c.nom.as_str())).collect::<Vec<_>>(), [("/dev/video0", "Integrated Camera"), ("/dev/video2", "Webcam HD")]);
    }
    /// Vraie chaîne GStreamer, avec une fausse caméra et un faux micro : cargo test --lib -- --ignored vraie_camera --nocapture
    #[cfg(target_os = "linux")]
    #[test]
    #[ignore = "demande GStreamer"]
    fn vraie_camera() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("un film.webm");
        // Une caméra sans JPEG : les deux premiers formats échouent, le troisième convient.
        linux::camera("videotestsrc is-live=true", Some((f.to_str().unwrap(), false))).unwrap();
        let mut n = 0;
        let t = std::time::Instant::now();
        for _ in 0..30 { let v = linux::image(n).unwrap(); let m = u64::from_le_bytes(v[..8].try_into().unwrap()); assert!(m > n && v[8..].starts_with(&[0xff, 0xd8])); n = m; }
        println!("30 images en {:?}", t.elapsed());
        linux::camera_arret();
        assert_eq!(linux::image(0).unwrap_err(), "arret");
        println!("film : {} octets", f.metadata().unwrap().len());
        assert!(f.metadata().unwrap().len() > 5000);
        let v = d.path().join("voix.ogg");
        linux::micro("audiotestsrc is-live=true volume=0.3 ! audioconvert", Some(v.to_str().unwrap())).unwrap();
        std::thread::sleep(std::time::Duration::from_secs(1));
        let x = linux::micro_niveau().unwrap();
        println!("volume {x}");
        assert!(x > 0.5 && x < 0.95);
        assert!(linux::micro_arret() && !linux::micro_arret());
        assert!(v.metadata().unwrap().len() > 2000);
        linux::micro("audiotestsrc is-live=true volume=0.3 ! audioconvert", None).unwrap();
        assert!(linux::micro("audiotestsrc is-live=true", None).is_err());
        std::thread::sleep(std::time::Duration::from_millis(500));
        assert!(linux::micro_niveau().unwrap() > 0.5 && linux::micro_arret());
        assert_eq!(std::fs::read_dir(d.path()).unwrap().count(), 2);
        println!("sans micro : {:?}", linux::micro(VOIX, Some(d.path().join("b.ogg").to_str().unwrap())));
    }
}
