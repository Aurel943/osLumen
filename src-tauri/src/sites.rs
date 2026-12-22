//! Navigateur : sites dangereux (hameçonnage, faux magasins, logiciels malveillants), bloqués avant de s'afficher.
//!
//! Les listes publiques sont téléchargées une fois par jour et consultées sur l'ordinateur : aucune adresse visitée
//! n'est envoyée à qui que ce soit. En mémoire, seules les empreintes des domaines sont gardées (8 octets chacune).

use crate::maj_cmd::fetch;
use serde::Serialize;
use std::collections::HashSet;
use std::hash::{Hash, Hasher};
use std::path::PathBuf;
use std::sync::{Mutex, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Manager;

/// Listes de domaines, une par ligne, mises à jour plusieurs fois par jour par leurs auteurs.
const LISTES: [(&str, &str); 2] = [
    ("menaces.txt", "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/tif.medium-onlydomains.txt"),
    ("hameconnage.txt", "https://malware-filter.gitlab.io/malware-filter/phishing-filter-domains.txt"),
];
const JOUR: u64 = 86_400;

#[derive(Default)]
struct Base { empreintes: Vec<u64>, date: u64 }
static BASE: RwLock<Base> = RwLock::new(Base { empreintes: Vec::new(), date: 0 });
/// Sites ouverts malgré l'avertissement, jusqu'à la fin de la session.
static PERMIS: Mutex<Option<HashSet<String>>> = Mutex::new(None);

fn empreinte(d: &str) -> u64 { let mut h = std::collections::hash_map::DefaultHasher::new(); d.hash(&mut h); h.finish() }

/// Domaines d'une liste. Une ligne sans point (« com ») bloquerait la moitié du web : écartée.
pub fn domaines(s: &str) -> impl Iterator<Item = &str> {
    s.lines().map(str::trim).filter(|l| l.contains('.') && !l.starts_with(['#', '!', '.']) && l.bytes().all(|b| b.is_ascii_alphanumeric() || b".-_".contains(&b)))
}
fn trier(mut v: Vec<u64>) -> Vec<u64> { v.sort_unstable(); v.dedup(); v }

/// Le domaine, ou l'un de ceux qui le contiennent, est-il dans la liste ?
pub fn trouve(liste: &[u64], hote: &str) -> bool {
    let h = hote.trim_end_matches('.').to_ascii_lowercase();
    let connu = |d: &str| liste.binary_search(&empreinte(d)).is_ok();
    // Adresse IP (un nom ne finit jamais par un nombre) : exacte, ou rien.
    if h.contains(':') || h.rsplit('.').next().is_some_and(|x| x.bytes().all(|b| b.is_ascii_digit())) { return connu(&h); }
    let mut d = h.as_str();
    loop {
        if connu(d) { return true; }
        match d.split_once('.') { Some((_, r)) if r.contains('.') => d = r, _ => return false }
    }
}

pub fn dangereux(hote: &str) -> bool {
    trouve(&BASE.read().unwrap_or_else(|e| e.into_inner()).empreintes, hote) && !PERMIS.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|p| p.contains(hote))
}
pub fn permettre(hote: &str) { PERMIS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_default().insert(hote.to_string()); }

#[derive(Serialize, Clone)]
pub struct Infos { pub count: usize, /** Date de la liste (ms), 0 : pas encore téléchargée. */ pub date: u64 }
pub fn infos() -> Infos { let b = BASE.read().unwrap_or_else(|e| e.into_inner()); Infos { count: b.empreintes.len(), date: b.date * 1000 } }

fn dossier(app: &tauri::AppHandle) -> Option<PathBuf> { app.path().app_cache_dir().ok().map(|d| d.join("sites-dangereux")) }
fn age(p: &std::path::Path) -> Option<u64> { std::fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()) }

fn charger(d: &std::path::Path) {
    let (mut v, mut date) = (Vec::new(), u64::MAX);
    for (n, _) in LISTES {
        let p = d.join(n);
        if let Ok(s) = std::fs::read_to_string(&p) { v.extend(domaines(&s).map(|x| empreinte(&x.to_ascii_lowercase()))); date = date.min(age(&p).unwrap_or(0)); }
    }
    let v = trier(v);
    *BASE.write().unwrap_or_else(|e| e.into_inner()) = Base { date: if v.is_empty() { 0 } else { date }, empreintes: v };
}

/// Télécharge les listes trop vieilles. Une réponse douteuse (page d'erreur, liste vide) ne remplace jamais la liste en place.
fn actualiser(d: &std::path::Path) -> bool {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|x| x.as_secs()).unwrap_or(0);
    let mut change = false;
    for (n, url) in LISTES {
        let p = d.join(n);
        if age(&p).is_some_and(|t| now.saturating_sub(t) < JOUR) { continue; }
        let Ok(s) = fetch(url, None, 180) else { continue };
        if domaines(&s).take(1000).count() < 1000 || std::fs::create_dir_all(d).is_err() { continue; }
        let t = p.with_extension("nouveau");
        if std::fs::write(&t, s).and_then(|_| std::fs::rename(&t, &p)).is_ok() { change = true; }
    }
    change
}

/// Au démarrage de Lumen OS : liste en place tout de suite, puis tenue à jour chaque jour.
pub fn demarrer(app: &tauri::AppHandle) {
    let Some(d) = dossier(app) else { return };
    std::thread::spawn(move || {
        charger(&d);
        std::thread::sleep(Duration::from_secs(20));
        loop {
            if actualiser(&d) { charger(&d); }
            // Sans liste (pas encore de réseau) : nouvel essai dans une minute.
            std::thread::sleep(Duration::from_secs(if infos().count == 0 { 60 } else { 3600 }));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconnait_les_domaines() {
        let l = trier(domaines("# titre\ncom\npirate.example\nfaux.banque.fr\n10.1.2.3\n! x.fr\n<html>.x\n").map(empreinte).collect());
        assert_eq!(l.len(), 3);
        for oui in ["pirate.example", "Pirate.Example.", "www.a.pirate.example", "faux.banque.fr", "10.1.2.3"] { assert!(trouve(&l, oui), "{oui}"); }
        for non in ["banque.fr", "example", "xpirate.example", "9.10.1.2.3", "110.1.2.3", "com", ""] { assert!(!trouve(&l, non), "{non}"); }
    }

    #[test]
    fn permis_pour_la_session() {
        BASE.write().unwrap().empreintes = trier(vec![empreinte("piege.example")]);
        assert!(dangereux("a.piege.example"));
        permettre("a.piege.example");
        assert!(!dangereux("a.piege.example") && dangereux("piege.example"));
    }

    /// Vraies listes : cargo test --lib -- --ignored vraies_listes
    #[test]
    #[ignore]
    fn vraies_listes() {
        let d = tempfile::tempdir().unwrap();
        assert!(actualiser(d.path()));
        assert!(!actualiser(d.path()), "déjà à jour");
        let mut v = Vec::new();
        for (n, _) in LISTES { v.extend(domaines(&std::fs::read_to_string(d.path().join(n)).unwrap()).map(empreinte)); }
        let v = trier(v);
        println!("{} domaines", v.len());
        assert!(v.len() > 50_000);
        for bon in ["google.com", "www.impots.gouv.fr", "github.com", "aurel943.github.io", "fr.wikipedia.org", "www.leboncoin.fr", "debian.org", "youtube.com", "www.laposte.fr", "ameli.fr", "docs.google.com", "drive.google.com", "discord.com", "outlook.live.com"] { assert!(!trouve(&v, bon), "{bon} bloqué à tort"); }
    }
}
