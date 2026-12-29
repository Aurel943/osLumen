//! Pilotes du matériel : ce qui n'en a pas (lu dans /sys, sans droits), pilote officiel NVIDIA et pilotes plus récents
//! (par `pkexec lumen-pilotes`).

use serde::Serialize;
use std::path::{Path, PathBuf};

const HELPER: &str = "/usr/libexec/lumen-os/lumen-pilotes";

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Appareil {
    /// Adresse PCI (« 0000:01:00.0 »).
    pub id: String,
    pub nom: String,
    /// « reseau », « affichage » ou « son ».
    pub genre: &'static str,
    /// Pilote du noyau ; vide : aucun.
    pub pilote: String,
    /// Il a un pilote et celui-ci a bien démarré.
    pub marche: bool,
    nvidia: bool,
}

#[derive(Serialize, Debug)]
pub struct Pilotes {
    pub appareils: Vec<Appareil>,
    /// Pilote officiel NVIDIA : None sans carte NVIDIA ou sur un autre processeur ; « » : pilote libre ; « pret » ;
    /// « cle » : clé à confirmer au redémarrage ; « echec » : installé mais refusé par le noyau.
    pub nvidia: Option<String>,
    /// Noyau et pilotes du dépôt « backports » installés.
    pub recents: bool,
    /// Un noyau plus récent que celui en cours attend le redémarrage.
    pub redemarrer: bool,
    /// Les changements de pilotes sont possibles ici (système installé, outil présent).
    pub modifiable: bool,
}

fn lire(p: PathBuf) -> String { std::fs::read_to_string(p).unwrap_or_default().trim().to_string() }

fn genre(classe: &str) -> Option<&'static str> {
    match classe.trim_start_matches("0x").get(..4)? {
        "0200" | "0280" => Some("reseau"),
        "0300" | "0302" | "0380" => Some("affichage"),
        "0401" | "0403" => Some("son"),
        _ => None,
    }
}

/// Cartes réseau, graphiques et son de `/sys/bus/pci/devices`.
fn appareils(pci: &Path) -> Vec<Appareil> {
    let mut l: Vec<Appareil> = std::fs::read_dir(pci).into_iter().flatten().flatten().filter_map(|e| {
        let d = e.path();
        let genre = genre(&lire(d.join("class")))?;
        let pilote = std::fs::read_link(d.join("driver")).ok().and_then(|p| Some(p.file_name()?.to_string_lossy().into_owned())).unwrap_or_default();
        // Un pilote présent mais sans son micrologiciel ne crée ni interface réseau ni écran. Pour le reste (virtio, pilote
        // NVIDIA, qui les rangent ailleurs), avoir un pilote suffit.
        let cree = match (genre, pilote.as_str()) {
            (_, "") => false,
            ("reseau", "iwlwifi") => d.join("net").is_dir(),
            ("affichage", "nouveau" | "i915" | "xe" | "amdgpu" | "radeon") => d.join("drm").is_dir(),
            _ => true,
        };
        Some(Appareil { id: e.file_name().to_string_lossy().into_owned(), nom: String::new(), genre, marche: cree, pilote, nvidia: genre == "affichage" && lire(d.join("vendor")) == "0x10de" })
    }).collect();
    l.sort_by(|a, b| a.id.cmp(&b.id));
    l
}

/// Nom donné par « lspci -D -mm » : `0000:01:00.0 "VGA compatible controller" "NVIDIA Corporation" "TU117 [GeForce GTX 1650]" …`.
fn nom(lspci: &str, id: &str) -> Option<String> {
    let c: Vec<&str> = lspci.lines().find_map(|l| l.strip_prefix(id))?.split('"').collect();
    let (marque, modele) = (c.get(3)?, c.get(5)?);
    // Le nom commercial, quand il est donné entre crochets.
    let m = modele.rfind('[').and_then(|i| modele[i + 1..].strip_suffix(']')).unwrap_or(modele);
    Some(format!("{} {m}", marque.split([' ', ',']).next().unwrap_or(marque)))
}

/// Noyaux de /boot, du plus ancien au plus récent.
fn version(k: &str) -> Vec<u32> { k.split(|c: char| !c.is_ascii_digit()).filter(|s| !s.is_empty()).map_while(|s| s.parse().ok()).take(4).collect() }

fn etat() -> Pilotes {
    let mut l = appareils(Path::new("/sys/bus/pci/devices"));
    if !l.is_empty() {
        let noms = crate::ctl_cmd::ok_for("lspci", &["-D", "-mm"], 5).unwrap_or_default();
        for a in &mut l {
            a.nom = nom(&noms, &a.id).unwrap_or_else(|| match a.genre { "reseau" => "Carte réseau", "son" => "Carte son", _ => "Carte graphique" }.into());
        }
    }
    let nvidia = (cfg!(target_arch = "x86_64") && l.iter().any(|a| a.nvidia)).then(|| lire("/var/lib/lumen-os/nvidia".into()));
    let actuel = lire("/proc/sys/kernel/osrelease".into());
    let noyaux: Vec<String> = std::fs::read_dir("/boot").into_iter().flatten().flatten().filter_map(|e| Some(e.file_name().to_str()?.strip_prefix("vmlinuz-")?.to_string())).collect();
    Pilotes {
        nvidia,
        recents: Path::new("/var/lib/lumen-os/pilotes-recents").exists(),
        redemarrer: noyaux.iter().any(|k| version(k) > version(&actuel)),
        modifiable: Path::new(HELPER).exists() && !Path::new("/run/live/medium").is_dir(),
        appareils: l,
    }
}

/// None hors de Linux.
#[tauri::command]
pub async fn pilotes_etat() -> Option<Pilotes> {
    if !cfg!(target_os = "linux") { return None; }
    tauri::async_runtime::spawn_blocking(etat).await.ok()
}

/// « nvidia », « libre » ou « recents ». Rend le code à taper au redémarrage, si la carte mère en demande un.
#[tauri::command]
pub async fn pilotes_action(action: String) -> Result<Option<String>, String> {
    if !["nvidia", "libre", "recents"].contains(&action.as_str()) { return Err("action inconnue".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let o = crate::ctl_cmd::run_for("pkexec", &[HELPER, &action], 3600)?;
        match o.status.code() {
            Some(0) => Ok(code(&String::from_utf8_lossy(&o.stdout))),
            Some(126) | Some(127) => Err("mot de passe refusé ou demande annulée".to_string()),
            _ => Err(String::from_utf8_lossy(&o.stderr).lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("erreur inconnue").trim().to_string()),
        }
    }).await.map_err(|e| e.to_string())?
}

fn code(s: &str) -> Option<String> { s.lines().rev().find_map(|l| l.strip_prefix("code ")).filter(|c| c.len() == 8 && c.bytes().all(|b| b.is_ascii_digit())).map(str::to_string) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noms_et_codes() {
        let l = "0000:01:00.0 \"VGA compatible controller\" \"NVIDIA Corporation\" \"TU117M [GeForce GTX 1650 Mobile]\" -ra1 \"Dell\" \"Device 0906\"\n0000:02:00.0 \"Network controller\" \"MEDIATEK Corp.\" \"MT7922 802.11ax PCI Express Wireless Network Adapter\" \"\" \"\"\n0000:03:00.0 \"Network controller\" \"Intel Corporation\" \"Device 7f70\" \"\" \"\"";
        assert_eq!(nom(l, "0000:01:00.0").as_deref(), Some("NVIDIA GeForce GTX 1650 Mobile"));
        assert_eq!(nom(l, "0000:02:00.0").as_deref(), Some("MEDIATEK MT7922 802.11ax PCI Express Wireless Network Adapter"));
        assert_eq!(nom(l, "0000:03:00.0").as_deref(), Some("Intel Device 7f70"));
        assert_eq!(nom(l, "0000:09:00.0"), None);
        assert_eq!(code("Lecture…\ncode 01234567\n").as_deref(), Some("01234567"));
        assert_eq!(code("code 12; rm\ncode abc"), None);
    }

    #[test]
    fn noyaux_compares() {
        assert!(version("7.3.8+deb13-amd64") > version("6.12.117+deb13-amd64"));
        assert!(version("6.12.122+deb13-amd64") > version("6.12.117+deb13-amd64"));
        assert!(version("6.12.117+deb13-amd64") <= version("6.12.117+deb13-amd64"));
    }

    #[cfg(unix)]
    #[test]
    fn appareils_sans_pilote() {
        let t = std::env::temp_dir().join(format!("lumen-pci-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&t);
        let pose = |id: &str, classe: &str, marque: &str, pilote: &str, dossier: &str| {
            let d = t.join("pci").join(id);
            std::fs::create_dir_all(&d).unwrap();
            std::fs::write(d.join("class"), classe).unwrap();
            std::fs::write(d.join("vendor"), marque).unwrap();
            if !pilote.is_empty() { std::os::unix::fs::symlink(format!("../../drivers/{pilote}"), d.join("driver")).unwrap(); }
            if !dossier.is_empty() { std::fs::create_dir(d.join(dossier)).unwrap(); }
        };
        pose("0000:00:02.0", "0x030000\n", "0x8086\n", "i915", "drm");
        pose("0000:01:00.0", "0x030200\n", "0x10de\n", "nouveau", "");
        pose("0000:02:00.0", "0x028000\n", "0x8086\n", "iwlwifi", "");
        pose("0000:03:00.0", "0x028000\n", "0x14c3\n", "", "");
        pose("0000:04:00.0", "0x020000\n", "0x1af4\n", "virtio-pci", "");
        pose("0000:05:00.0", "0x060400\n", "0x8086\n", "", "");
        let l = appareils(&t.join("pci"));
        std::fs::remove_dir_all(&t).unwrap();
        assert_eq!(l.iter().map(|a| (a.genre, a.pilote.as_str(), a.marche)).collect::<Vec<_>>(),
            [("affichage", "i915", true), ("affichage", "nouveau", false), ("reseau", "iwlwifi", false), ("reseau", "", false), ("reseau", "virtio-pci", true)]);
        assert!(l[1].nvidia && !l[0].nvidia);
    }
}
