//! « Tester mon ordinateur » : ce que le système sait du matériel (lu dans /sys et /proc, sans droits), et essai de la
//! mise en veille. Rien ici ne donne de numéro de série, d'adresse ni de nom de réseau : le rapport est fait pour être envoyé.

use serde::Serialize;
use std::path::Path;

#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Materiel {
    /// « LENOVO ThinkPad X1 Carbon Gen 9 » ; vide si la carte mère ne le dit pas.
    pub modele: String,
    pub bios: String,
    /// Ordinateur à écran repliable : batterie, Wi-Fi, caméra et pavé tactile sont attendus.
    pub portable: bool,
    /// Machine virtuelle : « qemu », « apple », « vmware »… ; vide sur un vrai ordinateur.
    pub virtuel: String,
    pub processeur: &'static str,
    pub noyau: String,
    pub uefi: bool,
    /// Version publiée de Lumen OS.
    pub version: Option<u32>,
    pub pave: bool,
    pub tactile: bool,
    /// Appareils USB dont aucune partie n'a de pilote.
    pub usb: Vec<Usb>,
    /// Une carte graphique peut dessiner (nœud de rendu).
    pub rendu: bool,
    /// Capacité restante de la batterie, en % de celle d'origine.
    pub batterie: Option<u32>,
    pub veille: Veille,
    /// Change à chaque démarrage : reconnaît un ordinateur qu'il a fallu éteindre de force pendant l'essai de veille.
    pub demarrage: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Usb { pub nom: String, /** « reseau », « bluetooth », « son », « camera » ou « autre ». */ pub genre: &'static str }

#[derive(Serialize, Debug, Default, PartialEq)]
pub struct Veille {
    pub possible: bool,
    /// « deep » (tout s'éteint sauf la mémoire) ou « s2idle » (veille légère des portables récents).
    pub mode: String,
}

fn lire(p: impl AsRef<Path>) -> String { std::fs::read_to_string(p).unwrap_or_default().trim().to_string() }

/// Marque et modèle, sans les textes de remplissage laissés par certains fabricants.
fn modele(dmi: &Path) -> String {
    let l = |n: &str| {
        let t: String = lire(dmi.join(n)).chars().filter(|c| !c.is_control()).take(60).collect();
        let b = t.to_lowercase();
        let vide = ["to be filled", "default string", "system manufacturer", "system product name", "system version", "not applicable", "not specified", "invalid", "o.e.m", "unknown", "none"].iter().any(|x| b.contains(x));
        if vide { String::new() } else { t }
    };
    let (marque, produit, version) = (l("sys_vendor"), l("product_name"), l("product_version"));
    // Lenovo met un code dans le nom (« 20XW0026FR ») et le vrai nom dans la version.
    let nom = if marque.eq_ignore_ascii_case("lenovo") && version.contains(' ') { version } else { produit };
    let nom = if nom.is_empty() { l("board_name") } else { nom };
    if nom.to_lowercase().starts_with(&marque.to_lowercase()) { nom } else { format!("{marque} {nom}").trim().to_string() }
}

/// Types de boîtier de la norme SMBIOS : portable, ultraportable, tablette, convertible…
fn portable(chassis: &str) -> bool { matches!(chassis, "8" | "9" | "10" | "11" | "14" | "30" | "31" | "32") }

/// Pavé tactile et écran tactile, d'après /proc/bus/input/devices.
fn pointeurs(entrees: &str) -> (bool, bool) {
    let n: Vec<String> = entrees.lines().filter_map(|l| l.strip_prefix("N: Name=")).map(str::to_lowercase).collect();
    let a = |mots: &[&str]| n.iter().any(|x| mots.iter().any(|m| x.contains(m)));
    (a(&["touchpad", "trackpad", "glidepoint", "clickpad"]), a(&["touchscreen", "touch screen"]))
}

/// Appareils USB sans aucun pilote. Un lecteur d'empreintes ou une clé de sécurité n'en a jamais besoin d'un du noyau : ils
/// sortent en « autre », à signaler sans parler de panne.
fn usb_sans_pilote(racine: &Path) -> Vec<Usb> {
    let mut l: Vec<(String, Usb)> = std::fs::read_dir(racine).into_iter().flatten().flatten().filter_map(|e| {
        let nom = e.file_name().to_string_lossy().into_owned();
        if nom.contains(':') || nom.starts_with("usb") { return None; }
        let d = e.path();
        let parties: Vec<_> = std::fs::read_dir(&d).ok()?.flatten().filter(|p| p.file_name().to_string_lossy().starts_with(&format!("{nom}:"))).map(|p| p.path()).collect();
        if parties.is_empty() || parties.iter().any(|p| p.join("driver").exists()) { return None; }
        let classe = |c: &str| parties.iter().any(|p| lire(p.join("bInterfaceClass")) == c);
        let produit: String = lire(d.join("product")).chars().filter(|c| !c.is_control()).take(60).collect();
        let b = produit.to_lowercase();
        let genre = if ["wlan", "wi-fi", "wifi", "802.11", "wireless lan"].iter().any(|m| b.contains(m)) || classe("02") { "reseau" }
            else if classe("e0") || b.contains("bluetooth") { "bluetooth" }
            else if classe("0e") { "camera" } else if classe("01") { "son" } else { "autre" };
        let code = format!("{}:{}", lire(d.join("idVendor")), lire(d.join("idProduct")));
        Some((nom, Usb { nom: if produit.is_empty() { code } else { format!("{produit} ({code})") }, genre }))
    }).collect();
    l.sort_by(|a, b| a.0.cmp(&b.0));
    l.into_iter().map(|x| x.1).collect()
}

/// Capacité actuelle de la batterie par rapport à celle d'origine.
fn batterie(racine: &Path) -> Option<u32> {
    std::fs::read_dir(racine).ok()?.flatten().find_map(|e| {
        let d = e.path();
        // Souris et casques sans fil ont aussi une batterie (« scope » : Device).
        if lire(d.join("type")) != "Battery" || lire(d.join("scope")) == "Device" { return None; }
        ["energy", "charge"].iter().find_map(|k| {
            let v = |s: &str| lire(d.join(format!("{k}_full{s}"))).parse::<u64>().ok().filter(|x| *x > 0);
            Some((v("")? * 100 / v("_design")?).min(100) as u32)
        })
    })
}

/// « s2idle [deep] » : le mode entre crochets est celui qui servira.
fn veille(power: &Path) -> Veille {
    let modes = lire(power.join("mem_sleep"));
    Veille {
        possible: lire(power.join("state")).split_whitespace().any(|m| m == "mem"),
        mode: modes.split('[').nth(1).and_then(|m| m.split(']').next()).unwrap_or_default().to_string(),
    }
}

#[cfg(target_os = "linux")]
fn etat() -> Materiel {
    let dmi = Path::new("/sys/class/dmi/id");
    let virt = crate::ctl_cmd::run_for("systemd-detect-virt", &[], 5).map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default();
    let (pave, tactile) = pointeurs(&lire("/proc/bus/input/devices"));
    let batterie = batterie(Path::new("/sys/class/power_supply"));
    Materiel {
        modele: modele(dmi), bios: lire(dmi.join("bios_version")).chars().take(40).collect(),
        portable: portable(&lire(dmi.join("chassis_type"))),
        virtuel: if virt == "none" { String::new() } else { virt },
        processeur: std::env::consts::ARCH, noyau: lire("/proc/sys/kernel/osrelease"),
        uefi: Path::new("/sys/firmware/efi").is_dir(), version: crate::maj_cmd::build_number(),
        pave, tactile, batterie,
        usb: usb_sans_pilote(Path::new("/sys/bus/usb/devices")),
        rendu: std::fs::read_dir("/dev/dri").into_iter().flatten().flatten().any(|e| e.file_name().to_string_lossy().starts_with("renderD")),
        veille: veille(Path::new("/sys/power")), demarrage: lire("/proc/sys/kernel/random/boot_id"),
    }
}

/// None hors de Linux.
#[tauri::command]
pub async fn test_materiel() -> Option<Materiel> {
    #[cfg(target_os = "linux")]
    { tauri::async_runtime::spawn_blocking(etat).await.ok() }
    #[cfg(not(target_os = "linux"))]
    None
}

// ---------------------------------------------------------------- Mise en veille

#[derive(Serialize, Debug, PartialEq)]
pub struct Sommeil {
    /// Secondes réellement passées en veille.
    pub duree: u64,
    /// Veille légère : le processeur a-t-il atteint son repos profond ? None : l'ordinateur ne le dit pas.
    pub profond: Option<bool>,
}

/// Temps passé endormi depuis le démarrage (ms) : une horloge du noyau compte la veille, l'autre non.
#[cfg(target_os = "linux")]
fn endormi() -> i64 {
    let h = |c| { let mut t: libc::timespec = unsafe { std::mem::zeroed() }; unsafe { libc::clock_gettime(c, &mut t); } t.tv_sec as i64 * 1000 + t.tv_nsec as i64 / 1_000_000 };
    h(libc::CLOCK_BOOTTIME) - h(libc::CLOCK_MONOTONIC)
}

/// Demande la veille, puis attend le réveil. `endormi` donne le temps total de sommeil ; `patience` : attente maximale, éveillé.
#[cfg(target_os = "linux")]
fn dormir(demander: impl FnOnce() -> Result<(), String>, endormi: impl Fn() -> i64, stats: &Path, patience: std::time::Duration) -> Result<Sommeil, String> {
    let (avant, echecs) = (endormi(), lire(stats.join("fail")));
    demander()?;
    // Cette horloge s'arrête pendant la veille : l'attente ne compte que le temps éveillé.
    let fin = std::time::Instant::now() + patience;
    while std::time::Instant::now() < fin {
        std::thread::sleep(std::time::Duration::from_millis(200));
        let d = endormi() - avant;
        // Les deux horloges se lisent l'une après l'autre : un écart de quelques millisecondes n'est pas une veille.
        if d > 500 { return Ok(Sommeil { duree: (d as u64 + 500) / 1000, profond: lire(stats.join("last_hw_sleep")).parse::<u64>().ok().map(|x| x > 0) }); }
        if lire(stats.join("fail")) != echecs {
            let qui = lire(stats.join("last_failed_dev")).lines().next().unwrap_or_default().to_string();
            return Err(if qui.is_empty() { "un appareil a refusé de s’endormir".into() } else { format!("un appareil a refusé de s’endormir ({qui})") });
        }
    }
    Err("l’ordinateur ne s’est pas endormi".into())
}

/// Endort l'ordinateur ; rend la main au réveil. L'écran se verrouille comme pour toute mise en veille.
#[tauri::command]
pub async fn test_veille() -> Result<Sommeil, String> {
    if !crate::lock_cmd::in_session() { return Err("disponible seulement dans la session Lumen OS".into()); }
    #[cfg(target_os = "linux")]
    { tauri::async_runtime::spawn_blocking(|| dormir(|| crate::ctl_cmd::ok_for("systemctl", &["suspend"], 20).map(|_| ()), endormi, Path::new("/sys/power/suspend_stats"), std::time::Duration::from_secs(40))).await.map_err(|e| e.to_string())? }
    #[cfg(not(target_os = "linux"))]
    Err("indisponible sur ce système".into())
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::fs::{create_dir_all, write};
    use std::time::Duration;

    #[test]
    fn modele_de_l_ordinateur() {
        let d = tempfile::tempdir().unwrap();
        let pose = |l: &[(&str, &str)]| { for n in ["sys_vendor", "product_name", "product_version", "board_name"] { let _ = std::fs::remove_file(d.path().join(n)); } for (n, v) in l { write(d.path().join(n), format!("{v}\n")).unwrap(); } modele(d.path()) };
        assert_eq!(pose(&[("sys_vendor", "LENOVO"), ("product_name", "20XW0026FR"), ("product_version", "ThinkPad X1 Carbon Gen 9")]), "LENOVO ThinkPad X1 Carbon Gen 9");
        assert_eq!(pose(&[("sys_vendor", "Dell Inc."), ("product_name", "XPS 13 9310"), ("product_version", "Not Specified")]), "Dell Inc. XPS 13 9310");
        assert_eq!(pose(&[("sys_vendor", "HP"), ("product_name", "HP EliteBook 840 G8")]), "HP EliteBook 840 G8");
        assert_eq!(pose(&[("sys_vendor", "To Be Filled By O.E.M."), ("product_name", "System Product Name"), ("board_name", "B550M PRO")]), "B550M PRO");
        assert_eq!(pose(&[]), "");
        assert!(portable("10") && portable("31") && !portable("3") && !portable(""));
    }

    #[test]
    fn pave_et_ecran_tactiles() {
        assert_eq!(pointeurs("I: Bus=0018\nN: Name=\"ELAN0676:00 04F3:3195 Touchpad\"\nN: Name=\"Wacom HID 5256 Finger touchscreen\"\n"), (true, true));
        assert_eq!(pointeurs("N: Name=\"SynPS/2 Synaptics TouchPad\"\n"), (true, false));
        assert_eq!(pointeurs("N: Name=\"Logitech USB Optical Mouse\"\n"), (false, false));
    }

    #[test]
    fn appareils_usb_sans_pilote() {
        let d = tempfile::tempdir().unwrap();
        let pose = |id: &str, produit: &str, parties: &[(&str, bool)]| {
            let p = d.path().join(id);
            create_dir_all(&p).unwrap();
            write(p.join("product"), produit).unwrap(); write(p.join("idVendor"), "0bda\n").unwrap(); write(p.join("idProduct"), "c811\n").unwrap();
            for (i, (classe, pilote)) in parties.iter().enumerate() {
                let q = p.join(format!("{id}:1.{i}"));
                create_dir_all(&q).unwrap(); write(q.join("bInterfaceClass"), format!("{classe}\n")).unwrap();
                if *pilote { create_dir_all(q.join("driver")).unwrap(); }
            }
        };
        pose("usb1", "xHCI Host Controller", &[("09", false)]);
        pose("1-1", "802.11ac NIC\n", &[("ff", false)]);
        pose("1-2", "Webcam", &[("0e", true), ("0e", false)]);
        pose("1-3", "Goodix Fingerprint", &[("ff", false)]);
        pose("1-4", "", &[("e0", false), ("e0", false)]);
        let l = usb_sans_pilote(d.path());
        assert_eq!(l.iter().map(|u| (u.nom.as_str(), u.genre)).collect::<Vec<_>>(), [("802.11ac NIC (0bda:c811)", "reseau"), ("Goodix Fingerprint (0bda:c811)", "autre"), ("0bda:c811", "bluetooth")]);
    }

    #[test]
    fn batterie_et_modes_de_veille() {
        let d = tempfile::tempdir().unwrap();
        for (n, l) in [("AC", &[("type", "Mains")][..]), ("hidpp", &[("type", "Battery"), ("scope", "Device"), ("energy_full", "1"), ("energy_full_design", "1")]), ("BAT0", &[("type", "Battery"), ("charge_full", "3900000"), ("charge_full_design", "5000000")])] {
            create_dir_all(d.path().join(n)).unwrap();
            for (f, v) in l { write(d.path().join(n).join(f), format!("{v}\n")).unwrap(); }
        }
        assert_eq!(batterie(d.path()), Some(78));
        write(d.path().join("state"), "freeze mem disk\n").unwrap(); write(d.path().join("mem_sleep"), "[s2idle] deep\n").unwrap();
        assert_eq!(veille(d.path()), Veille { possible: true, mode: "s2idle".into() });
        write(d.path().join("state"), "freeze\n").unwrap();
        assert!(!veille(d.path()).possible);
    }

    /// Sans vraie mise en veille : l'horloge et les compteurs du noyau sont joués.
    #[test]
    fn issue_de_la_veille() {
        let d = tempfile::tempdir().unwrap();
        let (p, t) = (d.path(), Duration::from_millis(700));
        write(p.join("fail"), "2\n").unwrap();
        let h = Cell::new(5000);
        write(p.join("last_hw_sleep"), "0\n").unwrap();
        assert_eq!(dormir(|| { h.set(17_600); Ok(()) }, || h.get(), p, t), Ok(Sommeil { duree: 13, profond: Some(false) }));
        std::fs::remove_file(p.join("last_hw_sleep")).unwrap();
        assert_eq!(dormir(|| { h.set(h.get() + 2000); Ok(()) }, || h.get(), p, t), Ok(Sommeil { duree: 2, profond: None }));
        assert_eq!(dormir(|| Ok(()), || 3, p, t), Err("l’ordinateur ne s’est pas endormi".into()));
        write(p.join("last_failed_dev"), "xhci_hcd\n").unwrap();
        assert_eq!(dormir(|| { write(p.join("fail"), "3\n").unwrap(); Ok(()) }, || 3, p, t), Err("un appareil a refusé de s’endormir (xhci_hcd)".into()));
        assert_eq!(dormir(|| Err("refusé".into()), || 3, p, t), Err("refusé".into()));
        assert!(endormi() >= 0);
    }
}
