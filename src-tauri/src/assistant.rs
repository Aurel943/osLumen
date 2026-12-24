//! Assistant hors ligne : un petit modèle de langue, téléchargé seulement si la personne le demande, qui tourne sur
//! l'ordinateur. Le programme qui le lit (`moteur/`, livré dans /usr/lib/lumen-os/moteur) est enfermé par bwrap : pas de
//! réseau, pas de documents, rien que le modèle en lecture. Il ne fait qu'écrire du texte ; c'est l'interface qui agit,
//! après accord. Il quitte la mémoire après cinq minutes sans question, et dès que l'écran se verrouille.
use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

struct Part { adresse: &'static str, sha256: &'static str, taille: u64 }
struct Modele { id: &'static str, nom: &'static str, avis: &'static str, /** Un gros modèle vient en plusieurs fichiers. */ parts: &'static [Part], /** Ce qui doit tenir en mémoire ; le reste se lit sur le disque au besoin. */ charge: u64, /** Mémoire conseillée, en Go. */ ram: u64, /** Remplacé par un plus récent : montré seulement s'il est déjà là. */ ancien: bool }
impl Modele { fn taille(&self) -> u64 { self.parts.iter().map(|p| p.taille).sum() } }
/** Une version précise de chaque fichier, vérifiée par son empreinte. Licence Apache 2.0. */
const MODELES: &[Modele] = &[
    Modele { id: "qwen3.5-4b", nom: "Qwen3.5 4B", avis: "Le plus rapide, pour la plupart des ordinateurs", charge: 2_740_937_888, ram: 8, ancien: false, parts: &[
        Part { adresse: "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf", sha256: "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4", taille: 2_740_937_888 }] },
    Modele { id: "qwen3.5-9b", nom: "Qwen3.5 9B", avis: "Comprend un peu mieux, répond plus lentement", charge: 5_680_522_464, ram: 12, ancien: false, parts: &[
        Part { adresse: "https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/Qwen3.5-9B-Q4_K_M.gguf", sha256: "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8", taille: 5_680_522_464 }] },
    Modele { id: "qwen4-35b", nom: "Qwen4 35B", avis: "La dernière génération, pour un ordinateur puissant", charge: 11_876_524_128, ram: 16, ancien: false, parts: &[
        Part { adresse: "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/3260a77d6f04ad2a5b227b1915b6a1d148140fad/UD-IQ2_XXS/Qwen4-35B-A3B-UD-IQ2_XXS-00001-of-00002.gguf", sha256: "a3279790ac5ed52479275f9d7877f473f98261620541184d51a46d4414e2cc3b", taille: 11_876_524_128 },
        Part { adresse: "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/3260a77d6f04ad2a5b227b1915b6a1d148140fad/UD-IQ2_XXS/Qwen4-35B-A3B-UD-IQ2_XXS-00002-of-00002.gguf", sha256: "419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4", taille: 11_520_258_240 }] },
    Modele { id: "qwen3-4b", nom: "Qwen3 4B", avis: "Ancienne version", charge: 2_497_281_312, ram: 8, ancien: true, parts: &[
        Part { adresse: "https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/22c9fc8a8c7700b76a1789366280a6a5a1ad1120/Qwen3-4B-Q4_K_M.gguf", sha256: "f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a", taille: 2_497_281_312 }] },
    Modele { id: "qwen3-1.7b", nom: "Qwen3 1.7B", avis: "Ancienne version, se trompe souvent", charge: 1_107_409_472, ram: 4, ancien: true, parts: &[
        Part { adresse: "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/d7f544eead698dbd1f15126ef60b45a1e1933222/Qwen3-1.7B-Q4_K_M.gguf", sha256: "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897", taille: 1_107_409_472 }] },
];
const DOSSIER: &str = "/usr/lib/lumen-os/moteur";
const REPOS: Duration = Duration::from_secs(300);

struct Enfant { child: Child, entree: ChildStdin, id: String, vu: Instant }
static MOTEUR: Mutex<Option<Enfant>> = Mutex::new(None);
/** Question en cours : ce qu'écrit encore une réponse abandonnée est ignoré. */
static TOUR: AtomicU64 = AtomicU64::new(0);
static ANNULE: AtomicBool = AtomicBool::new(false);
static TELECHARGE: AtomicBool = AtomicBool::new(false);

fn err(e: impl std::fmt::Display) -> String { e.to_string() }
fn dossier(a: &AppHandle) -> Result<PathBuf, String> { Ok(a.path().app_local_data_dir().map_err(err)?.join("modele")) }
fn trouve(id: &str) -> Result<&'static Modele, String> { MODELES.iter().find(|m| m.id == id).ok_or_else(|| "Modèle inconnu.".into()) }
/** Nom du fichier n (à partir de 0) ; llama.cpp retrouve les suivants d'après celui du premier. */
fn nom_part(m: &Modele, n: usize) -> String { if m.parts.len() == 1 { String::new() } else { format!("-{:05}-of-{:05}", n + 1, m.parts.len()) } }
fn fichier(d: &Path, m: &Modele, n: usize) -> PathBuf { d.join(format!("{}{}.gguf", m.id, nom_part(m, n))) }
fn partiel(d: &Path, m: &Modele, n: usize) -> PathBuf { d.join(format!("{}{}.partiel", m.id, nom_part(m, n))) }
fn present(d: &Path, m: &Modele) -> bool { (0..m.parts.len()).all(|n| fichier(d, m, n).is_file()) }
/** Octets déjà là, fichiers finis ou non. */
fn deja(d: &Path, m: &Modele) -> u64 { (0..m.parts.len()).map(|n| if fichier(d, m, n).is_file() { m.parts[n].taille } else { poids(&partiel(d, m, n)) }).sum() }
fn poids(p: &Path) -> u64 { std::fs::metadata(p).map_or(0, |m| m.len()) }

/** Dossier du moteur ; `LUMEN_MOTEUR` ne sert qu'aux essais, jamais dans le système livré. */
fn moteur() -> Option<PathBuf> {
    let d = if cfg!(debug_assertions) { std::env::var_os("LUMEN_MOTEUR").map(PathBuf::from) } else { None }.unwrap_or_else(|| DOSSIER.into());
    d.join("lumen-moteur").is_file().then_some(d)
}
/** Le moteur démarre-t-il ici ? Non sur un système plus ancien que celui de l'image, ou un processeur inconnu. */
fn demarre() -> bool {
    static VU: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *VU.get_or_init(|| moteur().is_some_and(|d| Command::new(d.join("lumen-moteur")).arg("--essai").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success())))
}
/** Commande qui enferme le moteur : le système en lecture, son dossier et le modèle ; ni réseau, ni dossier personnel. */
fn enferme(d: &Path, dossier: &Path, m: &Modele, fils: usize) -> Vec<String> {
    let mut v: Vec<String> = ["bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--clearenv", "--ro-bind", "/usr", "/usr", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64", "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--ro-bind-try", "/etc/ld.so.cache", "/etc/ld.so.cache", "--ro-bind"].map(String::from).into();
    let dedans = |n| format!("/modele{}.gguf", nom_part(m, n));
    v.extend([d.to_string_lossy().into(), "/moteur".into()]);
    for n in 0..m.parts.len() { v.extend(["--ro-bind".into(), fichier(dossier, m, n).to_string_lossy().into(), dedans(n)]); }
    v.extend(["/moteur/lumen-moteur".into(), dedans(0), fils.to_string()]);
    v
}
/** Cœurs employés : pas les fils jumeaux, qui n'aident pas, et un cœur laissé au bureau quand il y en a assez. */
fn fils(coeurs: usize) -> usize { if coeurs > 4 { (coeurs - 1).min(8) } else { coeurs.max(1) } }

#[derive(Serialize)]
pub struct EtatModele { id: &'static str, nom: &'static str, avis: &'static str, taille: u64, ram: u64, ancien: bool, present: bool, recu: u64 }
#[derive(Serialize)]
pub struct Etat { /** Moteur livré et bac à sable utilisable. */ possible: bool, raison: Option<&'static str>, modeles: Vec<EtatModele>, memoire: u64, libre: u64, telecharge: bool }

#[tauri::command]
pub async fn assistant_etat(app: AppHandle) -> Result<Etat, String> {
    let d = dossier(&app)?;
    let raison = if !cfg!(target_os = "linux") || moteur().is_none() { Some("Le moteur de l’assistant n’est pas installé ici : mettez Lumen OS à jour.") }
        else if !demarre() { Some("Le moteur de l’assistant ne fonctionne pas sur cet ordinateur : système ou processeur trop ancien.") }
        else if !crate::av_cmd::sandbox() { Some("L’assistant doit tourner dans un bac à sable (bubblewrap), qui n’est pas utilisable ici.") } else { None };
    let mut s = sysinfo::System::new().map_err(err)?; s.refresh_memory();
    Ok(Etat {
        possible: raison.is_none(), raison, memoire: s.total_memory(), libre: libre(&d), telecharge: TELECHARGE.load(Ordering::Relaxed),
        modeles: MODELES.iter().map(|m| EtatModele { id: m.id, nom: m.nom, avis: m.avis, taille: m.taille(), ram: m.ram, ancien: m.ancien, present: present(&d, m), recu: deja(&d, m) }).filter(|e| e.present || e.recu > 0 || !e.ancien).collect(),
    })
}
fn libre(d: &Path) -> u64 { d.ancestors().find(|x| x.exists()).and_then(crate::versions::libre).map_or(0, |l| l.0) }

#[derive(Serialize, Clone)]
struct Avance { id: &'static str, recu: u64, total: u64 }

/** Télécharge un modèle ; un téléchargement interrompu reprend où il en était. Rangé seulement si son empreinte est juste. */
#[tauri::command]
pub async fn assistant_telecharger(app: AppHandle, id: String) -> Result<(), String> {
    let m = trouve(&id)?;
    if TELECHARGE.swap(true, Ordering::SeqCst) { return Err("Un téléchargement est déjà en cours.".into()); }
    ANNULE.store(false, Ordering::Relaxed);
    let r = match dossier(&app) { Ok(d) => telecharger(&d, m, |recu| { let _ = app.emit("lumen:modele", Avance { id: m.id, recu, total: m.taille() }); }).await, Err(e) => Err(e) };
    TELECHARGE.store(false, Ordering::SeqCst);
    r
}
async fn telecharger(d: &Path, m: &'static Modele, avance: impl Fn(u64)) -> Result<(), String> {
    std::fs::create_dir_all(d).map_err(err)?;
    if libre(d) < m.taille().saturating_sub(deja(d, m)) + 1_000_000_000 { return Err("Il n’y a pas assez de place sur le disque.".into()); }
    let mut avant = 0;
    for (n, p) in m.parts.iter().enumerate() { recevoir(p, fichier(d, m, n), partiel(d, m, n), |recu| avance(avant + recu)).await?; avant += p.taille; }
    Ok(())
}
async fn recevoir(m: &'static Part, but: PathBuf, part: PathBuf, avance: impl Fn(u64)) -> Result<(), String> {
    if but.is_file() { return Ok(()); }
    let mut recu = poids(&part);
    if recu > m.taille { std::fs::remove_file(&part).map_err(err)?; recu = 0; }
    if recu < m.taille {
        #[allow(deprecated)]
        if rustls::crypto::CryptoProvider::get_default().is_none() { let _ = rustls::crypto::ring::default_provider().install_default(); }
        let c = reqwest::Client::builder().connect_timeout(Duration::from_secs(20)).read_timeout(Duration::from_secs(60)).build().map_err(err)?;
        let mut r = c.get(m.adresse).header("Range", format!("bytes={recu}-")).send().await.map_err(|_| "Le téléchargement n’a pas démarré : vérifiez la connexion à Internet.")?;
        if !r.status().is_success() { return Err(format!("Le serveur a refusé le téléchargement ({}).", r.status().as_u16())); }
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&part).map_err(err)?;
        // Le serveur repart du début : nous aussi.
        if recu > 0 && r.status().as_u16() != 206 { f.set_len(0).map_err(err)?; recu = 0; }
        let mut dit = Instant::now();
        while let Some(b) = r.chunk().await.map_err(|_| "La connexion s’est coupée. Relancez : le téléchargement reprendra où il en était.")? {
            if ANNULE.load(Ordering::Relaxed) { return Err("annulé".into()); }
            f.write_all(&b).map_err(err)?; recu += b.len() as u64;
            if recu > m.taille { break; }
            if dit.elapsed() > Duration::from_millis(300) { dit = Instant::now(); avance(recu); }
        }
        f.sync_all().map_err(err)?;
    }
    avance(recu);
    if recu < m.taille { return Err("La connexion s’est coupée. Relancez : le téléchargement reprendra où il en était.".into()); }
    let p = part.clone();
    let vu = tauri::async_runtime::spawn_blocking(move || crate::maj_cmd::sha256(&p)).await.map_err(err)??;
    if recu != m.taille || vu != m.sha256 { let _ = std::fs::remove_file(&part); return Err("Le fichier reçu n’est pas celui attendu : il a été effacé.".into()); }
    std::fs::rename(&part, &but).map_err(err)
}
#[tauri::command]
pub fn assistant_suspendre() { ANNULE.store(true, Ordering::Relaxed); }

/** Efface un modèle (il se retélécharge) et ce qu'il en restait à moitié reçu. */
#[tauri::command]
pub async fn assistant_supprimer(app: AppHandle, id: String) -> Result<(), String> {
    let (d, m) = (dossier(&app)?, trouve(&id)?);
    if TELECHARGE.load(Ordering::Relaxed) { return Err("Arrêtez d’abord le téléchargement.".into()); }
    fermer();
    for n in 0..m.parts.len() { for p in [fichier(&d, m, n), partiel(&d, m, n)] { if p.exists() { std::fs::remove_file(p).map_err(err)?; } } }
    Ok(())
}

/** Sort le modèle de la mémoire. */
pub fn fermer() {
    TOUR.fetch_add(1, Ordering::SeqCst);
    if let Some(mut e) = MOTEUR.lock().unwrap_or_else(|e| e.into_inner()).take() { let _ = e.child.kill(); let _ = e.child.wait(); }
}
fn lancer(app: &AppHandle, m: &'static Modele) -> Result<Enfant, String> {
    let dos = dossier(app)?;
    if !present(&dos, m) { return Err("Le modèle n’est pas téléchargé.".into()); }
    let d = moteur().ok_or("Le moteur de l’assistant n’est pas installé.")?;
    if !crate::av_cmd::sandbox() { return Err("Le bac à sable n’est pas utilisable ici.".into()); }
    let mut s = sysinfo::System::new().map_err(err)?; s.refresh_memory();
    if s.available_memory() < m.charge + 700_000_000 { return Err("Il n’y a pas assez de mémoire libre : fermez quelques applis, puis réessayez.".into()); }
    let v = enferme(&d, &dos, m, fils(sysinfo::System::physical_core_count().unwrap_or(2)));
    let mut child = Command::new("nice").args(["-n", "5"]).args(&v).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(err)?;
    let (entree, sortie) = (child.stdin.take().ok_or("entrée fermée")?, child.stdout.take().ok_or("sortie fermée")?);
    let a = app.clone();
    std::thread::spawn(move || {
        let mut n = 0;
        for l in BufReader::new(sortie).lines().map_while(Result::ok) {
            let Ok(mut v) = serde_json::from_str::<serde_json::Value>(&l) else { continue };
            if v.get("pret").is_some() { continue; }
            // Les réponses arrivent dans l'ordre des questions.
            v["n"] = FILE.lock().unwrap_or_else(|e| e.into_inner()).first().copied().unwrap_or(0).into();
            if v.get("fin").is_some() || v.get("erreur").is_some() { let mut f = FILE.lock().unwrap_or_else(|e| e.into_inner()); if !f.is_empty() { f.remove(0); } }
            n += 1;
            let _ = a.emit_to("main", "lumen:assistant", v);
        }
        // Arrêté (mémoire pleine, plantage, verrouillage) : une question en attente n'aura pas de réponse.
        for q in FILE.lock().unwrap_or_else(|e| e.into_inner()).drain(..) { let _ = a.emit_to("main", "lumen:assistant", serde_json::json!({ "n": q, "erreur": if n == 0 { "Le modèle n’a pas pu démarrer." } else { "Le modèle s’est arrêté." } })); }
    });
    Ok(Enfant { child, entree, id: m.id.into(), vu: Instant::now() })
}
/** Questions posées, pas encore finies. */
static FILE: Mutex<Vec<u64>> = Mutex::new(vec![]);

/** Pose une question ; la réponse arrive par l'événement « lumen:assistant ». */
#[tauri::command]
pub async fn assistant_demander(app: AppHandle, id: String, messages: serde_json::Value, grammaire: Option<String>, max: Option<usize>) -> Result<u64, String> {
    let m = trouve(&id)?;
    if crate::lock_cmd::verrouille() { return Err("L’écran est verrouillé.".into()); }
    let mut g = MOTEUR.lock().unwrap_or_else(|e| e.into_inner());
    let mort = g.as_mut().is_none_or(|e| e.id != m.id || !matches!(e.child.try_wait(), Ok(None)));
    if mort { if let Some(mut e) = g.take() { let _ = e.child.kill(); let _ = e.child.wait(); } *g = Some(lancer(&app, m)?); veiller(); }
    let e = g.as_mut().ok_or("moteur absent")?;
    e.vu = Instant::now();
    let n = TOUR.fetch_add(1, Ordering::SeqCst) + 1;
    FILE.lock().unwrap_or_else(|e| e.into_inner()).push(n);
    writeln!(e.entree, "{}", serde_json::json!({ "messages": messages, "grammaire": grammaire, "max": max })).map_err(|_| "Le modèle s’est arrêté.")?;
    Ok(n)
}
/** Arrête la réponse en cours. */
#[tauri::command]
pub fn assistant_taire() { if let Some(e) = MOTEUR.lock().unwrap_or_else(|e| e.into_inner()).as_mut() { let _ = writeln!(e.entree, "{{\"arret\":true}}"); } }

/** Rend la mémoire quand l'assistant ne sert plus. */
fn veiller() {
    std::thread::spawn(|| loop {
        std::thread::sleep(Duration::from_secs(20));
        let fini = match MOTEUR.lock().unwrap_or_else(|e| e.into_inner()).as_ref() { None => return, Some(e) => e.vu.elapsed() > REPOS };
        if fini && FILE.lock().unwrap_or_else(|e| e.into_inner()).is_empty() { fermer(); return; }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    /** Vrai téléchargement du petit modèle, repris là où il s'est arrêté : cargo test --lib -- --ignored vrai_modele */
    #[test]
    #[ignore]
    fn vrai_modele() {
        let (d, m) = (std::env::temp_dir().join(format!("lumen-modele-{}", std::process::id())), trouve("qwen3-1.7b").unwrap());
        // Coupé dès les premiers paquets, puis relancé.
        let r = tauri::async_runtime::block_on(telecharger(&d, m, |_| ANNULE.store(true, Ordering::Relaxed)));
        assert_eq!(r, Err("annulé".into()));
        ANNULE.store(false, Ordering::Relaxed);
        let deja = poids(&partiel(&d, m, 0));
        assert!(deja > 0 && deja < m.taille());
        let premier = AtomicU64::new(0);
        let r = tauri::async_runtime::block_on(telecharger(&d, m, |n| { let _ = premier.compare_exchange(0, n, Ordering::Relaxed, Ordering::Relaxed); }));
        let (pris, reste) = (poids(&fichier(&d, m, 0)), partiel(&d, m, 0).exists());
        let _ = std::fs::remove_dir_all(&d);
        r.unwrap();
        assert!(premier.load(Ordering::Relaxed) > deja, "repris du début");
        assert_eq!((pris, reste), (m.taille(), false));
    }
    #[test]
    fn moteur_enferme() {
        let c = enferme(Path::new("/usr/lib/lumen-os/moteur"), Path::new("/home/a/modele"), trouve("qwen3.5-4b").unwrap(), 4).join(" ");
        assert!(c.starts_with("bwrap --unshare-all --die-with-parent"));
        assert!(c.ends_with("--ro-bind /usr/lib/lumen-os/moteur /moteur --ro-bind /home/a/modele/qwen3.5-4b.gguf /modele.gguf /moteur/lumen-moteur /modele.gguf 4"));
        // Rien d'inscriptible hors du bac à sable, et pas de réseau.
        // Un modèle en deux fichiers : les deux sont là, et le moteur reçoit le premier.
        let q = enferme(Path::new("/m"), Path::new("/d"), trouve("qwen4-35b").unwrap(), 2).join(" ");
        assert!(q.ends_with("--ro-bind /d/qwen4-35b-00001-of-00002.gguf /modele-00001-of-00002.gguf --ro-bind /d/qwen4-35b-00002-of-00002.gguf /modele-00002-of-00002.gguf /moteur/lumen-moteur /modele-00001-of-00002.gguf 2"), "{q}");
        assert!(!c.contains(" --bind ") && !c.contains("--share-net") && !c.contains("--dev-bind"));
    }
    #[test]
    fn coeurs() { assert_eq!([0, 1, 2, 4, 6, 8, 16].map(fils), [1, 1, 2, 4, 5, 7, 8]); }
    #[test]
    fn modeles_fixes() {
        for m in MODELES {
            for p in m.parts {
                assert!(p.adresse.starts_with("https://huggingface.co/") && !p.adresse.contains("/main/"), "{} : version non fixée", m.id);
                assert!(p.sha256.len() == 64 && p.taille > 100_000_000);
            }
            assert!(m.charge <= m.taille() && m.charge < m.ram * 1_000_000_000, "{} : ne tiendrait pas en mémoire", m.id);
        }
        // Les anciens restent utilisables par qui les a, et ne passent jamais devant.
        assert!(!MODELES[0].ancien && MODELES.iter().skip_while(|m| !m.ancien).all(|m| m.ancien));
    }
}
