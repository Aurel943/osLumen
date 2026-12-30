//! Boutique : applis Linux de Flathub, installées avec Flatpak pour l'utilisateur seul (aucun mot de passe demandé).
//! Le catalogue vient de l'API de recherche de Flathub ; les applis installées s'ajoutent au menu Démarrer.

use crate::ctl_cmd::{ok_for, run_for};
use crate::exe_cmd::{spawn, which};
use crate::maj_cmd::fetch;
use serde::Serialize;

const FLATHUB: &str = "https://dl.flathub.org/repo/flathub.flatpakrepo";

#[derive(Serialize, Debug, PartialEq)]
pub struct StoreApp { pub id: String, pub name: String, pub summary: String, pub icon: Option<String>, /** Existe pour le processeur de cet ordinateur. */ pub ici: bool }

#[derive(Serialize)]
pub struct StoreStatus { pub available: bool, pub reason: Option<String>, /** Processeur de l'ordinateur : « x86_64 », « aarch64 »… */ pub arch: &'static str }

const ARCH: &str = std::env::consts::ARCH;

/// Identifiant d'appli Flatpak valide (org.exemple.Appli) : protège les commandes lancées.
pub fn valid_id(id: &str) -> bool {
    id.len() <= 255 && id.split('.').count() >= 3 && id.split('.').all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'))
}

/// Résultats de recherche Flathub : applis de bureau seulement. Celles qui n'existent pas pour ce processeur passent à la fin.
pub fn parse_search(json: &str, arch: &str) -> Vec<StoreApp> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(json) else { return vec![] };
    let mut l: Vec<StoreApp> = v["hits"].as_array().into_iter().flatten()
        .filter(|h| h["type"].as_str().is_none_or(|t| t == "desktop-application"))
        .filter_map(|h| Some(StoreApp {
            id: h["app_id"].as_str().filter(|i| valid_id(i))?.to_string(),
            name: h["name"].as_str()?.to_string(),
            summary: h["summary"].as_str().unwrap_or_default().to_string(),
            icon: h["icon"].as_str().filter(|u| u.starts_with("https://dl.flathub.org/")).map(str::to_string),
            // Liste absente : on laisse essayer, Flatpak dira ce qu'il en est.
            ici: h["arches"].as_array().is_none_or(|a| a.is_empty() || a.iter().any(|x| x == arch)),
        }))
        .take(40).collect();
    l.sort_by_key(|a| !a.ici);
    l
}

/// Applis installées, d'après « flatpak list --app --columns=application,name » (colonnes séparées par des tabulations).
pub fn parse_installed(s: &str) -> Vec<StoreApp> {
    s.lines().filter_map(|l| {
        let mut c = l.split('\t');
        let id = c.next()?.trim();
        valid_id(id).then(|| StoreApp { id: id.into(), name: c.next().unwrap_or(id).trim().into(), summary: String::new(), icon: None, ici: true })
    }).collect()
}

fn json_string(s: &str) -> String { serde_json::Value::String(s.to_string()).to_string() }

#[tauri::command]
pub fn store_status() -> StoreStatus {
    if !cfg!(target_os = "linux") {
        return StoreStatus { available: false, reason: Some("La Boutique installe des applis pour Lumen OS installé sur un ordinateur (image ISO ou script).".into()), arch: ARCH };
    }
    match which("flatpak") {
        Some(_) => StoreStatus { available: true, reason: None, arch: ARCH },
        None => StoreStatus { available: false, reason: Some("Flatpak n’est pas installé. Dans le Terminal : sudo apt install flatpak".into()), arch: ARCH },
    }
}

#[tauri::command]
pub async fn store_search(query: String) -> Result<Vec<StoreApp>, String> {
    let q = query.trim().chars().take(80).collect::<String>();
    if q.is_empty() { return Ok(vec![]); }
    tauri::async_runtime::spawn_blocking(move || {
        let body = format!("{{\"query\":{}}}", json_string(&q));
        fetch("https://flathub.org/api/v2/search?locale=fr", Some(&body), 20).map(|j| parse_search(&j, ARCH))
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn store_installed() -> Result<Vec<StoreApp>, String> {
    if which("flatpak").is_none() { return Ok(vec![]); }
    tauri::async_runtime::spawn_blocking(|| ok_for("flatpak", &["list", "--app", "--columns=application,name"], 30).map(|s| parse_installed(&s)))
        .await.map_err(|e| e.to_string())?
}

/// Dernière ligne d'erreur de Flatpak, sans le préfixe « error: ».
fn flatpak_error(o: &std::process::Output) -> String {
    let e = String::from_utf8_lossy(&o.stderr);
    let l = e.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("erreur inconnue").trim();
    let l = l.strip_prefix("error: ").or_else(|| l.strip_prefix("erreur : ")).unwrap_or(l);
    if l.contains("Nothing matches") { return "elle n’existe pas pour le processeur de cet ordinateur".into(); }
    l.to_string()
}

/// Appli vraiment installée, d'après ce qu'écrit Flatpak (« Installing app/ID/x86_64/stable ») : une appli renommée
/// sur Flathub s'installe sous son nouvel identifiant, seul connu ensuite pour l'ouvrir ou la retirer.
pub fn installee(sortie: &str, demandee: &str) -> String {
    let ids: Vec<&str> = sortie.split_whitespace().filter_map(|m| m.strip_prefix("app/")?.split('/').next()).filter(|i| valid_id(i)).collect();
    if ids.is_empty() || ids.contains(&demandee) { demandee.into() } else { ids[ids.len() - 1].into() }
}

#[tauri::command]
pub async fn store_install(id: String) -> Result<String, String> {
    if !valid_id(&id) { return Err("appli inconnue".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        run_for("flatpak", &["remote-add", "--user", "--if-not-exists", "flathub", FLATHUB], 60)?;
        let o = run_for("flatpak", &["install", "--user", "-y", "--noninteractive", "flathub", &id], 3600)?;
        if o.status.success() { Ok(installee(&String::from_utf8_lossy(&o.stdout), &id)) } else { Err(format!("installation impossible ({})", flatpak_error(&o))) }
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn store_remove(id: String) -> Result<(), String> {
    if !valid_id(&id) { return Err("appli inconnue".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let o = run_for("flatpak", &["uninstall", "--user", "-y", "--noninteractive", &id], 600)?;
        if o.status.success() { Ok(()) } else { Err(format!("désinstallation impossible ({})", flatpak_error(&o))) }
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn store_launch(id: String) -> Result<(), String> {
    if !valid_id(&id) { return Err("appli inconnue".into()); }
    spawn(crate::confid::commande(&id, &["flatpak".into(), "run".into(), id.clone()]))
}

/// Applis sans version pour les processeurs ARM, mais dont le site fait la même chose.
const SITES: [(&str, &str); 3] = [
    ("com.spotify.Client", "https://open.spotify.com/"),
    ("com.discordapp.Discord", "https://discord.com/app"),
    ("us.zoom.Zoom", "https://app.zoom.us/wc/home"),
];

/// Ouvre le site d'une appli dans sa propre fenêtre de Google Chrome, sans onglets ni barre d'adresse. Chrome, parce que
/// la musique protégée de Spotify demande son module Widevine, que n'a pas le Navigateur de Lumen. Faux : pas de Chrome ici.
#[tauri::command]
pub async fn store_site(id: String) -> Result<bool, String> {
    let url = SITES.iter().find(|(i, _)| *i == id).ok_or("appli inconnue")?.1;
    tauri::async_runtime::spawn_blocking(move || {
        const CHROME: &str = "com.google.Chrome";
        let (cle, mut run) = if which("flatpak").is_some() && ok_for("flatpak", &["info", CHROME], 15).is_ok() {
            (CHROME, vec!["flatpak".to_string(), "run".into(), CHROME.into()])
        } else if which("google-chrome").is_some() { ("google-chrome", vec!["google-chrome".to_string()]) } else { return Ok(false) };
        run.push(format!("--app={url}"));
        spawn(crate::confid::commande(cle, &run)).map(|_| true)
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifiants() {
        assert!(valid_id("org.videolan.VLC"));
        assert!(valid_id("com.github._4lex4.ScanTailor-Advanced"));
        assert!(!valid_id("vlc"));
        assert!(!valid_id("org.x.y; rm -rf ~"));
        assert!(!valid_id("--help.a.b c"));
        assert!(!valid_id("org..x"));
    }

    #[test]
    fn lit_la_recherche() {
        let j = r#"{"hits":[
            {"app_id":"org.gimp.GIMP","name":"GIMP","summary":"Images","icon":"https://dl.flathub.org/media/g.png","type":"desktop-application","arches":["x86_64"]},
            {"app_id":"org.x.Runtime","name":"R","type":"runtime"},
            {"app_id":"bad id","name":"B"},
            {"app_id":"org.a.B","name":"B","icon":"http://evil/x.png","arches":["x86_64","aarch64"]}]}"#;
        let attendu = |gimp: bool| vec![
            StoreApp { id: "org.gimp.GIMP".into(), name: "GIMP".into(), summary: "Images".into(), icon: Some("https://dl.flathub.org/media/g.png".into()), ici: gimp },
            StoreApp { id: "org.a.B".into(), name: "B".into(), summary: String::new(), icon: None, ici: true },
        ];
        assert_eq!(parse_search(j, "x86_64"), attendu(true));
        // Pas pour ce processeur : gardée, signalée, à la fin.
        let mut arm = attendu(false); arm.reverse();
        assert_eq!(parse_search(j, "aarch64"), arm);
        assert!(parse_search("pas du json", "x86_64").is_empty());
    }

    #[test]
    fn appli_renommee() {
        let s = "Installing runtime/org.mozilla.thunderbird_esr.Locale/x86_64/stable\nInstalling app/org.mozilla.thunderbird_esr/x86_64/stable\n";
        assert_eq!(installee(s, "org.mozilla.Thunderbird"), "org.mozilla.thunderbird_esr");
        assert_eq!(installee("Installing app/org.videolan.VLC/x86_64/stable\n", "org.videolan.VLC"), "org.videolan.VLC");
        assert_eq!(installee("", "org.videolan.VLC"), "org.videolan.VLC");
    }

    #[test]
    fn lit_les_applis_installees() {
        let s = "org.videolan.VLC\tVLC\norg.gimp.GIMP\tGIMP\n\n";
        let v = parse_installed(s);
        assert_eq!(v.len(), 2);
        assert_eq!((v[0].id.as_str(), v[0].name.as_str()), ("org.videolan.VLC", "VLC"));
    }
}
