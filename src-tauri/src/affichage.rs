//! Résolution des écrans dans la session Lumen OS (xrandr). « auto » : celle de l'écran, ou la taille de la fenêtre dans une
//! machine virtuelle, suivie en direct ; « fin » : le double, pour un ordinateur hôte à écran très fin (Retina) ; sinon une
//! taille au choix. Une taille que l'écran ne connaît pas est ajoutée au vol dans une machine virtuelle, et mise à
//! l'échelle par la carte graphique sur un vrai écran. Un écran branché s'allume tout seul, à droite des autres.

use crate::ctl_cmd::ok_for;
use crate::hw_cmd::{parse_xrandr, valid_output, Display};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// « 1920x1080 », « 1920x1080i », « 2560x1600R » → (1920, 1080).
pub fn taille(m: &str) -> Option<(u32, u32)> {
    let (a, b) = m.split_once('x')?;
    let b = &b[..b.find(|c: char| !c.is_ascii_digit()).unwrap_or(b.len())];
    Some((a.parse().ok()?, b.parse().ok()?))
}
/// Taille demandée par la personne : chiffres seulement, bornes raisonnables, nombres pairs.
pub fn demandee(m: &str) -> Option<(u32, u32)> {
    let (a, b) = m.split_once('x')?;
    if m.len() > 11 || !a.chars().chain(b.chars()).all(|c| c.is_ascii_digit()) { return None; }
    let (w, h) = (a.parse::<u32>().ok()? & !1, b.parse::<u32>().ok()? & !1);
    ((640..=8192).contains(&w) && (480..=8192).contains(&h)).then_some((w, h))
}

/// Minutages CVT « reduced blanking » à 60 Hz : horloge (MHz), puis les huit nombres attendus par « xrandr --newmode ».
pub fn minutages(w: u32, h: u32) -> (f64, [u32; 8]) {
    let forme = |a: u32, b: u32| h * a / b == w && (h * a).is_multiple_of(b);
    let vsync = if forme(4, 3) { 4 } else if forme(16, 9) { 5 } else if forme(16, 10) { 6 } else if forme(5, 4) || forme(15, 9) { 7 } else { 10 };
    let ligne = (1e6 / 60.0 - 460.0) / h as f64;
    let vtotal = h + ((460.0 / ligne) as u32 + 1).max(3 + vsync + 6);
    let htotal = w + 160;
    let horloge = (htotal as f64 / ligne / 0.25).floor() * 0.25;
    (horloge, [w, w + 48, w + 80, htotal, h, h + 3, h + 3 + vsync, vtotal])
}

fn native(d: &Display) -> Option<&String> { d.preferred.as_ref().or(d.modes.first()) }

/// Taille voulue pour un écran d'après le choix enregistré. `double` : dernière taille « fin » posée sur cet écran.
pub fn cible(d: &Display, choix: &str, double: Option<&str>) -> Option<String> {
    match choix {
        "auto" | "" => native(d).cloned(),
        "fin" if d.virtuel => {
            let n = native(d)?;
            let (w, h) = taille(n)?;
            // La machine virtuelle annonce déjà tous les pixels de l'écran (mode Retina d'UTM), ou reprend la taille posée.
            if w.min(h) >= 1600 || double == Some(n) || w.max(h) > 4096 { return Some(n.clone()); }
            Some(format!("{}x{}", w * 2, h * 2))
        }
        "fin" => native(d).cloned(),
        // Une taille de la liste de l'écran est prise telle quelle (« 1920x1080i »).
        m if d.modes.iter().any(|x| x == m) => Some(m.into()),
        m => demandee(m).map(|(w, h)| format!("{w}x{h}")),
    }
}

/// Arguments de xrandr pour une taille. Les écrans placés à droite se recalent, sinon ils se chevaucheraient.
pub fn arguments(d: &Display, t: &str, tous: &[Display]) -> Vec<String> {
    let mut v: Vec<String> = vec!["--output".into(), d.name.clone()];
    if d.virtuel || d.modes.iter().any(|m| m == t) {
        v.extend(["--mode".into(), t.into()]);
        if d.echelle { v.extend(["--scale".into(), "1x1".into()]); }
    } else {
        if let Some(n) = native(d) { v.extend(["--mode".into(), n.clone()]); }
        v.extend(["--scale-from".into(), t.into()]);
    }
    let mut suite: Vec<&Display> = tous.iter().filter(|o| o.active && o.name != d.name && o.x > d.x).collect();
    suite.sort_by_key(|o| o.x);
    let mut gauche = &d.name;
    for o in suite { v.extend(["--output".into(), o.name.clone(), "--right-of".into(), gauche.clone()]); gauche = &o.name; }
    v
}

fn xrandr(a: &[String]) -> Result<String, String> { ok_for("xrandr", &a.iter().map(String::as_str).collect::<Vec<_>>(), 15) }

fn poser(d: &Display, t: &str, tous: &[Display]) -> Result<(), String> {
    let refus = |_| "cette taille n’est pas prise en charge par l’écran".to_string();
    if !valid_output(&d.name) { return Err("écran inconnu".into()); }
    let nouveau = d.virtuel && !d.modes.iter().any(|m| m == t);
    if nouveau {
        let (w, h) = taille(t).ok_or("taille inconnue")?;
        let (horloge, n) = minutages(w, h);
        let mut a = vec!["--newmode".to_string(), t.into(), format!("{horloge:.2}")];
        a.extend(n.iter().map(u32::to_string));
        a.extend(["+hsync".into(), "-vsync".into()]);
        let _ = xrandr(&a); // Déjà créée pour un autre écran : c'est la même.
        xrandr(&["--addmode".into(), d.name.clone(), t.into()]).map_err(refus)?;
    }
    let r = xrandr(&arguments(d, t, tous)).map(|_| ()).map_err(refus);
    if r.is_err() {
        // xrandr éteint l'écran avant de le régler : après un refus, il resterait noir.
        if let Some(m) = d.current.as_ref().filter(|m| d.modes.contains(m)).or(native(d)) { let _ = xrandr(&["--output".into(), d.name.clone(), "--mode".into(), m.clone()]); }
    }
    if r.is_err() && nouveau {
        let _ = xrandr(&["--delmode".into(), d.name.clone(), t.into()]);
        let _ = xrandr(&["--rmmode".into(), t.into()]);
    }
    r
}

/// Écrans débranchés que le serveur X garde allumés : ils prendraient encore de la place sur le bureau.
pub fn fantomes(s: &str) -> Vec<String> {
    s.lines().filter(|l| !l.starts_with(' ')).filter_map(|l| {
        let f: Vec<&str> = l.split_whitespace().collect();
        (f.get(1) == Some(&"disconnected") && f.iter().any(|t| t.contains('x') && t.contains('+') && t.starts_with(|c: char| c.is_ascii_digit()))).then(|| f[0].to_string())
    }).collect()
}

/// Écrans à allumer ou à éteindre après un branchement. `connus` : ceux déjà vus branchés (rien au premier passage).
pub fn branchements(ds: &[Display], fantomes: &[String], connus: Option<&[String]>) -> (Vec<String>, Vec<String>) {
    let mut a: Vec<String> = Vec::new();
    let mut neufs = Vec::new();
    let mut allumes: Vec<&Display> = ds.iter().filter(|d| d.active).collect();
    allumes.sort_by_key(|d| d.x);
    let mut dernier = allumes.last().map(|d| d.name.clone());
    let mut principal = allumes.iter().any(|d| d.primary);
    for d in ds.iter().filter(|d| !d.active && !d.modes.is_empty()) {
        // Un écran éteint exprès le reste ; seul un écran qu'on vient de brancher s'allume, ou le seul qui reste.
        if dernier.is_some() && !connus.is_some_and(|c| !c.contains(&d.name)) { continue; }
        a.extend(["--output".into(), d.name.clone(), "--auto".into()]);
        match &dernier { Some(g) => a.extend(["--right-of".into(), g.clone()]), None => { a.push("--primary".into()); principal = true; } }
        dernier = Some(d.name.clone());
        neufs.push(d.name.clone());
    }
    for f in fantomes { a.extend(["--output".into(), f.clone(), "--off".into()]); }
    if !fantomes.is_empty() && !principal {
        if let Some(d) = allumes.first() { a.extend(["--output".into(), d.name.clone(), "--primary".into()]); }
    }
    (a, neufs)
}

#[derive(Default)]
struct Etat { connus: Option<Vec<String>>, doubles: HashMap<String, String>, poses: Vec<Instant> }
static ETAT: Mutex<Option<Etat>> = Mutex::new(None);

impl Etat {
    /// Au plus 5 changements automatiques en 10 s : si un autre programme règle aussi l'écran, on lui laisse le dernier mot.
    fn permis(&mut self) -> bool {
        self.poses.retain(|t| t.elapsed() < Duration::from_secs(10));
        if self.poses.len() >= 5 { return false; }
        self.poses.push(Instant::now());
        true
    }
}

fn lire() -> Result<(String, Vec<Display>), String> { ok_for("xrandr", &["--query"], 8).map(|s| { let d = parse_xrandr(&s); (s, d) }) }
fn session() -> bool { cfg!(target_os = "linux") && std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") }

#[derive(Serialize)]
pub struct Suivi { ecrans: Vec<Display>, /** Écrans qui viennent d'être allumés. */ branches: Vec<String> }

/// Remet chaque écran à la taille choisie (« auto » sans choix) et allume un écran branché. Sans effet si tout est en place.
#[tauri::command]
pub async fn ecrans_suivre(choix: HashMap<String, String>) -> Result<Suivi, String> {
    if !session() { return Err("non disponible ici".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let mut g = ETAT.lock().unwrap_or_else(|e| e.into_inner());
        let e = g.get_or_insert_with(Etat::default);
        let (s, mut ds) = lire()?;
        let mut branches = Vec::new();
        // Écran verrouillé : rien ne s'allume, on y revient au déverrouillage.
        if !crate::lock_cmd::verrouille() {
            let (a, neufs) = branchements(&ds, &fantomes(&s), e.connus.as_deref());
            if !a.is_empty() && e.permis() && xrandr(&a).is_ok() { branches = neufs; ds = lire()?.1; }
            e.connus = Some(ds.iter().map(|d| d.name.clone()).collect());
        }
        // Écrans dupliqués : ils doivent garder la même image.
        let mut xs: Vec<i32> = ds.iter().filter(|d| d.active).map(|d| d.x).collect();
        xs.sort_unstable();
        if xs.windows(2).any(|w| w[0] == w[1]) { return Ok(Suivi { ecrans: ds, branches }); }
        let noms: Vec<String> = ds.iter().filter(|d| d.active).map(|d| d.name.clone()).collect();
        for n in noms {
            let Some(d) = ds.iter().find(|d| d.name == n) else { continue };
            let c = choix.get(&n).map_or("auto", String::as_str);
            // Un vrai écran sans choix garde la taille que le système lui a donnée.
            if !d.virtuel && matches!(c, "auto" | "" | "fin") { continue; }
            let Some(t) = cible(d, c, e.doubles.get(&n).map(String::as_str)) else { continue };
            if d.current.as_deref() == Some(&t) || !e.permis() { continue; }
            if poser(d, &t, &ds).is_ok() { if c == "fin" { e.doubles.insert(n, t); } ds = lire()?.1; }
        }
        Ok(Suivi { ecrans: ds, branches })
    }).await.map_err(|e| e.to_string())?
}

/// Pose tout de suite un choix fait dans Paramètres (« auto », « fin » ou « LARGEURxHAUTEUR »).
#[tauri::command]
pub async fn ecran_choisir(nom: String, choix: String) -> Result<(), String> {
    if !cfg!(target_os = "linux") { return Err("non disponible ici".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let mut g = ETAT.lock().unwrap_or_else(|e| e.into_inner());
        let e = g.get_or_insert_with(Etat::default);
        let ds = lire()?.1;
        let d = ds.iter().find(|d| d.name == nom).ok_or("cet écran n’est plus branché")?;
        let t = cible(d, &choix, e.doubles.get(&nom).map(String::as_str)).ok_or("taille impossible : de 640 × 480 à 8192 × 8192")?;
        if d.current.as_deref() == Some(&t) { return Ok(()); }
        poser(d, &t, &ds)?;
        if choix == "fin" { e.doubles.insert(nom, t); }
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ecran(name: &str, active: bool, x: i32, modes: &[&str]) -> Display {
        Display { name: name.into(), primary: x == 0 && active, active, current: active.then(|| modes[0].into()), preferred: Some(modes[0].into()), modes: modes.iter().map(|m| m.to_string()).collect(), x, virtuel: name.starts_with("Virtual"), echelle: false }
    }

    #[test]
    fn minutages_cvt() {
        // Valeurs de « cvt -r ».
        assert_eq!(minutages(2560, 1600), (268.5, [2560, 2608, 2640, 2720, 1600, 1603, 1609, 1646]));
        assert_eq!(minutages(1440, 900), (88.75, [1440, 1488, 1520, 1600, 900, 903, 909, 926]));
        assert_eq!(minutages(1920, 1080), (138.5, [1920, 1968, 2000, 2080, 1080, 1083, 1088, 1111]));
        assert_eq!(minutages(2880, 1800), (337.5, [2880, 2928, 2960, 3040, 1800, 1803, 1809, 1852]));
    }

    #[test]
    fn tailles_demandees() {
        assert_eq!(demandee("2560x1600"), Some((2560, 1600)));
        assert_eq!(demandee("1367x769"), Some((1366, 768)));
        for m in ["1x1", "99999x800", "2560x1600; reboot", "2560", "x", "-800x600", "2560x1600i"] { assert_eq!(demandee(m), None, "{m}"); }
        assert_eq!((taille("1920x1080i"), taille("2560x1600R"), taille("vdagent-0")), (Some((1920, 1080)), Some((2560, 1600)), None));
    }

    #[test]
    fn taille_voulue() {
        let v = ecran("Virtual-1", true, 0, &["1440x900", "1024x768"]);
        assert_eq!(cible(&v, "auto", None).as_deref(), Some("1440x900"));
        assert_eq!(cible(&v, "fin", None).as_deref(), Some("2880x1800"));
        assert_eq!(cible(&v, "2560x1600", None).as_deref(), Some("2560x1600"));
        assert_eq!(cible(&v, "n’importe quoi", None), None);
        // La machine virtuelle annonce déjà l'écran entier, ou la taille qu'on vient de poser : pas de nouveau doublement.
        let r = ecran("Virtual-1", true, 0, &["2880x1800"]);
        assert_eq!(cible(&r, "fin", None).as_deref(), Some("2880x1800"));
        let p = ecran("Virtual-1", true, 0, &["2000x1400"]);
        assert_eq!(cible(&p, "fin", Some("2000x1400")).as_deref(), Some("2000x1400"));
    }

    #[test]
    fn commandes() {
        let (a, b) = (ecran("eDP-1", true, 0, &["1920x1080", "1280x720"]), ecran("DP-1", true, 1920, &["2560x1440"]));
        let tous = [a.clone(), b];
        assert_eq!(arguments(&a, "1280x720", &tous).join(" "), "--output eDP-1 --mode 1280x720 --output DP-1 --right-of eDP-1");
        // Taille inconnue d'un vrai écran : image mise à l'échelle.
        assert_eq!(arguments(&a, "2000x1100", &tous[..1]).join(" "), "--output eDP-1 --mode 1920x1080 --scale-from 2000x1100");
        let e = Display { echelle: true, ..a };
        assert_eq!(arguments(&e, "1920x1080", &[]).join(" "), "--output eDP-1 --mode 1920x1080 --scale 1x1");
        assert_eq!(arguments(&ecran("Virtual-1", true, 0, &["1440x900"]), "2560x1600", &[]).join(" "), "--output Virtual-1 --mode 2560x1600");
    }

    #[test]
    fn ecran_branche_ou_debranche() {
        let (a, b) = (ecran("eDP-1", true, 0, &["1920x1080"]), ecran("HDMI-1", false, 0, &["1280x720"]));
        let connus = vec!["eDP-1".to_string()];
        let ds = [a.clone(), b.clone()];
        let (args, neufs) = branchements(&ds, &[], Some(&connus));
        assert_eq!((args.join(" ").as_str(), neufs), ("--output HDMI-1 --auto --right-of eDP-1", vec!["HDMI-1".to_string()]));
        // Déjà là, donc éteint exprès ; ou premier passage : on n'y touche pas.
        assert!(branchements(&ds, &[], Some(&["eDP-1".into(), "HDMI-1".into()])).0.is_empty());
        assert!(branchements(&ds, &[], None).0.is_empty());
        // L'écran principal est débranché et l'autre était éteint : il prend le relais.
        assert_eq!(branchements(&[b], &["eDP-1".into()], Some(&connus)).0.join(" "), "--output HDMI-1 --auto --primary --output eDP-1 --off");
        assert_eq!(fantomes("DP-1 disconnected 2560x1440+1920+0 (normal) 0mm x 0mm\nDP-2 disconnected (normal left)\n"), vec!["DP-1"]);
    }

    /// Sur un vrai serveur X (variable DISPLAY) : taille ajoutée au vol, puis mise à l'échelle, acceptée ou non ; l'écran reste allumé.
    #[test]
    #[ignore]
    fn vrai_ecran() {
        let ici = || lire().unwrap().1.into_iter().find(|d| d.active).expect("écran allumé");
        let depart = ici();
        poser(&Display { virtuel: true, ..depart.clone() }, "2560x1600", &[]).unwrap();
        assert_eq!(ici().current.as_deref(), Some("2560x1600"));
        poser(&ici(), depart.current.as_deref().unwrap(), &[]).unwrap();
        let ok = poser(&Display { virtuel: false, ..ici() }, "2000x1100", &[]).is_ok();
        assert_eq!(ici().current.as_deref(), if ok { Some("2000x1100") } else { depart.current.as_deref() });
        println!("mise à l'échelle : {}", if ok { "acceptée" } else { "refusée, affichage précédent remis" });
    }

    #[test]
    fn pas_de_boucle() {
        let mut e = Etat::default();
        assert_eq!((0..8).filter(|_| e.permis()).count(), 5);
    }
}
