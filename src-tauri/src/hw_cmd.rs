//! Matériel (Linux) : luminosité de l'écran (brightnessctl), appareils Bluetooth (bluetoothctl),
//! écrans (xrandr) et imprimantes (CUPS). Ailleurs, ces réglages restent ceux du système.

use crate::ctl_cmd::{ok_for, run_for};
use crate::exe_cmd::{spawn, which};
use serde::Serialize;

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}
fn need(prog: &str, pkg: &str) -> Result<(), String> {
    if cfg!(target_os = "linux") && which(prog).is_some() { Ok(()) } else { Err(format!("non disponible ici (paquet {pkg} manquant)")) }
}

// ---------------------------------------------------------------- Luminosité

/// « intel_backlight,backlight,400,40%,1000 » (brightnessctl -m) → 40.
pub fn parse_brightness(s: &str) -> Option<u8> {
    s.lines().find(|l| l.contains(",backlight,"))?.split(',').nth(3)?.trim_end_matches('%').parse().ok()
}

#[tauri::command]
pub async fn brightness_get() -> Option<u8> {
    if need("brightnessctl", "brightnessctl").is_err() { return None; }
    blocking(|| Ok(ok_for("brightnessctl", &["-m", "-c", "backlight"], 5).ok().and_then(|s| parse_brightness(&s)))).await.ok().flatten()
}

#[tauri::command]
pub async fn brightness_set(level: u8) -> Result<(), String> {
    need("brightnessctl", "brightnessctl")?;
    let v = format!("{}%", level.clamp(5, 100));
    blocking(move || ok_for("brightnessctl", &["-q", "-c", "backlight", "set", &v], 5).map(|_| ())).await
}

// ---------------------------------------------------------------- Bluetooth

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct BtDevice { pub mac: String, pub name: String, pub paired: bool, pub connected: bool, pub kind: String }

pub fn valid_mac(m: &str) -> bool {
    m.len() == 17 && m.split(':').count() == 6 && m.split(':').all(|p| p.len() == 2 && p.chars().all(|c| c.is_ascii_hexdigit()))
}

/// « Device AA:BB:CC:DD:EE:FF Casque de Léa » → (adresse, nom).
pub fn parse_bt_devices(s: &str) -> Vec<(String, String)> {
    s.lines().filter_map(|l| {
        let r = l.trim().strip_prefix("Device ")?;
        let (mac, name) = r.split_once(' ').unwrap_or((r, ""));
        valid_mac(mac).then(|| (mac.to_string(), if name.is_empty() { mac.to_string() } else { name.trim().to_string() }))
    }).collect()
}

/// Détails de « bluetoothctl info » : associé, connecté, type d'appareil (icône).
pub fn parse_bt_info(s: &str) -> (bool, bool, String) {
    let get = |k: &str| s.lines().find_map(|l| l.trim().strip_prefix(k).map(|v| v.trim().to_string()));
    (get("Paired:").as_deref() == Some("yes"), get("Connected:").as_deref() == Some("yes"), get("Icon:").unwrap_or_default())
}

fn bt_devices() -> Vec<BtDevice> {
    let list = ok_for("bluetoothctl", &["devices"], 6).map(|s| parse_bt_devices(&s)).unwrap_or_default();
    list.into_iter().map(|(mac, name)| {
        let (paired, connected, kind) = ok_for("bluetoothctl", &["info", &mac], 4).map(|s| parse_bt_info(&s)).unwrap_or_default();
        BtDevice { mac, name, paired, connected, kind }
    }).collect()
}

#[tauri::command]
pub async fn bt_list() -> Result<Vec<BtDevice>, String> { need("bluetoothctl", "bluez")?; blocking(|| Ok(bt_devices())).await }

/// Recherche pendant 10 secondes, puis liste tous les appareils connus et trouvés.
#[tauri::command]
pub async fn bt_scan() -> Result<Vec<BtDevice>, String> {
    need("bluetoothctl", "bluez")?;
    blocking(|| { let _ = run_for("bluetoothctl", &["--timeout", "10", "scan", "on"], 15); Ok(bt_devices()) }).await
}

#[tauri::command]
pub async fn bt_action(mac: String, action: String) -> Result<(), String> {
    need("bluetoothctl", "bluez")?;
    if !valid_mac(&mac) { return Err("appareil inconnu".into()); }
    blocking(move || {
        let step = |cmd: &str, ok_text: &str, secs: u64| -> Result<(), String> {
            let o = run_for("bluetoothctl", &["--timeout", &secs.to_string(), cmd, &mac], secs + 5)?;
            let out = String::from_utf8_lossy(&o.stdout);
            if out.contains(ok_text) || (o.status.success() && !out.contains("Failed")) { Ok(()) } else { Err(cmd.to_string()) }
        };
        match action.as_str() {
            "connect" => step("connect", "Connection successful", 20).map_err(|_| "connexion impossible : l’appareil est-il allumé et à portée ?".into()),
            "disconnect" => step("disconnect", "Successful disconnected", 10).map_err(|_| "déconnexion impossible".into()),
            "remove" => step("remove", "Device has been removed", 10).map_err(|_| "impossible d’oublier cet appareil".into()),
            _ => Err("action inconnue".into()),
        }
    }).await
}

/// Associe un appareil, puis s'y connecte. Les codes à montrer ou à saisir partent dans l'événement « lumen:bt ».
#[tauri::command]
pub async fn bt_pair(app: tauri::AppHandle, mac: String) -> Result<(), String> {
    need("bluetoothctl", "bluez")?;
    if !valid_mac(&mac) { return Err("appareil inconnu".into()); }
    #[cfg(target_os = "linux")]
    {
        use tauri::Emitter;
        let c = zbus::Connection::system().await.map_err(|_| "Bluetooth indisponible")?;
        let a = app.clone();
        let r = crate::bt_agent::associer(&c, &mac, std::time::Duration::from_secs(12), Box::new(move |d| { let _ = a.emit("lumen:bt", d); })).await;
        let _ = app.emit("lumen:bt", crate::bt_agent::Demande { genre: "fin", code: String::new() });
        r?;
        bt_action(mac, "connect".into()).await.map_err(|_| "associé, mais la connexion a échoué : réessayez « Connecter »".into())
    }
    #[cfg(not(target_os = "linux"))]
    { let _ = app; Err("non disponible ici".into()) }
}
/// Réponse à une question de l'association ; sans `code`, la personne renonce.
#[tauri::command]
pub async fn bt_reponse(mac: String, code: Option<String>) {
    #[cfg(target_os = "linux")]
    if code.is_some() { crate::bt_agent::repondre(code); } else if valid_mac(&mac) { crate::bt_agent::annuler(&mac).await; }
    #[cfg(not(target_os = "linux"))]
    let _ = (mac, code);
}

// ---------------------------------------------------------------- Écrans

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Display { pub name: String, pub primary: bool, pub active: bool, pub current: Option<String>, pub preferred: Option<String>, pub modes: Vec<String>, pub x: i32,
    /** Écran d'une machine virtuelle : il accepte n'importe quelle taille. */ pub virtuel: bool, /** Image mise à l'échelle par la carte graphique. */ pub echelle: bool }

/// Écrans branchés d'après « xrandr --query ».
pub fn parse_xrandr(s: &str) -> Vec<Display> {
    let mut v: Vec<Display> = Vec::new();
    let mut geos: Vec<Option<(u32, u32)>> = Vec::new();
    let mut in_connected = false;
    for l in s.lines() {
        if !l.starts_with(' ') {
            let f: Vec<&str> = l.split_whitespace().collect();
            in_connected = f.get(1) == Some(&"connected");
            if in_connected {
                let primary = f.get(2) == Some(&"primary");
                let pos = f.iter().position(|t| t.contains('x') && t.contains('+'));
                let geo = pos.map(|i| f[i]);
                // Écran tourné : largeur et hauteur affichées sont échangées.
                let tourne = pos.is_some_and(|i| matches!(f.get(i + 1), Some(&"left" | &"right")));
                geos.push(geo.and_then(|g| crate::affichage::taille(g.split('+').next()?)).map(|(w, h)| if tourne { (h, w) } else { (w, h) }));
                let virtuel = ["Virtual", "qxl", "DUMMY"].iter().any(|p| f[0].starts_with(p));
                let x = geo.and_then(|g| g.split('+').nth(1)).and_then(|n| n.parse().ok()).unwrap_or(0);
                v.push(Display { name: f[0].to_string(), primary, active: geo.is_some(), current: None, preferred: None, modes: vec![], x, virtuel, echelle: false });
            }
        } else if in_connected {
            let d = v.last_mut().expect("écran en cours");
            let mut f = l.split_whitespace();
            let Some(mode) = f.next() else { continue };
            if !mode.chars().next().is_some_and(|c| c.is_ascii_digit()) { continue; }
            let rest: String = f.collect();
            if rest.contains('*') { d.current = Some(mode.to_string()); }
            if rest.contains('+') && d.preferred.is_none() { d.preferred = Some(mode.to_string()); }
            if !d.modes.iter().any(|m| m == mode) { d.modes.push(mode.to_string()); }
        }
    }
    // Taille vraiment affichée : autre que celle du mode si l'image est mise à l'échelle, ou si un autre programme a créé le mode.
    for (d, g) in v.iter_mut().zip(geos) {
        let Some((w, h)) = g else { continue };
        let mode = d.current.as_deref().and_then(crate::affichage::taille);
        if mode != Some((w, h)) { d.echelle = mode.is_some(); d.current = Some(format!("{w}x{h}")); }
    }
    v
}

pub fn valid_output(n: &str) -> bool { !n.is_empty() && n.len() < 40 && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') }

#[tauri::command]
pub async fn displays() -> Result<Vec<Display>, String> {
    need("xrandr", "x11-xserver-utils")?;
    blocking(|| ok_for("xrandr", &["--query"], 8).map(|s| parse_xrandr(&s))).await
}

/// Disposition : « extend » (b à droite de a), « mirror » (b copie a), « only » (a seul).
pub fn xrandr_args(layout: &str, a: &str, b: Option<&str>, all: &[String]) -> Result<Vec<String>, String> {
    let s = |x: &str| x.to_string();
    if !valid_output(a) || b.is_some_and(|b| !valid_output(b)) { return Err("écran inconnu".into()); }
    Ok(match (layout, b) {
        ("extend", Some(b)) => vec![s("--output"), s(a), s("--auto"), s("--primary"), s("--output"), s(b), s("--auto"), s("--right-of"), s(a)],
        ("mirror", Some(b)) => vec![s("--output"), s(a), s("--auto"), s("--primary"), s("--output"), s(b), s("--auto"), s("--same-as"), s(a)],
        ("only", _) => {
            let mut v = vec![s("--output"), s(a), s("--auto"), s("--primary")];
            for o in all.iter().filter(|o| *o != a) { v.extend([s("--output"), o.clone(), s("--off")]); }
            v
        }
        _ => return Err("disposition inconnue".into()),
    })
}

#[tauri::command]
pub async fn display_set(layout: String, a: String, b: Option<String>) -> Result<(), String> {
    need("xrandr", "x11-xserver-utils")?;
    blocking(move || {
        let all: Vec<String> = ok_for("xrandr", &["--query"], 8).map(|s| parse_xrandr(&s)).unwrap_or_default().into_iter().map(|d| d.name).collect();
        let args = xrandr_args(&layout, &a, b.as_deref(), &all)?;
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        ok_for("xrandr", &refs, 15).map(|_| ()).map_err(|_| "cet affichage n’est pas pris en charge par l’écran".into())
    }).await
}

// ---------------------------------------------------------------- Extinction de l'écran et mode nuit

fn in_session() -> bool { std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") }

/// Éteint les écrans (session Lumen OS) ; une touche ou la souris les rallume.
#[tauri::command]
pub async fn screen_off() -> Result<(), String> {
    if !in_session() { return Err("non disponible ici".into()); }
    need("xset", "x11-xserver-utils")?;
    blocking(|| {
        // Délais à 0 : X n'éteint jamais l'écran de lui-même, c'est Lumen qui décide (jamais pendant une vidéo).
        ok_for("xset", &["+dpms", "dpms", "0", "0", "0"], 5)?;
        ok_for("xset", &["dpms", "force", "off"], 5).map(|_| ())
    }).await
}

/// « Gamma: 1.0:1.0:1.0 » pour tous les écrans : la teinte n'a pas été appliquée (machine virtuelle…).
pub fn gamma_changed(verbose: &str) -> bool {
    verbose.lines().filter_map(|l| l.trim().strip_prefix("Gamma:")).any(|g| g.trim() != "1.0:1.0:1.0")
}

/// Mode nuit de l'écran entier, autres applis comprises. Faux : non pris en charge, l'interface met son propre voile.
#[tauri::command]
pub async fn night_set(on: bool) -> bool {
    if !in_session() || need("xrandr", "x11-xserver-utils").is_err() { return false; }
    blocking(move || {
        let out = ok_for("xrandr", &["--query"], 8)?;
        for d in parse_xrandr(&out).iter().filter(|d| d.active && valid_output(&d.name)) {
            let _ = run_for("xrandr", &["--output", &d.name, "--gamma", if on { "1:0.82:0.6" } else { "1:1:1" }], 8);
        }
        Ok(!on || ok_for("xrandr", &["--verbose"], 8).is_ok_and(|s| gamma_changed(&s)))
    }).await.unwrap_or(false)
}

// ---------------------------------------------------------------- Imprimantes

#[derive(Serialize, Debug, PartialEq)]
pub struct Printer { pub name: String, pub default: bool, pub ready: bool }

/// « printer HP_LaserJet is idle. … » / « printer X disabled since … », et l'imprimante par défaut.
pub fn parse_lpstat(p: &str, d: &str) -> Vec<Printer> {
    let def = d.lines().find_map(|l| l.strip_prefix("system default destination: ")).map(str::trim);
    p.lines().filter_map(|l| {
        let mut f = l.split_whitespace();
        (f.next()? == "printer").then_some(())?;
        let name = f.next()?.to_string();
        Some(Printer { default: def == Some(name.as_str()), ready: !l.contains("disabled"), name })
    }).collect()
}

#[tauri::command]
pub async fn printers() -> Result<Vec<Printer>, String> {
    need("lpstat", "cups")?;
    blocking(|| {
        let p = run_for("lpstat", &["-p"], 8).map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
        let d = run_for("lpstat", &["-d"], 8).map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
        Ok(parse_lpstat(&p, &d))
    }).await
}

/// Ouvre l'outil d'ajout d'imprimante (en français).
#[tauri::command]
pub fn printer_setup() -> Result<(), String> {
    need("system-config-printer", "system-config-printer")?;
    spawn(std::process::Command::new("system-config-printer"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn luminosite() {
        assert_eq!(parse_brightness("intel_backlight,backlight,400,40%,1000\n"), Some(40));
        assert_eq!(parse_brightness("input0::capslock,leds,0,0%,1\n"), None);
    }

    #[test]
    fn bluetooth() {
        assert_eq!(parse_bt_devices("Device AA:BB:CC:DD:EE:01 Casque de Léa\nDevice 11:22:33:44:55:66\nautre ligne\n"),
            vec![("AA:BB:CC:DD:EE:01".into(), "Casque de Léa".into()), ("11:22:33:44:55:66".into(), "11:22:33:44:55:66".into())]);
        assert_eq!(parse_bt_info("\tName: Souris\n\tIcon: input-mouse\n\tPaired: yes\n\tConnected: no\n"), (true, false, "input-mouse".into()));
        assert!(valid_mac("AA:bb:CC:DD:EE:01"));
        assert!(!valid_mac("AA:BB:CC:DD:EE:01; rm"));
    }

    #[test]
    fn ecrans() {
        let s = "Screen 0: minimum 320 x 200, current 4480 x 1440\neDP-1 connected primary 1920x1080+0+0 (normal) 344mm x 194mm\n   1920x1080     60.00*+  48.00\n   1280x720      60.00\nHDMI-1 disconnected (normal)\n   1024x768      60.00\nDP-1 connected 2560x1440+1920+0 (normal)\n   2560x1440     59.95*+\n   1920x1080     60.00    50.00\n   1920x1080i    60.00\nDP-2 connected (normal)\n   1024x768      60.00 +\n";
        let v = parse_xrandr(s);
        assert_eq!(v.len(), 3);
        assert_eq!((v[0].name.as_str(), v[0].primary, v[0].current.as_deref(), v[0].modes.len()), ("eDP-1", true, Some("1920x1080"), 2));
        assert_eq!((v[1].x, v[1].preferred.as_deref(), v[1].modes.len()), (1920, Some("2560x1440"), 3));
        assert!(!v[2].active);
        assert_eq!(xrandr_args("extend", "eDP-1", Some("DP-1"), &[]).unwrap().join(" "), "--output eDP-1 --auto --primary --output DP-1 --auto --right-of eDP-1");
        assert_eq!(xrandr_args("only", "DP-1", None, &["eDP-1".into(), "DP-1".into()]).unwrap().join(" "), "--output DP-1 --auto --primary --output eDP-1 --off");
        assert!(xrandr_args("only", "eDP-1 --off", None, &[]).is_err());
        // Mis à l'échelle, tourné, ou mode créé par un autre programme : la taille vraiment affichée.
        let v = parse_xrandr("eDP-1 connected primary 2000x1100+0+0 (normal) 344mm\n   1920x1080     60.00*+\nVirtual-1 connected 1512x945+2000+0 (normal)\n   1440x900     60.00 +\n  vdagent-0  60.00*\nDP-1 connected 1080x1920+3512+0 left (normal)\n   1920x1080     60.00*+\n");
        assert_eq!(v.iter().map(|d| (d.current.as_deref().unwrap(), d.echelle, d.virtuel)).collect::<Vec<_>>(), vec![("2000x1100", true, false), ("1512x945", false, true), ("1920x1080", false, false)]);
    }

    #[test]
    fn teinte_appliquee() {
        assert!(gamma_changed("\tGamma:      1.0:1.3:1.7\n"));
        assert!(!gamma_changed("\tGamma:      1.0:1.0:1.0\n") && !gamma_changed(""));
    }

    #[test]
    fn imprimantes() {
        let p = "printer HP_LaserJet is idle.  enabled since Thu 17 Dec 2026\nprinter Bureau disabled since Wed 16 Dec 2026 -\n\treason unknown\n";
        let v = parse_lpstat(p, "system default destination: HP_LaserJet\n");
        assert_eq!(v, vec![Printer { name: "HP_LaserJet".into(), default: true, ready: true }, Printer { name: "Bureau".into(), default: false, ready: false }]);
    }
}
