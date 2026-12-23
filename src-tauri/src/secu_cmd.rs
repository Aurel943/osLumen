//! État des protections de l'ordinateur, lu sans droits particuliers (session Lumen OS, Linux).

use crate::ctl_cmd::ok_for;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Protections {
    /// Pare-feu actif (None : pas installé).
    pub firewall: Option<bool>,
    /// Correctifs de sécurité installés tout seuls (None : pas installé).
    pub auto_updates: Option<bool>,
    /// Confinement des programmes par le noyau (AppArmor).
    pub apparmor: bool,
    /// Pages web et interface isolées du reste de l'ordinateur (bac à sable de WebKit).
    pub isolation: bool,
    /// Démarrage sécurisé (None : ordinateur sans UEFI).
    pub secure_boot: Option<bool>,
    /// Disque du système chiffré (None : inconnu, ou mode essai).
    pub encrypted: Option<bool>,
    /// Sites dangereux connus du Navigateur (0 : liste pas encore téléchargée) ; null : protection coupée.
    pub sites: Option<usize>,
}

/// « apt-config dump » : les correctifs s'installent-ils seuls ? La dernière ligne compte.
pub fn parse_periodic(s: &str) -> bool {
    s.lines().filter_map(|l| l.strip_prefix("APT::Periodic::Unattended-Upgrade \"")).next_back().is_some_and(|v| !v.starts_with('0') && !v.starts_with('"'))
}

/// Variable UEFI « SecureBoot » : quatre octets d'attributs, puis 1 si le démarrage sécurisé est actif.
pub fn parse_secure_boot(b: &[u8]) -> bool { b.len() == 5 && b[4] == 1 }

#[tauri::command]
pub async fn protections(app: tauri::AppHandle) -> Option<Protections> {
    if std::env::var("LUMEN_SESSION").map_or(true, |v| v != "1") { return None; }
    let sites = crate::web_cmd::dangers_bloques(&app).then(|| crate::sites::infos().count);
    tauri::async_runtime::spawn_blocking(move || {
        let efi = std::path::Path::new("/sys/firmware/efi/efivars").is_dir();
        let root = ok_for("findmnt", &["-no", "SOURCE", "/"], 5).unwrap_or_default().trim().split('[').next().unwrap_or_default().to_string();
        Protections {
            firewall: std::fs::read_to_string("/etc/ufw/ufw.conf").ok().map(|s| crate::admin_cmd::parse_ufw_conf(&s)),
            auto_updates: crate::exe_cmd::which("unattended-upgrade").map(|_| parse_periodic(&ok_for("apt-config", &["dump"], 10).unwrap_or_default())),
            apparmor: std::fs::read_to_string("/sys/module/apparmor/parameters/enabled").is_ok_and(|s| s.trim() == "Y"),
            isolation: std::env::var("WEBKIT_FORCE_SANDBOX").is_ok_and(|v| v == "1"),
            secure_boot: efi.then(|| std::fs::read("/sys/firmware/efi/efivars/SecureBoot-8be4df61-93ca-11d2-aa0d-00e098032b8c").is_ok_and(|b| parse_secure_boot(&b))),
            sites,
            encrypted: root.starts_with("/dev/").then(|| ok_for("lsblk", &["-sno", "TYPE", &root], 5).ok()).flatten().map(|s| s.lines().any(|l| l.contains("crypt"))),
        }
    }).await.ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protections_lues() {
        assert!(parse_periodic("APT::Periodic::Update-Package-Lists \"1\";\nAPT::Periodic::Unattended-Upgrade \"1\";\n"));
        assert!(!parse_periodic("APT::Periodic::Unattended-Upgrade \"1\";\nAPT::Periodic::Unattended-Upgrade \"0\";\n"));
        assert!(!parse_periodic("") && !parse_periodic("APT::Periodic::Unattended-Upgrade \"\";"));
        assert!(parse_secure_boot(&[6, 0, 0, 0, 1]) && !parse_secure_boot(&[6, 0, 0, 0, 0]) && !parse_secure_boot(&[]));
    }
}
