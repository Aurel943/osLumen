//! Clavier, langue et fuseau horaire de la session Lumen OS (Linux).
//! Le clavier change tout de suite, pour l'utilisateur (setxkbmap) ; la langue du système, le fuseau horaire et le
//! clavier de l'écran de connexion passent par lumen-regler, lancé avec pkexec (mot de passe demandé une fois).

use crate::ctl_cmd::{ok_for, run_for};
use serde::Serialize;

const HELPER: &str = "/usr/libexec/lumen-os/lumen-regler";

fn in_session() -> bool { cfg!(target_os = "linux") && std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") }

#[derive(Serialize)]
pub struct Region {
    pub layout: String,
    pub variant: String,
    /// Langue des applis (« fr_FR.UTF-8 ») et langues que le système connaît.
    pub lang: String,
    pub langs: Vec<String>,
    pub timezone: String,
    /// Langue, fuseau et écran de connexion réglables ici.
    pub system: bool,
    /// Heure réglée par Internet ; None : aucun service ne sait le faire ici.
    pub ntp: Option<bool>,
    /// L'heure vient d'être vérifiée par Internet.
    pub sync: bool,
}

/// « setxkbmap -query » → (disposition, variante) ; la première si plusieurs sont actives.
pub fn parse_xkb(s: &str) -> (String, String) {
    let get = |k: &str| s.lines().find_map(|l| l.strip_prefix(k)).unwrap_or_default().trim().split(',').next().unwrap_or_default().to_string();
    (get("layout:"), get("variant:"))
}

/// Langues UTF-8 de /usr/share/i18n/SUPPORTED.
pub fn parse_supported(s: &str) -> Vec<String> {
    s.lines().filter_map(|l| l.split_whitespace().next()).filter(|l| l.ends_with(".UTF-8")).map(str::to_string).collect()
}

/// « timedatectl show » → (heure automatique ou None si impossible, heure vérifiée).
pub fn parse_ntp(s: &str) -> (Option<bool>, bool) {
    let oui = |k: &str| s.lines().any(|l| l.trim() == format!("{k}=yes"));
    (oui("CanNTP").then(|| oui("NTP")), oui("NTPSynchronized"))
}
/// « 2026-12-24T18:05 », comme le donne un champ de date.
pub fn valid_heure(s: &str) -> bool { s.len() == 16 && s.bytes().enumerate().all(|(i, c)| match i { 4 | 7 => c == b'-', 10 => c == b'T', 13 => c == b':', _ => c.is_ascii_digit() }) }

fn valid_xkb(s: &str) -> bool { s.len() < 32 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') && !s.starts_with('-') }

#[tauri::command]
pub async fn region_get() -> Option<Region> {
    if !in_session() { return None; }
    tauri::async_runtime::spawn_blocking(|| {
        let (layout, variant) = parse_xkb(&ok_for("setxkbmap", &["-query"], 5).unwrap_or_default());
        let timezone = ok_for("timedatectl", &["show", "-p", "Timezone", "--value"], 5).map(|s| s.trim().to_string())
            .or_else(|_| std::fs::read_to_string("/etc/timezone").map(|s| s.trim().to_string())).unwrap_or_default();
        let (ntp, sync) = parse_ntp(&ok_for("timedatectl", &["show", "-p", "CanNTP", "-p", "NTP", "-p", "NTPSynchronized"], 5).unwrap_or_default());
        Region {
            layout, variant, timezone, ntp, sync,
            lang: std::env::var("LC_ALL").or_else(|_| std::env::var("LANG")).unwrap_or_default(),
            langs: parse_supported(&std::fs::read_to_string("/usr/share/i18n/SUPPORTED").unwrap_or_default()),
            system: std::path::Path::new(HELPER).exists() && crate::exe_cmd::which("pkexec").is_some(),
        }
    }).await.ok()
}

/// Disposition du clavier, tout de suite et pour cette session.
#[tauri::command]
pub async fn keyboard_set(layout: String, variant: String) -> Result<(), String> {
    if !in_session() { return Err("le clavier se règle dans les réglages de l’ordinateur".into()); }
    if layout.is_empty() || !valid_xkb(&layout) || !valid_xkb(&variant) { return Err("clavier inconnu".into()); }
    tauri::async_runtime::spawn_blocking(move || ok_for("setxkbmap", &["-layout", &layout, "-variant", &variant], 8).map(|_| ()).map_err(|_| "clavier inconnu du système".into()))
        .await.map_err(|e| e.to_string())?
}

/// Réglage du système entier : « langue » (fr_FR.UTF-8), « fuseau » (Europe/Paris), « heure-auto » (oui, non), « heure » ou « clavier » (disposition, variante).
#[tauri::command]
pub async fn system_region_set(kind: String, value: String, extra: Option<String>) -> Result<(), String> {
    if !in_session() { return Err("non disponible ici".into()); }
    let extra = extra.unwrap_or_default();
    let ok = match kind.as_str() {
        "langue" => value.ends_with(".UTF-8") && valid_xkb(value.trim_end_matches(".UTF-8").replace('@', "").as_str()),
        "fuseau" => !value.contains("..") && !value.starts_with(['/', '-']) && value.chars().all(|c| c.is_ascii_alphanumeric() || "/_+-".contains(c)),
        "heure-auto" => value == "oui" || value == "non",
        "heure" => valid_heure(&value),
        "clavier" => valid_xkb(&value) && valid_xkb(&extra),
        _ => false,
    };
    if !ok || value.is_empty() { return Err("valeur inconnue".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let o = run_for("pkexec", &[HELPER, &kind, &value, &extra], 300)?;
        match o.status.code() {
            Some(0) => Ok(()),
            Some(126) | Some(127) => Err("mot de passe refusé ou demande annulée".into()),
            _ => Err(String::from_utf8_lossy(&o.stderr).lines().last().unwrap_or("échec").to_string()),
        }
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn heure() {
        assert_eq!(parse_ntp("CanNTP=yes\nNTP=no\nNTPSynchronized=no\n"), (Some(false), false));
        assert_eq!(parse_ntp("CanNTP=yes\nNTP=yes\nNTPSynchronized=yes\n"), (Some(true), true));
        assert_eq!(parse_ntp("CanNTP=no\nNTP=no\n"), (None, false));
        assert!(valid_heure("2026-12-24T18:05") && !valid_heure("2026-12-24 18:05") && !valid_heure("--adjust-system-c"));
    }

    #[test]
    fn clavier_et_langues() {
        assert_eq!(parse_xkb("rules:      evdev\nmodel:      pc105\nlayout:     fr,us\nvariant:    oss,\n"), ("fr".into(), "oss".into()));
        assert_eq!(parse_xkb("layout:     de\n"), ("de".into(), String::new()));
        assert_eq!(parse_supported("fr_FR.UTF-8 UTF-8\nfr_FR ISO-8859-1\nde_DE.UTF-8 UTF-8\n"), ["fr_FR.UTF-8", "de_DE.UTF-8"]);
        assert!(valid_xkb("bepo") && valid_xkb("") && !valid_xkb("-print") && !valid_xkb("fr;reboot"));
    }
}
