//! Administration de l'ordinateur dans la session Lumen OS (Linux) : comptes, ouverture de session, nom, pare-feu,
//! services, stockage et journal du système.
//! La lecture se fait sans droits particuliers ; toute modification passe par lumen-admin, lancé avec pkexec
//! (mot de passe demandé à chaque action), qui vérifie lui-même chaque valeur.

use crate::ctl_cmd::{ok_for, run_for, run_with};
use serde::Serialize;
use std::path::{Path, PathBuf};

const HELPER: &str = "/usr/libexec/lumen-os/lumen-admin";

pub(crate) fn available() -> bool {
    cfg!(target_os = "linux") && std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1")
        && Path::new(HELPER).exists() && crate::exe_cmd::which("pkexec").is_some()
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    if !available() { return Err("disponible seulement dans la session Lumen OS".into()); }
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------- État

#[derive(Serialize, Debug, PartialEq)]
pub struct Account {
    pub login: String,
    pub name: String,
    pub admin: bool,
    /// Compte de la session en cours.
    pub me: bool,
    /// Une session est ouverte.
    pub online: bool,
}

#[derive(Serialize)]
pub struct AdminInfo {
    pub accounts: Vec<Account>,
    /// Compte ouvert automatiquement au démarrage.
    pub autologin: Option<String>,
    pub hostname: String,
    /// Pare-feu actif (None : pas installé).
    pub firewall: Option<bool>,
}

#[cfg(unix)]
fn my_uid() -> u32 { unsafe { libc::getuid() } }
#[cfg(not(unix))]
fn my_uid() -> u32 { 0 }

/// Comptes des personnes, d'après /etc/passwd, /etc/group (groupe « sudo ») et les sessions ouvertes.
pub fn parse_accounts(passwd: &str, group: &str, online: &[String], uid: u32) -> Vec<Account> {
    let sudo = group.lines().map(|l| l.split(':').collect::<Vec<_>>()).find(|f| f.len() > 3 && f[0] == "sudo");
    passwd.lines().filter_map(|l| {
        let f: Vec<&str> = l.split(':').collect();
        let (id, shell) = (f.get(2)?.parse::<u32>().ok()?, *f.get(6)?);
        if !(1000..60000).contains(&id) || shell.ends_with("/nologin") || shell.ends_with("/false") { return None; }
        let login = f[0].to_string();
        Some(Account {
            name: f[4].split(',').next().unwrap_or_default().trim().to_string(),
            admin: sudo.as_ref().is_some_and(|s| s[3].split(',').any(|m| m == login) || s[2] == f[3]),
            me: id == uid,
            online: id == uid || online.contains(&login),
            login,
        })
    }).collect()
}

/// Nom complet du compte ouvert (vide si le système n'en donne pas).
pub fn my_name() -> String {
    parse_accounts(&std::fs::read_to_string("/etc/passwd").unwrap_or_default(), "", &[], my_uid()).into_iter().find(|a| a.me).map(|a| a.name).unwrap_or_default()
}

/// Dernier « autologin-user » non vide des fichiers de LightDM, dans leur ordre de lecture.
pub fn parse_autologin(files: &[String]) -> Option<String> {
    let mut cur = None;
    for l in files.iter().flat_map(|f| f.lines()) {
        if let Some((k, v)) = l.split_once('=') { if k.trim() == "autologin-user" { cur = Some(v.trim().to_string()); } }
    }
    cur.filter(|v| !v.is_empty())
}

fn lightdm_files() -> Vec<String> {
    let mut l: Vec<PathBuf> = std::fs::read_dir("/etc/lightdm/lightdm.conf.d").into_iter().flatten().flatten().map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "conf")).collect();
    l.sort();
    l.push("/etc/lightdm/lightdm.conf".into());
    l.iter().filter_map(|p| std::fs::read_to_string(p).ok()).collect()
}

/// « ENABLED=yes » de /etc/ufw/ufw.conf.
pub fn parse_ufw_conf(s: &str) -> bool { s.lines().any(|l| l.trim().eq_ignore_ascii_case("enabled=yes")) }

#[tauri::command]
pub async fn admin_info() -> Option<AdminInfo> {
    blocking(|| {
        let read = |p: &str| std::fs::read_to_string(p).unwrap_or_default();
        let online: Vec<String> = ok_for("loginctl", &["list-users", "--no-legend"], 5).unwrap_or_default()
            .lines().filter_map(|l| l.split_whitespace().nth(1).map(str::to_string)).collect();
        Ok(AdminInfo {
            accounts: parse_accounts(&read("/etc/passwd"), &read("/etc/group"), &online, my_uid()),
            autologin: parse_autologin(&lightdm_files()),
            hostname: read("/proc/sys/kernel/hostname").trim().to_string(),
            firewall: std::fs::read_to_string("/etc/ufw/ufw.conf").ok().map(|s| parse_ufw_conf(&s)),
        })
    }).await.ok()
}

// ---------------------------------------------------------------- Actions

/// Durée maximale d'une action connue, saisie du mot de passe comprise ; None si elle n'existe pas.
fn time_limit(action: &str) -> Option<u64> {
    match action {
        "compte-ajouter" | "mot-de-passe" | "compte-admin" | "compte-supprimer" | "connexion-auto" | "nom" | "pare-feu" | "service" | "journal" | "maj-auto" | "camera" => Some(420),
        "nettoyer" | "antivirus" | "desinstaller" => Some(1800),
        _ => None,
    }
}

fn helper(action: &str, args: &[String], secret: Option<String>) -> Result<String, String> {
    let limit = time_limit(action).ok_or("action inconnue")?;
    if args.len() > 3 || args.iter().chain(secret.iter()).any(|a| a.len() > 512 || a.chars().any(char::is_control)) { return Err("valeur refusée".into()); }
    let mut all = vec![action];
    all.extend(args.iter().map(String::as_str));
    lancer(&all, limit, secret)
}

/// Lance lumen-admin avec le mot de passe d'un administrateur, et rend sa réponse ou sa raison d'avoir refusé.
pub(crate) fn lancer(args: &[&str], limit: u64, secret: Option<String>) -> Result<String, String> {
    let all: Vec<&str> = std::iter::once(HELPER).chain(args.iter().copied()).collect();
    let o = run_with("pkexec", &all, limit, secret.map(|s| s + "\n").as_deref())?;
    match o.status.code() {
        Some(0) => Ok(String::from_utf8_lossy(&o.stdout).into_owned()),
        Some(126) | Some(127) => Err("mot de passe refusé ou demande annulée".into()),
        _ => Err(String::from_utf8_lossy(&o.stderr).lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("échec").trim().to_string()),
    }
}

/// Lance une action d'administration ; `secret` : mot de passe du compte à créer ou à modifier.
#[tauri::command]
pub async fn admin_do(action: String, args: Vec<String>, secret: Option<String>) -> Result<String, String> {
    blocking(move || helper(&action, &args, secret)).await
}

/// Change le mot de passe de son propre compte, avec l'ancien et sans droits d'administrateur (commande passwd).
#[tauri::command]
pub async fn password_change(app: tauri::AppHandle, old: String, new: String) -> Result<(), String> {
    if [&old, &new].iter().any(|s| s.is_empty() || s.len() > 512 || s.chars().any(char::is_control)) { return Err("mot de passe refusé".into()); }
    if new.chars().count() < 8 { return Err("le mot de passe doit avoir au moins 8 caractères".into()); }
    blocking(move || { change_password(&old, &new)?; crate::coffre::compte_change(&app, &old, &new); Ok(()) }).await
}

fn change_password(old: &str, new: &str) -> Result<(), String> {
    let o = run_with("passwd", &[], 30, Some(&format!("{old}\n{new}\n{new}\n")))?;
    if o.status.success() { Ok(()) } else { Err(passwd_error(&format!("{}{}", String::from_utf8_lossy(&o.stderr), String::from_utf8_lossy(&o.stdout)))) }
}

/// Raison donnée par passwd, en français. Toutes les erreurs finissent par « password unchanged » : seul ce qui
/// précède compte, et le nouveau mot de passe n'est demandé qu'une fois l'ancien accepté.
pub fn passwd_error(s: &str) -> String {
    let s = s.to_lowercase();
    if ["bad password", "too simple", "longer password", "too similar", "palindrome", "case changes"].iter().any(|x| s.contains(x)) { "nouveau mot de passe trop simple ou trop proche de l’ancien" }
    else if s.contains("has not been changed") || s.contains("already used") { "ce mot de passe est déjà le vôtre, ou a déjà servi" }
    else if s.contains("authentication") && !s.contains("new password") { "mot de passe actuel incorrect" }
    else { "le système a refusé ce changement" }.into()
}

// ---------------------------------------------------------------- Services

#[derive(Serialize, Debug, PartialEq)]
pub struct Service { pub unit: String, pub description: String, pub failed: bool }

/// « systemctl list-units --output=json » : services en panne d'abord, puis ceux qui tournent.
pub fn parse_services(json: &str) -> Vec<Service> {
    let v: Vec<serde_json::Value> = serde_json::from_str(json).unwrap_or_default();
    let mut l: Vec<Service> = v.iter().filter_map(|u| {
        let s = |k: &str| u[k].as_str().unwrap_or_default();
        let failed = s("active") == "failed";
        (s("load") == "loaded" && (failed || s("sub") == "running")).then(|| Service { unit: s("unit").into(), description: s("description").into(), failed })
    }).collect();
    l.sort_by(|a, b| b.failed.cmp(&a.failed).then_with(|| a.unit.cmp(&b.unit)));
    l
}

#[tauri::command]
pub async fn admin_services() -> Result<Vec<Service>, String> {
    blocking(|| ok_for("systemctl", &["list-units", "--type=service", "--all", "--no-pager", "--output=json"], 15).map(|s| parse_services(&s))).await
}

// ---------------------------------------------------------------- Stockage

#[derive(Serialize)]
pub struct Storage {
    /// Disque du système, en octets.
    pub total: u64,
    pub free: u64,
    /// Dossier personnel.
    pub home: Option<u64>,
    /// Paquets déjà installés, gardés en cache.
    pub cache: u64,
    /// Journaux du système.
    pub logs: u64,
    /// Paquets dont plus rien n'a besoin.
    pub unused: Vec<String>,
}

/// Taille des fichiers d'un dossier, sans suivre les liens ; les dossiers illisibles comptent pour zéro.
fn dir_size(p: &Path) -> u64 {
    std::fs::read_dir(p).into_iter().flatten().flatten().map(|e| match e.metadata() {
        Ok(m) if m.is_dir() => dir_size(&e.path()),
        Ok(m) if m.is_file() => m.len(),
        _ => 0,
    }).sum()
}

/// Paquets que « apt-get -s autoremove » retirerait.
pub fn parse_autoremove(s: &str) -> Vec<String> {
    s.lines().filter_map(|l| l.strip_prefix("Remv ").or_else(|| l.strip_prefix("Purg "))).filter_map(|l| l.split_whitespace().next()).map(str::to_string).collect()
}

/// Deux nombres de « df --output=size,avail ».
pub fn parse_df(s: &str) -> Option<(u64, u64)> {
    let mut n = s.lines().last()?.split_whitespace().map(|x| x.parse::<u64>().ok());
    Some((n.next()??, n.next()??))
}

#[tauri::command]
pub async fn admin_storage() -> Result<Storage, String> {
    blocking(|| {
        let (total, free) = ok_for("df", &["-B1", "--output=size,avail", "/"], 10).ok().and_then(|s| parse_df(&s)).ok_or("taille du disque inconnue")?;
        let home = std::env::var("HOME").ok().and_then(|h| {
            // du renvoie une erreur si un seul dossier est illisible : le total reste bon.
            let o = run_for("du", &["-sx", "--block-size=1", &h], 60).ok()?;
            String::from_utf8_lossy(&o.stdout).split_whitespace().next()?.parse().ok()
        });
        Ok(Storage {
            total, free, home,
            cache: dir_size(Path::new("/var/cache/apt/archives")),
            logs: dir_size(Path::new("/var/log/journal")),
            unused: ok_for("apt-get", &["-s", "autoremove"], 60).map(|s| parse_autoremove(&s)).unwrap_or_default(),
        })
    }).await
}

// ---------------------------------------------------------------- Journal du système

#[derive(Serialize, Debug, PartialEq)]
pub struct LogEntry {
    /// Dernière fois, en millisecondes.
    pub time: u64,
    pub source: String,
    pub text: String,
    pub count: u32,
}

/// « journalctl -o json » (une ligne par message) : messages identiques regroupés, le plus récent d'abord.
pub fn parse_journal(s: &str) -> Vec<LogEntry> {
    let mut l: Vec<LogEntry> = Vec::new();
    for v in s.lines().filter_map(|x| serde_json::from_str::<serde_json::Value>(x).ok()) {
        // Un message qui n'est pas du texte simple arrive sous forme d'octets.
        let text = match &v["MESSAGE"] {
            serde_json::Value::String(t) => t.clone(),
            serde_json::Value::Array(b) => String::from_utf8_lossy(&b.iter().filter_map(|x| x.as_u64().map(|n| n as u8)).collect::<Vec<_>>()).into_owned(),
            _ => continue,
        };
        let text: String = text.trim().chars().take(400).collect();
        if text.is_empty() { continue; }
        let source = v["SYSLOG_IDENTIFIER"].as_str().or(v["_COMM"].as_str()).unwrap_or("système").to_string();
        let time = v["__REALTIME_TIMESTAMP"].as_str().and_then(|t| t.parse::<u64>().ok()).unwrap_or(0) / 1000;
        match l.iter_mut().find(|e| e.source == source && e.text == text) {
            Some(e) => { e.count += 1; e.time = e.time.max(time); }
            None => l.push(LogEntry { time, source, text, count: 1 }),
        }
    }
    l.sort_by_key(|e| std::cmp::Reverse(e.time));
    l.truncate(80);
    l
}

/// Erreurs du système depuis le démarrage (réservées aux administrateurs : mot de passe demandé).
#[tauri::command]
pub async fn admin_journal() -> Result<Vec<LogEntry>, String> {
    blocking(|| helper("journal", &[], None).map(|s| parse_journal(&s))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comptes() {
        let passwd = "root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1::/:/usr/sbin/nologin\nada:x:1000:1000:Ada Lovelace,,,:/home/ada:/bin/bash\nzoe:x:1001:1001:Zoé:/home/zoe:/bin/bash\nrobot:x:1002:1002::/:/bin/false\nnobody:x:65534:65534:nobody:/:/usr/sbin/nologin\n";
        let l = parse_accounts(passwd, "adm:x:4:zoe\nsudo:x:27:ada,bob\n", &["zoe".into()], 1000);
        assert_eq!(l.len(), 2);
        assert_eq!(l[0], Account { login: "ada".into(), name: "Ada Lovelace".into(), admin: true, me: true, online: true });
        assert_eq!(l[1], Account { login: "zoe".into(), name: "Zoé".into(), admin: false, me: false, online: true });
    }

    #[test]
    fn connexion_automatique() {
        let f = |l: &[&str]| parse_autologin(&l.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(f(&["[Seat:*]\nautologin-user=ada\nautologin-user-timeout=0\n", "[Seat:*]\n#autologin-user=x\n"]), Some("ada".into()));
        assert_eq!(f(&["autologin-user=ada", "autologin-user = zoe"]), Some("zoe".into()));
        assert_eq!(f(&["autologin-user=ada", "autologin-user="]), None);
        assert_eq!(f(&["autologin-session=lumen-os"]), None);
    }

    #[test]
    fn pare_feu_services_stockage() {
        assert!(parse_ufw_conf("# x\nENABLED=yes\nLOGLEVEL=low\n") && !parse_ufw_conf("ENABLED=no\n"));
        let s = parse_services(r#"[{"unit":"cups.service","load":"loaded","active":"active","sub":"running","description":"CUPS"},{"unit":"a.service","load":"loaded","active":"active","sub":"exited","description":"A"},{"unit":"x.service","load":"loaded","active":"failed","sub":"failed","description":"X"},{"unit":"y.service","load":"not-found","active":"inactive","sub":"dead","description":"y"}]"#);
        assert_eq!(s.iter().map(|x| (x.unit.as_str(), x.failed)).collect::<Vec<_>>(), [("x.service", true), ("cups.service", false)]);
        assert!(parse_services("pas du json").is_empty());
        assert_eq!(parse_autoremove("Reading…\nRemv libfoo1 [1.0]\nRemv vieux [2]\n"), ["libfoo1", "vieux"]);
        assert_eq!(parse_df("   1B-blocks     Avail\n 100000 25000\n"), Some((100000, 25000)));
        assert_eq!(parse_df("rien\n"), None);
    }

    #[test]
    fn journal() {
        let l = parse_journal("{\"MESSAGE\":\"panne\",\"SYSLOG_IDENTIFIER\":\"kernel\",\"__REALTIME_TIMESTAMP\":\"1000000\"}\n{\"MESSAGE\":[195,169],\"_COMM\":\"x\",\"__REALTIME_TIMESTAMP\":\"3000000\"}\n{\"MESSAGE\":\"panne\",\"SYSLOG_IDENTIFIER\":\"kernel\",\"__REALTIME_TIMESTAMP\":\"2000000\"}\n{\"MESSAGE\":null}\nabîmé\n");
        assert_eq!(l, [LogEntry { time: 3000, source: "x".into(), text: "é".into(), count: 1 }, LogEntry { time: 2000, source: "kernel".into(), text: "panne".into(), count: 2 }]);
    }

    #[test]
    fn actions_et_erreurs() {
        assert!(time_limit("nettoyer").is_some() && time_limit("rm").is_none());
        assert_eq!(helper("rm", &[], None), Err("action inconnue".into()));
        assert_eq!(helper("nom", &["a\nb".into()], None), Err("valeur refusée".into()));
        // Réponses réelles de passwd (LC_ALL=C).
        let end = "passwd: Authentication token manipulation error\npasswd: password unchanged\n";
        assert_eq!(passwd_error(&format!("Current password: {end}")), "mot de passe actuel incorrect");
        assert!(passwd_error(&format!("Current password: New password: Retype new password: You must choose a longer password.\nNew password: Password change has been aborted.\n{end}")).contains("trop simple"));
        assert!(passwd_error(&format!("Current password: New password: Retype new password: The password has not been changed.\nNew password: Password change has been aborted.\n{end}")).contains("déjà"));
    }
}
