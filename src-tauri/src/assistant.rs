//! Assistant hors ligne : un petit modèle de langue, téléchargé seulement si la personne le demande, qui tourne sur
//! l'ordinateur. Le programme qui le lit (`moteur/`, livré dans /usr/lib/lumen-os/moteur) est enfermé par bwrap : pas de
//! réseau, pas de documents, rien que le modèle en lecture. Il ne fait qu'écrire du texte ; c'est l'interface qui agit,
//! après accord. Il quitte la mémoire après cinq minutes sans question, et dès que l'écran se verrouille.
use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

struct Modele { id: &'static str, nom: &'static str, avis: &'static str, adresse: &'static str, sha256: &'static str, taille: u64, /** Mémoire conseillée, en Go. */ ram: u64, /** Remplacé par un plus récent : montré seulement s'il est déjà là. */ ancien: bool }
/** Une version précise de chaque fichier, vérifiée par son empreinte. Licence Apache 2.0. */
const MODELES: &[Modele] = &[
    Modele { id: "qwen3.5-4b", nom: "Qwen3.5 4B", avis: "Rapide, pour la plupart des ordinateurs", adresse: "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf", sha256: "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4", taille: 2_740_937_888, ram: 8, ancien: false },
    Modele { id: "qwen3.5-9b", nom: "Qwen3.5 9B", avis: "Textes un peu plus complets, réponses deux fois plus lentes", adresse: "https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/Qwen3.5-9B-Q4_K_M.gguf", sha256: "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8", taille: 5_680_522_464, ram: 12, ancien: false },
    Modele { id: "qwen3-4b", nom: "Qwen3 4B", avis: "Ancienne version", adresse: "https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/22c9fc8a8c7700b76a1789366280a6a5a1ad1120/Qwen3-4B-Q4_K_M.gguf", sha256: "f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a", taille: 2_497_281_312, ram: 8, ancien: true },
    Modele { id: "qwen3-1.7b", nom: "Qwen3 1.7B", avis: "Ancienne version, se trompe souvent", adresse: "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/d7f544eead698dbd1f15126ef60b45a1e1933222/Qwen3-1.7B-Q4_K_M.gguf", sha256: "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897", taille: 1_107_409_472, ram: 4, ancien: true },
];
const DOSSIER: &str = "/usr/lib/lumen-os/moteur";
const REPOS: Duration = Duration::from_secs(300);

struct Enfant { child: Child, entree: ChildStdin, id: String, /** Sur la carte graphique. */ carte: bool, /** Questions posées, pas encore finies. */ file: Arc<Mutex<Vec<u64>>>, /** Arrêté exprès (verrouillage, repos), et non tombé en panne. */ voulu: Arc<AtomicBool>, vu: Instant }
static MOTEUR: Mutex<Option<Enfant>> = Mutex::new(None);
/** Question en cours : ce qu'écrit encore une réponse abandonnée est ignoré. */
static TOUR: AtomicU64 = AtomicU64::new(0);
static ANNULE: AtomicBool = AtomicBool::new(false);
static TELECHARGE: AtomicBool = AtomicBool::new(false);

fn err(e: impl std::fmt::Display) -> String { e.to_string() }
fn dossier(a: &AppHandle) -> Result<PathBuf, String> { Ok(a.path().app_local_data_dir().map_err(err)?.join("modele")) }
fn trouve(id: &str) -> Result<&'static Modele, String> { MODELES.iter().find(|m| m.id == id).ok_or_else(|| "Modèle inconnu.".into()) }
fn fichier(d: &Path, m: &Modele) -> PathBuf { d.join(format!("{}.gguf", m.id)) }
fn partiel(d: &Path, m: &Modele) -> PathBuf { d.join(format!("{}.partiel", m.id)) }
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
/** Commande qui enferme le moteur : le système en lecture, son dossier et le modèle ; ni réseau, ni dossier personnel.
    Avec `carte`, il voit en plus les nœuds de calcul de la carte graphique, qui ne montrent rien de l'écran, et sa description. */
fn enferme(d: &Path, modele: Option<&Path>, carte: bool, args: &[&str]) -> Vec<String> {
    let mut v: Vec<String> = ["bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--clearenv", "--ro-bind", "/usr", "/usr", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64", "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--ro-bind-try", "/etc/ld.so.cache", "/etc/ld.so.cache"].map(String::from).into();
    if carte {
        for p in noeuds() { v.extend(["--dev-bind".into(), p.clone(), p]); }
        for p in ["/sys/dev/char", "/sys/devices", "/etc/vulkan", "/etc/alternatives"] { v.extend(["--ro-bind-try", p, p].map(String::from)); }
        // Essais seulement : accepter un pilote Vulkan qui calcule sur le processeur.
        if cfg!(debug_assertions) && std::env::var_os("LUMEN_CARTE_ESSAI").is_some() { v.extend(["--setenv", "GGML_VK_VISIBLE_DEVICES", "0"].map(String::from)); }
    }
    v.extend(["--ro-bind".into(), d.to_string_lossy().into(), "/moteur".into()]);
    if let Some(m) = modele { v.extend(["--ro-bind".into(), m.to_string_lossy().into(), "/modele.gguf".into()]); }
    v.push("/moteur/lumen-moteur".into());
    if modele.is_some() { v.push("/modele.gguf".into()); }
    v.extend(args.iter().map(|a| a.to_string()));
    v
}
/** Nœuds de calcul des cartes : /dev/dri/renderD*, et ceux du pilote NVIDIA. Jamais /dev/dri/card*, qui commande l'affichage. */
fn noeuds() -> Vec<String> {
    let noms = |d: &str| std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path().to_string_lossy().into_owned()).collect::<Vec<_>>();
    let mut v: Vec<String> = noms("/dev/dri").into_iter().chain(noms("/dev")).filter(|p| de_calcul(p)).collect();
    v.sort(); v
}
fn de_calcul(p: &str) -> bool {
    let n = p.rsplit('/').next().unwrap_or("");
    p.starts_with("/dev/dri/renderD") || n == "nvidiactl" || n == "nvidia-uvm" || n.strip_prefix("nvidia").is_some_and(|c| !c.is_empty() && c.bytes().all(|b| b.is_ascii_digit()))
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
        modeles: MODELES.iter().map(|m| EtatModele { id: m.id, nom: m.nom, avis: m.avis, taille: m.taille, ram: m.ram, ancien: m.ancien, present: fichier(&d, m).is_file(), recu: poids(&partiel(&d, m)) }).filter(|e| e.present || e.recu > 0 || !e.ancien).collect(),
    })
}
fn libre(d: &Path) -> u64 { d.ancestors().find(|x| x.exists()).and_then(crate::versions::libre).map_or(0, |l| l.0) }

#[derive(Serialize, serde::Deserialize, Clone)]
pub struct Carte { nom: String, memoire: u64, /** Puce intégrée au processeur : elle partage sa mémoire. */ integree: bool }
#[derive(Serialize, serde::Deserialize, Clone)]
pub struct Mesure { /** Jetons lus et écrits par seconde. */ lecture: f64, ecriture: f64, /** Une réponse simple était juste. */ juste: bool }

/** Lance le moteur pour une seule réponse, avec un délai ; il est arrêté s'il le dépasse. */
fn une_fois(v: Vec<String>, delai: u64) -> Option<serde_json::Value> {
    let args: Vec<&str> = v[1..].iter().map(String::as_str).collect();
    let o = crate::ctl_cmd::run_for(&v[0], &args, delai).ok()?;
    String::from_utf8_lossy(&o.stdout).lines().rev().find_map(|l| serde_json::from_str(l).ok())
}
/** Cartes graphiques que le moteur saurait employer, la meilleure d'abord. */
#[tauri::command]
pub async fn assistant_cartes() -> Vec<Carte> {
    static VU: std::sync::OnceLock<Vec<Carte>> = std::sync::OnceLock::new();
    tauri::async_runtime::spawn_blocking(|| VU.get_or_init(|| {
        let Some(d) = moteur().filter(|_| demarre() && crate::av_cmd::sandbox()) else { return vec![] };
        une_fois(enferme(&d, None, true, &["--cartes"]), 20).and_then(|v| serde_json::from_value(v["cartes"].clone()).ok()).unwrap_or_default()
    }).clone()).await.unwrap_or_default()
}
/** Mesure le modèle sur le processeur, puis sur la carte (null : elle n'y arrive pas). Rien ne vient de la personne. */
#[tauri::command]
pub async fn assistant_comparer(app: AppHandle, id: String) -> Result<(Mesure, Option<Mesure>), String> {
    let m = trouve(&id)?;
    let modele = fichier(&dossier(&app)?, m);
    if !modele.is_file() { return Err("Le modèle n’est pas téléchargé.".into()); }
    let d = moteur().ok_or("Le moteur de l’assistant n’est pas installé.")?;
    if !crate::av_cmd::sandbox() { return Err("Le bac à sable n’est pas utilisable ici.".into()); }
    if MOTEUR.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|e| !file(&e.file).is_empty()) { return Err("L’assistant est en train de répondre : attendez qu’il ait fini.".into()); }
    fermer();
    tauri::async_runtime::spawn_blocking(move || {
        place(m)?;
        let n = nb_fils();
        let essai = |carte: bool| une_fois(enferme(&d, Some(&modele), carte, &args(&n, carte, true)), 240).and_then(|v| serde_json::from_value::<Mesure>(v["mesure"].clone()).ok());
        let cpu = essai(false).ok_or("La mesure n’a pas abouti sur le processeur.")?;
        Ok((cpu, essai(true)))
    }).await.map_err(err)?
}

#[derive(Serialize, Clone)]
struct Avance { id: &'static str, recu: u64, total: u64 }

/** Télécharge un modèle ; un téléchargement interrompu reprend où il en était. Rangé seulement si son empreinte est juste. */
#[tauri::command]
pub async fn assistant_telecharger(app: AppHandle, id: String) -> Result<(), String> {
    let m = trouve(&id)?;
    if TELECHARGE.swap(true, Ordering::SeqCst) { return Err("Un téléchargement est déjà en cours.".into()); }
    ANNULE.store(false, Ordering::Relaxed);
    let r = match dossier(&app) { Ok(d) => telecharger(&d, m, |recu| { let _ = app.emit("lumen:modele", Avance { id: m.id, recu, total: m.taille }); }).await, Err(e) => Err(e) };
    TELECHARGE.store(false, Ordering::SeqCst);
    r
}
async fn telecharger(d: &Path, m: &'static Modele, avance: impl Fn(u64)) -> Result<(), String> {
    std::fs::create_dir_all(d).map_err(err)?;
    let (but, part) = (fichier(d, m), partiel(d, m));
    if but.is_file() { return Ok(()); }
    let mut recu = poids(&part);
    if recu > m.taille { std::fs::remove_file(&part).map_err(err)?; recu = 0; }
    if libre(d) < m.taille - recu + 1_000_000_000 { return Err("Il n’y a pas assez de place sur le disque.".into()); }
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
    for p in [fichier(&d, m), partiel(&d, m)] { if p.exists() { std::fs::remove_file(p).map_err(err)?; } }
    Ok(())
}

/** Sort le modèle de la mémoire. */
pub fn fermer() {
    TOUR.fetch_add(1, Ordering::SeqCst);
    if let Some(mut e) = MOTEUR.lock().unwrap_or_else(|e| e.into_inner()).take() { arreter(&mut e); }
}
fn arreter(e: &mut Enfant) { e.voulu.store(true, Ordering::SeqCst); let _ = e.child.kill(); let _ = e.child.wait(); }
fn file(f: &Mutex<Vec<u64>>) -> std::sync::MutexGuard<'_, Vec<u64>> { f.lock().unwrap_or_else(|e| e.into_inner()) }
/** Une erreur qui met en cause la carte : tout, sauf une question trop longue. */
fn panne(carte: bool, voulu: bool, erreur: &str) -> bool { carte && !voulu && erreur != "texte trop long" }
/** Assez de mémoire libre pour ce modèle ? */
fn place(m: &Modele) -> Result<(), String> {
    let mut s = sysinfo::System::new().map_err(err)?; s.refresh_memory();
    if s.available_memory() < m.taille + 700_000_000 { return Err("Il n’y a pas assez de mémoire libre : fermez quelques applis, puis réessayez.".into()); }
    Ok(())
}
fn args(fils: &str, carte: bool, mesure: bool) -> Vec<&str> { std::iter::once(fils).chain(carte.then_some("carte")).chain(mesure.then_some("mesure")).collect() }
fn nb_fils() -> String { fils(sysinfo::System::physical_core_count().unwrap_or(2)).to_string() }
fn lancer(app: &AppHandle, m: &'static Modele, carte: bool) -> Result<Enfant, String> {
    let modele = fichier(&dossier(app)?, m);
    if !modele.is_file() { return Err("Le modèle n’est pas téléchargé.".into()); }
    let d = moteur().ok_or("Le moteur de l’assistant n’est pas installé.")?;
    if !crate::av_cmd::sandbox() { return Err("Le bac à sable n’est pas utilisable ici.".into()); }
    place(m)?;
    let n = nb_fils();
    let v = enferme(&d, Some(&modele), carte, &args(&n, carte, false));
    let mut child = Command::new("nice").args(["-n", "5"]).args(&v).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(err)?;
    let (entree, sortie) = (child.stdin.take().ok_or("entrée fermée")?, child.stdout.take().ok_or("sortie fermée")?);
    let (attente, voulu) = (Arc::new(Mutex::new(vec![])), Arc::new(AtomicBool::new(false)));
    let (a, f, expres) = (app.clone(), attente.clone(), voulu.clone());
    std::thread::spawn(move || {
        let mut n = 0;
        for l in BufReader::new(sortie).lines().map_while(Result::ok) {
            let Ok(mut v) = serde_json::from_str::<serde_json::Value>(&l) else { continue };
            if v.get("pret").is_some() { continue; }
            // Les réponses arrivent dans l'ordre des questions.
            v["n"] = file(&f).first().copied().unwrap_or(0).into();
            if let Some(e) = v["erreur"].as_str() { v["panne"] = panne(carte, expres.load(Ordering::SeqCst), e).into(); }
            if v.get("fin").is_some() || !v["erreur"].is_null() { let mut f = file(&f); if !f.is_empty() { f.remove(0); } }
            n += 1;
            let _ = a.emit_to("main", "lumen:assistant", v);
        }
        // Arrêté (mémoire pleine, plantage, verrouillage) : une question en attente n'aura pas de réponse.
        let e = if n == 0 { "Le modèle n’a pas pu démarrer." } else { "Le modèle s’est arrêté." };
        for q in file(&f).drain(..) { let _ = a.emit_to("main", "lumen:assistant", serde_json::json!({ "n": q, "erreur": e, "panne": panne(carte, expres.load(Ordering::SeqCst), e) })); }
    });
    Ok(Enfant { child, entree, id: m.id.into(), carte, file: attente, voulu, vu: Instant::now() })
}

/** Pose une question ; la réponse arrive par l'événement « lumen:assistant ». */
#[tauri::command]
pub async fn assistant_demander(app: AppHandle, id: String, messages: serde_json::Value, grammaire: Option<String>, max: Option<usize>, carte: bool) -> Result<u64, String> {
    let m = trouve(&id)?;
    if crate::lock_cmd::verrouille() { return Err("L’écran est verrouillé.".into()); }
    let mut g = MOTEUR.lock().unwrap_or_else(|e| e.into_inner());
    let mort = g.as_mut().is_none_or(|e| e.id != m.id || e.carte != carte || !matches!(e.child.try_wait(), Ok(None)));
    if mort { if let Some(mut e) = g.take() { arreter(&mut e); } *g = Some(lancer(&app, m, carte)?); veiller(); }
    let e = g.as_mut().ok_or("moteur absent")?;
    e.vu = Instant::now();
    let n = TOUR.fetch_add(1, Ordering::SeqCst) + 1;
    file(&e.file).push(n);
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
        let fini = match MOTEUR.lock().unwrap_or_else(|e| e.into_inner()).as_ref() { None => return, Some(e) => e.vu.elapsed() > REPOS && file(&e.file).is_empty() };
        if fini { fermer(); return; }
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
        let deja = poids(&partiel(&d, m));
        assert!(deja > 0 && deja < m.taille);
        let premier = AtomicU64::new(0);
        let r = tauri::async_runtime::block_on(telecharger(&d, m, |n| { let _ = premier.compare_exchange(0, n, Ordering::Relaxed, Ordering::Relaxed); }));
        let (pris, reste) = (poids(&fichier(&d, m)), partiel(&d, m).exists());
        let _ = std::fs::remove_dir_all(&d);
        r.unwrap();
        assert!(premier.load(Ordering::Relaxed) > deja, "repris du début");
        assert_eq!((pris, reste), (m.taille, false));
    }
    #[test]
    fn moteur_enferme() {
        let (d, m) = (Path::new("/usr/lib/lumen-os/moteur"), Path::new("/home/a/modele/x.gguf"));
        let c = enferme(d, Some(m), false, &["4"]).join(" ");
        assert!(c.starts_with("bwrap --unshare-all --die-with-parent"));
        assert!(c.ends_with("--ro-bind /usr/lib/lumen-os/moteur /moteur --ro-bind /home/a/modele/x.gguf /modele.gguf /moteur/lumen-moteur /modele.gguf 4"));
        // Rien d'inscriptible hors du bac à sable, pas de réseau, et la carte graphique seulement si elle sert.
        assert!(!c.contains(" --bind ") && !c.contains("--share-net") && !c.contains("--dev-bind") && !c.contains("/sys"));
        let c = enferme(d, Some(m), true, &["4", "carte"]);
        assert!(c.join(" ").ends_with("/modele.gguf 4 carte") && !c.iter().any(|x| x == "--bind" || x == "--share-net" || x == "/dev/dri" || x.contains("/dri/card")));
        assert!(["/dev/dri/renderD128", "/dev/nvidia0", "/dev/nvidiactl", "/dev/nvidia-uvm"].into_iter().all(de_calcul));
        assert!(!["/dev/dri/card0", "/dev/nvidia-modeset", "/dev/nvidia", "/dev/sda", "/dev/video0", "/dev/input"].into_iter().any(de_calcul));
    }
    #[test]
    fn pannes() {
        assert!(panne(true, false, "Le modèle n’a pas pu démarrer."));
        // Verrouiller l'écran, poser une question trop longue ou calculer sur le processeur ne met pas la carte en cause.
        assert!(!panne(true, true, "Le modèle s’est arrêté.") && !panne(true, false, "texte trop long") && !panne(false, false, "Le modèle s’est arrêté."));
    }
    #[test]
    fn coeurs() { assert_eq!([0, 1, 2, 4, 6, 8, 16].map(fils), [1, 1, 2, 4, 5, 7, 8]); }
    #[test]
    fn modeles_fixes() {
        for m in MODELES {
            assert!(m.adresse.starts_with("https://huggingface.co/") && !m.adresse.contains("/main/"), "{} : version non fixée", m.id);
            assert!(m.sha256.len() == 64 && m.taille > 100_000_000);
        }
        // Les anciens restent utilisables par qui les a, et ne passent jamais devant.
        assert!(!MODELES[0].ancien && MODELES.iter().skip_while(|m| !m.ancien).all(|m| m.ancien));
    }
}
