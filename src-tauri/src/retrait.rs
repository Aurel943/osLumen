//! Désinstallation d'une appli de l'ordinateur depuis le menu Démarrer. L'interface ne donne que la clé d'une appli de la
//! liste ; son origine (Boutique, paquet du système, programme .exe) est retrouvée ici d'après son fichier .desktop.

use crate::apps_cmd::{fichier, AppsState};
use crate::ctl_cmd::{ok_for, run_for};
use serde::Serialize;
use std::path::Path;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Origine {
    /// « boutique », « paquet », « appimage », « exe », « vital » (Lumen OS en a besoin) ou « inconnue ».
    pub genre: String,
    /// Identifiant Flathub ou nom du paquet.
    pub id: String,
    /// Autres paquets qui partiraient avec.
    pub avec: Vec<String>,
}

/// Paquets sans lesquels l'ordinateur ne démarre plus Lumen OS ; un nom fini par « - » en désigne toute une famille.
/// Les mêmes dans lumen-admin (un test le vérifie), qui a le dernier mot.
const VITAUX: [&str; 20] = ["lumen-os", "lightdm", "openbox", "xserver-xorg", "xserver-xorg-core", "network-manager", "sudo", "polkitd", "pkexec", "lxpolkit",
    "linux-image-", "grub-", "systemd", "dbus", "apt", "flatpak", "pipewire", "wireplumber", "libwebkit2gtk-", "plymouth"];

pub fn vital(paquet: &str) -> bool { VITAUX.iter().any(|v| if v.ends_with('-') { paquet.starts_with(v) } else { paquet == *v }) }

/// Paquets retirés d'après « apt-get -s remove » : lignes « Remv nom [version] ».
pub fn parse_simulation(s: &str) -> Vec<String> {
    s.lines().filter_map(|l| l.strip_prefix("Remv ").or_else(|| l.strip_prefix("Purg "))?.split_whitespace().next().map(|p| p.split(':').next().unwrap_or(p).to_string())).collect()
}

/// « dpkg -S fichier » : « vlc-bin:amd64: /usr/share/applications/vlc.desktop ». Un détournement (« diversion by… ») ne compte pas.
pub fn parse_proprietaire(s: &str) -> Option<String> {
    let p = s.lines().find(|l| !l.starts_with("diversion "))?.split(": /").next()?.split(',').next()?.trim();
    let p = p.split(':').next()?;
    (p.len() > 1 && p.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "+.-".contains(c)) && !p.starts_with('-')).then(|| p.to_string())
}

fn origine(f: &Path) -> Origine {
    let o = |genre: &str, id: String, avec: Vec<String>| Origine { genre: genre.into(), id, avec };
    let chemin = f.to_string_lossy();
    if chemin.contains("/flatpak/exports/") { return o("boutique", f.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(), vec![]); }
    if chemin.contains("/applications/wine/") { return o("exe", String::new(), vec![]); }
    if let Some(id) = crate::installer::id_du_raccourci(f) { return o("appimage", id, vec![]); }
    let vrai = std::fs::canonicalize(f).unwrap_or_else(|_| f.into());
    let Some(p) = ok_for("dpkg", &["-S", &vrai.to_string_lossy()], 10).ok().and_then(|s| parse_proprietaire(&s)) else { return o("inconnue", String::new(), vec![]) };
    let Ok(part) = ok_for("apt-get", &["-s", "remove", &p], 30).map(|s| parse_simulation(&s)) else { return o("inconnue", p, vec![]) };
    if vital(&p) || part.iter().any(|x| vital(x)) { return o("vital", p, vec![]); }
    let avec = part.into_iter().filter(|x| *x != p).collect();
    o("paquet", p, avec)
}

/// D'où vient une appli, et ce qui partirait avec elle.
#[tauri::command(async)]
pub fn appli_origine(state: tauri::State<AppsState>, cle: String) -> Result<Origine, String> {
    if !cfg!(target_os = "linux") { return Err("les applis se retirent dans les réglages de l’ordinateur".into()); }
    let (_, f) = fichier(&state, &cle).ok_or("application introuvable")?;
    Ok(origine(&f))
}

/// Retire une appli. Celles du système demandent le mot de passe d'un administrateur (lumen-admin).
#[tauri::command]
pub async fn appli_retirer(app: tauri::AppHandle, state: tauri::State<'_, AppsState>, cle: String) -> Result<(), String> {
    if !cfg!(target_os = "linux") { return Err("les applis se retirent dans les réglages de l’ordinateur".into()); }
    let (_, f) = fichier(&state, &cle).ok_or("application introuvable")?;
    let o = { let f = f.clone(); tauri::async_runtime::spawn_blocking(move || origine(&f)).await.map_err(|e| e.to_string())? };
    match o.genre.as_str() {
        "boutique" if !crate::store_cmd::valid_id(&o.id) => Err("appli inconnue".into()),
        "boutique" if f.starts_with("/var/lib/flatpak") => tauri::async_runtime::spawn_blocking(move || {
            let r = run_for("flatpak", &["uninstall", "--system", "-y", "--noninteractive", &o.id], 600)?;
            if r.status.success() { Ok(()) } else { Err("désinstallation impossible : elle est installée pour tout l’ordinateur".to_string()) }
        }).await.map_err(|e| e.to_string())?,
        "boutique" => crate::store_cmd::store_remove(o.id).await,
        "paquet" => crate::admin_cmd::admin_do("desinstaller".into(), vec![o.id], None).await.map(|_| ()),
        "appimage" => tauri::async_runtime::spawn_blocking(move || crate::installer::retirer(&app, &o.id)).await.map_err(|e| e.to_string())?,
        "exe" => crate::exe_cmd::exe_tool(app, "uninstaller".into()),
        "vital" => Err("Lumen OS a besoin de cette appli".into()),
        _ => Err("cette appli n’a pas été installée par le système : elle se retire là d’où elle vient".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ce_qui_part() {
        assert_eq!(parse_simulation("Reading package lists...\nRemv vlc [3.0.20]\nRemv libvlc5:amd64 [3.0.20] [vlc:amd64 ]\nInst x\n"), ["vlc", "libvlc5"]);
        assert_eq!(parse_proprietaire("vlc-bin:amd64: /usr/share/applications/vlc.desktop\n").as_deref(), Some("vlc-bin"));
        assert_eq!(parse_proprietaire("diversion by x from: /a\nfoo, bar: /usr/share/applications/f.desktop").as_deref(), Some("foo"));
        assert_eq!(parse_proprietaire("--purge: /x"), None);
        assert_eq!(parse_proprietaire(""), None);
    }

    #[test]
    fn paquets_vitaux() {
        assert!(vital("lumen-os") && vital("grub-efi-amd64") && vital("linux-image-6.12.0-amd64") && vital("libwebkit2gtk-4.1-0"));
        assert!(!vital("vlc") && !vital("lumen-os-x") && !vital("aptitude"));
        let h = include_str!("../../linux/lumen-admin");
        let l = h.lines().find(|l| l.starts_with("VITAUX=")).expect("liste absente de lumen-admin");
        for v in VITAUX { let v = if v.ends_with('-') { format!("{v}[a-z0-9.+-]+") } else { v.to_string() }; assert!(l.contains(&format!("|{v}|")), "{v} manque dans lumen-admin"); }
    }

    #[test]
    fn origines_sans_paquet() {
        assert_eq!(origine(Path::new("/home/a/.local/share/flatpak/exports/share/applications/org.gimp.GIMP.desktop")).id, "org.gimp.GIMP");
        assert_eq!(origine(Path::new("/home/a/.local/share/applications/wine/Programs/Jeu.desktop")).genre, "exe");
        assert_eq!(origine(Path::new("/home/a/.local/share/applications/lumen.appimage.obsidian.desktop")), Origine { genre: "appimage".into(), id: "obsidian".into(), avec: vec![] });
        assert_eq!(origine(Path::new("/home/a/.local/share/applications/rien.desktop")).genre, "inconnue");
    }
}
