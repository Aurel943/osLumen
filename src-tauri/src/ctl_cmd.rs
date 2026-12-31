//! Commandes du vrai système : volume, Wi-Fi, Bluetooth, alimentation, ouverture de fichiers.
//! Linux : PipeWire (wpctl), PulseAudio (pactl) ou ALSA (amixer) ; NetworkManager (nmcli) ; bluetoothctl ; systemctl.
//! macOS : osascript et networksetup. Windows : API Core Audio et netsh.

use serde::Serialize;
use std::process::{Command, Output, Stdio};

/// Lance un programme du système, sorties en anglais (les analyses en dépendent), sans fenêtre console sous Windows.
/// Arrêté au bout de `secs` secondes : certains outils attendent indéfiniment un service absent (bluetoothctl sans bluetoothd).
pub(crate) fn run_for(prog: &str, args: &[&str], secs: u64) -> Result<Output, String> { run_with(prog, args, secs, None) }

/// Comme run_for, avec un texte sur l'entrée standard : un mot de passe n'apparaît jamais dans les arguments.
pub(crate) fn run_with(prog: &str, args: &[&str], secs: u64, input: Option<&str>) -> Result<Output, String> {
    use std::io::{Read, Write};
    use std::time::{Duration, Instant};
    let mut c = Command::new(prog);
    c.args(args).env("LC_ALL", "C.UTF-8").env("LANG", "C.UTF-8").stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = c.spawn().map_err(|e| format!("{prog} : {e}"))?;
    // Quelques octets : ils tiennent dans le tube, l'écriture ne bloque pas. L'entrée est ensuite fermée.
    if let (Some(t), Some(mut i)) = (input, child.stdin.take()) { let _ = i.write_all(t.as_bytes()); }
    // Lecture dans des fils à part : une sortie abondante ne bloque jamais le programme.
    let mut out = child.stdout.take().expect("sortie redirigée");
    let mut err = child.stderr.take().expect("erreurs redirigées");
    let to = std::thread::spawn(move || { let mut b = Vec::new(); let _ = out.read_to_end(&mut b); b });
    let te = std::thread::spawn(move || { let mut b = Vec::new(); let _ = err.read_to_end(&mut b); b });
    let deadline = Instant::now() + Duration::from_secs(secs);
    let status = loop {
        if let Some(s) = child.try_wait().map_err(|e| e.to_string())? { break s; }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("{prog} ne répond pas"));
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    Ok(Output { status, stdout: to.join().unwrap_or_default(), stderr: te.join().unwrap_or_default() })
}

/// Comme run, mais échoue si le programme renvoie une erreur ; renvoie la sortie standard.
fn ok(prog: &str, args: &[&str]) -> Result<String, String> { ok_for(prog, args, 5) }

pub(crate) fn ok_for(prog: &str, args: &[&str], secs: u64) -> Result<String, String> {
    let o = run_for(prog, args, secs)?;
    if !o.status.success() {
        let err = String::from_utf8_lossy(&o.stderr).trim().to_string();
        let out = String::from_utf8_lossy(&o.stdout).trim().to_string();
        return Err(if err.is_empty() { if out.is_empty() { format!("{prog} a échoué") } else { out } } else { err });
    }
    Ok(String::from_utf8_lossy(&o.stdout).into_owned())
}

// ---------------------------------------------------------------- Volume

#[derive(Serialize, Debug, PartialEq)]
pub struct Volume {
    /// 0 à 100.
    pub level: u8,
    pub muted: bool,
    /// Outil utilisé (« PipeWire », « PulseAudio », « ALSA », « macOS », « Windows »).
    pub backend: &'static str,
}

#[allow(dead_code)] // pas utilisée sur macOS
fn pct(f: f32) -> u8 { (f * 100.0).round().clamp(0.0, 100.0) as u8 }

/// « Volume: 0.40 [MUTED] » (wpctl).
#[allow(dead_code)] // utilisée sur un seul système
pub fn parse_wpctl(s: &str) -> Option<(u8, bool)> {
    let v = s.trim().strip_prefix("Volume:")?.split_whitespace().next()?.parse::<f32>().ok()?;
    Some((pct(v), s.contains("[MUTED]")))
}

/// Premier « 40% » de « pactl get-sink-volume » ou de « amixer get Master ».
#[allow(dead_code)] // utilisée sur un seul système
pub fn first_percent(s: &str) -> Option<u8> {
    let i = s.find('%')?;
    let start = s[..i].rfind(|c: char| !c.is_ascii_digit()).map(|j| j + 1).unwrap_or(0);
    s[start..i].parse::<u32>().ok().map(|v| v.min(100) as u8)
}

/// « output volume:40, input volume:75, alert volume:100, output muted:false » (osascript).
#[allow(dead_code)] // utilisée sur un seul système
pub fn parse_osascript(s: &str) -> Option<(u8, bool)> {
    let mut level = None;
    let mut muted = false;
    for part in s.split(',') {
        let (k, v) = part.split_once(':')?;
        match k.trim() {
            "output volume" => level = v.trim().parse::<u32>().ok().map(|x| x.min(100) as u8),
            "output muted" => muted = v.trim() == "true",
            _ => {}
        }
    }
    Some((level?, muted))
}

#[cfg(all(unix, not(target_os = "macos")))]
pub(crate) fn volume_read() -> Result<Volume, String> {
    if let Ok(s) = ok("wpctl", &["get-volume", "@DEFAULT_AUDIO_SINK@"]) {
        if let Some((level, muted)) = parse_wpctl(&s) { return Ok(Volume { level, muted, backend: "PipeWire" }); }
    }
    if let Ok(s) = ok("pactl", &["get-sink-volume", "@DEFAULT_SINK@"]) {
        if let Some(level) = first_percent(&s) {
            let muted = ok("pactl", &["get-sink-mute", "@DEFAULT_SINK@"]).map(|m| m.contains("yes")).unwrap_or(false);
            return Ok(Volume { level, muted, backend: "PulseAudio" });
        }
    }
    let s = ok("amixer", &["get", "Master"]).map_err(|_| "aucun réglage du son trouvé (PipeWire, PulseAudio ou ALSA)".to_string())?;
    let level = first_percent(&s).ok_or("volume illisible")?;
    Ok(Volume { level, muted: s.contains("[off]"), backend: "ALSA" })
}

#[cfg(all(unix, not(target_os = "macos")))]
pub(crate) fn volume_write(level: Option<u8>, muted: Option<bool>) -> Result<(), String> {
    let backend = volume_read()?.backend;
    let l = level.map(|l| l.min(100));
    match backend {
        "PipeWire" => {
            if let Some(l) = l { ok("wpctl", &["set-volume", "@DEFAULT_AUDIO_SINK@", &format!("{:.2}", l as f32 / 100.0)])?; }
            if let Some(m) = muted { ok("wpctl", &["set-mute", "@DEFAULT_AUDIO_SINK@", if m { "1" } else { "0" }])?; }
        }
        "PulseAudio" => {
            if let Some(l) = l { ok("pactl", &["set-sink-volume", "@DEFAULT_SINK@", &format!("{l}%")])?; }
            if let Some(m) = muted { ok("pactl", &["set-sink-mute", "@DEFAULT_SINK@", if m { "1" } else { "0" }])?; }
        }
        _ => {
            if let Some(l) = l { ok("amixer", &["-q", "set", "Master", &format!("{l}%")])?; }
            if let Some(m) = muted { ok("amixer", &["-q", "set", "Master", if m { "mute" } else { "unmute" }])?; }
        }
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub(crate) fn volume_read() -> Result<Volume, String> {
    let s = ok("osascript", &["-e", "get volume settings"])?;
    let (level, muted) = parse_osascript(&s).ok_or("volume illisible")?;
    Ok(Volume { level, muted, backend: "macOS" })
}

#[cfg(target_os = "macos")]
pub(crate) fn volume_write(level: Option<u8>, muted: Option<bool>) -> Result<(), String> {
    if let Some(l) = level { ok("osascript", &["-e", &format!("set volume output volume {}", l.min(100))])?; }
    if let Some(m) = muted { ok("osascript", &["-e", &format!("set volume output muted {m}")])?; }
    Ok(())
}

#[cfg(windows)]
mod win_audio {
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    fn endpoint() -> windows::core::Result<IAudioEndpointVolume> {
        unsafe {
            // Déjà initialisé sur ce fil : le code de retour est ignoré, l'appel reste valable.
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            en.GetDefaultAudioEndpoint(eRender, eConsole)?.Activate(CLSCTX_ALL, None)
        }
    }
    pub fn read() -> Result<(f32, bool), String> {
        let e = endpoint().map_err(|e| e.to_string())?;
        unsafe { Ok((e.GetMasterVolumeLevelScalar().map_err(|e| e.to_string())?, e.GetMute().map_err(|e| e.to_string())?.as_bool())) }
    }
    pub fn write(level: Option<f32>, muted: Option<bool>) -> Result<(), String> {
        let e = endpoint().map_err(|e| e.to_string())?;
        unsafe {
            if let Some(l) = level { e.SetMasterVolumeLevelScalar(l, std::ptr::null()).map_err(|e| e.to_string())?; }
            if let Some(m) = muted { e.SetMute(m, std::ptr::null()).map_err(|e| e.to_string())?; }
        }
        Ok(())
    }
}

#[cfg(windows)]
pub(crate) fn volume_read() -> Result<Volume, String> {
    let (l, muted) = win_audio::read()?;
    Ok(Volume { level: pct(l), muted, backend: "Windows" })
}

#[cfg(windows)]
pub(crate) fn volume_write(level: Option<u8>, muted: Option<bool>) -> Result<(), String> {
    win_audio::write(level.map(|l| l.min(100) as f32 / 100.0), muted)
}

#[tauri::command]
pub async fn volume_get() -> Result<Volume, String> {
    tauri::async_runtime::spawn_blocking(volume_read).await.map_err(|e| e.to_string())?
}

/// Règle le niveau (0 à 100) et/ou la sourdine, puis relit l'état réel.
#[tauri::command]
pub async fn volume_set(level: Option<u8>, muted: Option<bool>) -> Result<Volume, String> {
    tauri::async_runtime::spawn_blocking(move || { volume_write(level, muted)?; volume_read() }).await.map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------- Réseau et Bluetooth

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Network {
    pub ssid: String,
    /// 0 à 100.
    pub signal: u8,
    pub secure: bool,
    pub active: bool,
    /// Déjà enregistré : se reconnecte sans mot de passe.
    pub known: bool,
}

/// Connexion en cours (Wi-Fi ou câble) et ses adresses.
#[derive(Serialize, Debug, PartialEq, Clone, Default)]
pub struct Lien {
    /// « wifi » ou « ethernet ».
    pub genre: String,
    pub nom: String,
    pub ip: String,
    pub ip6: String,
    pub passerelle: String,
    pub dns: Vec<String>,
    /// Adresse matérielle de la carte.
    pub mac: String,
}

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Radios {
    /// Wi-Fi allumé, ou None si aucune carte Wi-Fi n'est pilotable.
    pub wifi: Option<bool>,
    /// Réseau Wi-Fi connecté.
    pub ssid: Option<String>,
    pub bluetooth: Option<bool>,
    pub can_toggle_wifi: bool,
    pub can_scan: bool,
    /// Programme utilisé (« NetworkManager », « macOS », « Windows »).
    pub backend: &'static str,
}

/// Découpe une ligne « nmcli -t » : champs séparés par « : », avec « \: » et « \\ » échappés.
#[allow(dead_code)] // utilisée sur un seul système
pub fn split_terse(line: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    let mut it = line.chars();
    while let Some(c) = it.next() {
        match c {
            '\\' => if let Some(n) = it.next() { out.last_mut().unwrap().push(n); },
            ':' => out.push(String::new()),
            c => out.last_mut().unwrap().push(c),
        }
    }
    out
}

/// Sortie de « nmcli -t -f IN-USE,SSID,SIGNAL,SECURITY dev wifi list » : un réseau par nom, le meilleur signal.
#[allow(dead_code)] // utilisée sur un seul système
pub fn parse_nmcli_list(s: &str) -> Vec<Network> {
    let mut v: Vec<Network> = Vec::new();
    for l in s.lines() {
        let f = split_terse(l);
        if f.len() < 4 || f[1].is_empty() { continue; }
        let n = Network {
            ssid: f[1].clone(),
            signal: f[2].trim().parse::<u32>().unwrap_or(0).min(100) as u8,
            secure: !matches!(f[3].trim(), "" | "--"),
            active: f[0].trim() == "*",
            known: false,
        };
        match v.iter_mut().find(|x| x.ssid == n.ssid) {
            Some(x) => { x.active |= n.active; if n.signal > x.signal { x.signal = n.signal; } }
            None => v.push(n),
        }
    }
    v.sort_by(|a, b| b.active.cmp(&a.active).then(b.signal.cmp(&a.signal)));
    v
}

/// « nmcli -t -f GENERAL,IP4,IP6 device show » : un bloc par carte. Seules les cartes connectées (100), Wi-Fi ou câble, comptent.
#[allow(dead_code)] // utilisée sur un seul système
pub fn parse_liens(s: &str) -> Vec<Lien> {
    let (mut v, mut l, mut connecte) = (Vec::new(), Lien::default(), false);
    // La valeur d'une adresse IPv6 contient des « : » : seul le premier sépare le nom du champ.
    for ligne in s.lines().chain(["GENERAL.DEVICE:"]) {
        let Some((k, val)) = ligne.split_once(':') else { continue };
        let val = split_terse(val).join(":");
        let adresse = || val.split('/').next().unwrap_or_default().to_string();
        match k {
            "GENERAL.DEVICE" => {
                let fini = std::mem::take(&mut l);
                if connecte && matches!(fini.genre.as_str(), "wifi" | "ethernet") { v.push(fini); }
                connecte = false;
            }
            "GENERAL.TYPE" => l.genre = val,
            "GENERAL.HWADDR" => l.mac = val,
            "GENERAL.STATE" => connecte = val.starts_with("100"),
            "GENERAL.CONNECTION" => l.nom = val,
            "IP4.GATEWAY" => l.passerelle = val,
            _ if k.starts_with("IP4.ADDRESS") => if l.ip.is_empty() { l.ip = adresse(); },
            // Les adresses « fe80 » ne servent que sur place.
            _ if k.starts_with("IP6.ADDRESS") => if l.ip6.is_empty() && !val.starts_with("fe80") { l.ip6 = adresse(); },
            _ if k.starts_with("IP4.DNS") => l.dns.push(val),
            _ => {}
        }
    }
    v
}

/// Sortie de « netsh wlan show networks mode=bssid » (anglais ou français).
#[allow(dead_code)] // utilisée sur un seul système
pub fn parse_netsh_networks(s: &str) -> Vec<Network> {
    let mut v: Vec<Network> = Vec::new();
    for l in s.lines() {
        let Some((k, val)) = l.split_once(':') else { continue };
        let (k, val) = (k.trim(), val.trim());
        if k.starts_with("SSID ") {
            v.push(Network { ssid: val.to_string(), signal: 0, secure: true, active: false, known: false });
        } else if let Some(n) = v.last_mut() {
            if k == "Signal" {
                let s = val.trim_end_matches('%').trim().parse::<u32>().unwrap_or(0).min(100) as u8;
                if s > n.signal { n.signal = s; }
            } else if k.starts_with("Authentication") || k.starts_with("Authentification") {
                n.secure = !val.eq_ignore_ascii_case("open") && !val.eq_ignore_ascii_case("ouvrir") && !val.eq_ignore_ascii_case("ouverte");
            }
        }
    }
    v.retain(|n| !n.ssid.is_empty());
    v.sort_by(|a, b| b.signal.cmp(&a.signal));
    v
}

/// « netsh wlan show interfaces » : (SSID connecté, état connecté).
#[allow(dead_code)] // utilisée sur un seul système
pub fn parse_netsh_interface(s: &str) -> (Option<String>, bool) {
    let (mut ssid, mut connected) = (None, false);
    for l in s.lines() {
        let Some((k, v)) = l.split_once(':') else { continue };
        let (k, v) = (k.trim(), v.trim());
        if k == "SSID" && !v.is_empty() { ssid = Some(v.to_string()); }
        if (k == "State" || k == "État" || k == "Etat") && (v.eq_ignore_ascii_case("connected") || v.eq_ignore_ascii_case("connecté")) { connected = true; }
    }
    (if connected { ssid } else { None }, connected)
}

/// Échappe un texte pour un profil Wi-Fi XML de Windows.
#[allow(dead_code)] // utilisée sur un seul système
pub fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

/// Messages de nmcli les plus courants, en français.
#[allow(dead_code)] // utilisée sur un seul système
fn nmcli_error_fr(e: &str) -> String {
    let l = e.to_lowercase();
    if l.contains("secrets were required") || l.contains("psk") || l.contains("invalid passphrase") {
        "Mot de passe incorrect.".into()
    } else if l.contains("no network with ssid") {
        "Réseau introuvable : il est peut-être hors de portée.".into()
    } else if l.contains("timeout") {
        "Le réseau ne répond pas (délai dépassé).".into()
    } else { e.trim().trim_start_matches("Error: ").to_string() }
}

#[cfg(all(unix, not(target_os = "macos")))]
mod net {
    use super::*;

    fn wifi_device() -> Option<String> {
        let s = ok("nmcli", &["-t", "-f", "DEVICE,TYPE", "device"]).ok()?;
        s.lines().map(split_terse).find(|f| f.len() >= 2 && f[1] == "wifi").map(|f| f[0].clone())
    }

    fn bluetooth() -> Option<bool> {
        let s = ok_for("bluetoothctl", &["--timeout", "2", "show"], 3).ok()?;
        s.lines().find_map(|l| l.trim().strip_prefix("Powered:").map(|v| v.trim() == "yes"))
    }

    pub fn radios() -> Radios {
        let mut r = Radios { bluetooth: bluetooth(), backend: "NetworkManager", ..Default::default() };
        if let Ok(s) = ok("nmcli", &["radio", "wifi"]) {
            if wifi_device().is_some() {
                r.wifi = Some(s.trim() == "enabled");
                r.can_toggle_wifi = true;
                r.can_scan = true;
                r.ssid = ok("nmcli", &["-t", "-f", "ACTIVE,SSID", "device", "wifi"]).ok().and_then(|s| {
                    s.lines().map(split_terse).find(|f| f.len() >= 2 && f[0] == "yes" && !f[1].is_empty()).map(|f| f[1].clone())
                });
            }
        }
        r
    }

    pub fn set_wifi(on: bool) -> Result<(), String> { ok("nmcli", &["radio", "wifi", if on { "on" } else { "off" }]).map(|_| ()) }

    pub fn scan() -> Result<Vec<Network>, String> {
        ok_for("nmcli", &["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list", "--rescan", "auto"], 20).map(|s| {
            let connus: Vec<String> = connus().into_iter().map(|(_, s)| s).collect();
            let mut v = parse_nmcli_list(&s);
            for n in &mut v { n.known = connus.contains(&n.ssid); }
            v
        })
    }

    /// Réseaux Wi-Fi enregistrés : identifiant du profil et nom du réseau.
    pub fn connus() -> Vec<(String, String)> {
        let s = ok("nmcli", &["-t", "-f", "UUID,TYPE", "connection", "show"]).unwrap_or_default();
        s.lines().map(split_terse).filter(|f| f.len() >= 2 && f[1] == "802-11-wireless").take(60).filter_map(|f| {
            let ssid = ok("nmcli", &["-g", "802-11-wireless.ssid", "connection", "show", "uuid", &f[0]]).ok()?;
            let ssid = split_terse(ssid.trim_end_matches('\n')).join(":");
            (!ssid.is_empty()).then(|| (f[0].clone(), ssid))
        }).collect()
    }

    /// Oublie un réseau et son mot de passe : tous les profils qui portent ce nom de réseau.
    pub fn oublier(ssid: &str) -> Result<(), String> {
        let l: Vec<_> = connus().into_iter().filter(|(_, s)| s == ssid).collect();
        if l.is_empty() { return Err("ce réseau n’est pas enregistré".into()); }
        for (uuid, _) in l { ok("nmcli", &["connection", "delete", "uuid", &uuid])?; }
        Ok(())
    }

    pub fn liens() -> Vec<Lien> {
        ok("nmcli", &["-t", "-f", "GENERAL,IP4,IP6", "device", "show"]).map(|s| parse_liens(&s)).unwrap_or_default()
    }

    pub fn connect(ssid: &str, password: Option<&str>, cache: bool) -> Result<(), String> {
        // Un profil déjà enregistré se reconnecte sans mot de passe.
        if password.is_none() {
            if let Some((uuid, _)) = connus().into_iter().find(|(_, s)| s == ssid) {
                return ok_for("nmcli", &["connection", "up", "uuid", &uuid], 45).map(|_| ()).map_err(|e| nmcli_error_fr(&e));
            }
        }
        // Le mot de passe passe par l'entrée standard : dans les arguments, tout programme de l'ordinateur pourrait le lire.
        let entree = password.map(|p| format!("{p}\n"));
        if password.is_some_and(|p| p.contains(['\n', '\r'])) { return Err("Mot de passe incorrect.".into()); }
        let mut a = if entree.is_some() { vec!["--ask"] } else { vec![] };
        a.extend(["device", "wifi", "connect", ssid]);
        if cache { a.extend(["hidden", "yes"]); }
        let avant = connus();
        let r = run_with("nmcli", &a, 45, entree.as_deref());
        if r.as_ref().is_ok_and(|o| o.status.success()) { return Ok(()); }
        // nmcli peut laisser le profil d'un essai raté : le réseau paraîtrait connu, avec un mauvais mot de passe.
        for (uuid, s) in connus() { if s == ssid && !avant.iter().any(|(u, _)| *u == uuid) { let _ = ok("nmcli", &["connection", "delete", "uuid", &uuid]); } }
        let o = r.map_err(|e| if e.contains("ne répond pas") { "Le réseau ne répond pas (délai dépassé).".into() } else { e })?;
        let e = String::from_utf8_lossy(&o.stderr).trim().to_string();
        Err(nmcli_error_fr(&if e.is_empty() { String::from_utf8_lossy(&o.stdout).trim().to_string() } else { e }))
    }

    pub fn disconnect() -> Result<(), String> {
        let d = wifi_device().ok_or("aucune carte Wi-Fi")?;
        ok("nmcli", &["device", "disconnect", &d]).map(|_| ())
    }

    pub fn set_bluetooth(on: bool) -> Result<(), String> {
        let s = ok_for("bluetoothctl", &["--timeout", "3", "power", if on { "on" } else { "off" }], 4)?;
        if s.contains("Failed") || s.contains("No default controller") { return Err("Bluetooth indisponible".into()); }
        Ok(())
    }
}

#[cfg(target_os = "macos")]
mod net {
    use super::*;

    fn wifi_device() -> Option<String> {
        let s = ok("networksetup", &["-listallhardwareports"]).ok()?;
        let mut lines = s.lines();
        while let Some(l) = lines.next() {
            if l.trim() == "Hardware Port: Wi-Fi" || l.trim() == "Hardware Port: AirPort" {
                return lines.next()?.trim().strip_prefix("Device:").map(|d| d.trim().to_string());
            }
        }
        None
    }

    pub fn radios() -> Radios {
        let mut r = Radios { backend: "macOS", ..Default::default() };
        if let Some(d) = wifi_device() {
            if let Ok(s) = ok("networksetup", &["-getairportpower", &d]) {
                r.wifi = Some(s.trim().ends_with("On"));
                r.can_toggle_wifi = true;
                r.ssid = ok("networksetup", &["-getairportnetwork", &d]).ok()
                    .and_then(|s| s.trim().strip_prefix("Current Wi-Fi Network:").map(|x| x.trim().to_string()));
            }
        }
        r
    }

    pub fn set_wifi(on: bool) -> Result<(), String> {
        let d = wifi_device().ok_or("aucune carte Wi-Fi")?;
        ok("networksetup", &["-setairportpower", &d, if on { "on" } else { "off" }]).map(|_| ())
    }
    pub fn scan() -> Result<Vec<Network>, String> { Err("la liste des réseaux se trouve dans les réglages du Mac".into()) }
    pub fn connus() -> Vec<(String, String)> { vec![] }
    pub fn oublier(_: &str) -> Result<(), String> { Err("les réseaux enregistrés se trouvent dans les réglages de l’ordinateur".into()) }
    pub fn liens() -> Vec<Lien> { vec![] }
    pub fn connect(ssid: &str, password: Option<&str>, _cache: bool) -> Result<(), String> {
        let d = wifi_device().ok_or("aucune carte Wi-Fi")?;
        let mut a = vec!["-setairportnetwork", d.as_str(), ssid];
        if let Some(p) = password { a.push(p); }
        let s = ok_for("networksetup", &a, 45)?;
        if s.contains("Could not") || s.contains("Failed") { return Err(s.trim().to_string()); }
        Ok(())
    }
    pub fn disconnect() -> Result<(), String> { Err("non pris en charge sur macOS".into()) }
    pub fn set_bluetooth(_on: bool) -> Result<(), String> { Err("non pris en charge sur macOS".into()) }
}

#[cfg(windows)]
mod net {
    use super::*;

    pub fn radios() -> Radios {
        let mut r = Radios { backend: "Windows", ..Default::default() };
        if let Ok(s) = ok("netsh", &["wlan", "show", "interfaces"]) {
            if s.contains("SSID") || s.contains("Name") || s.contains("Nom") {
                let (ssid, _) = parse_netsh_interface(&s);
                r.wifi = Some(true);
                r.ssid = ssid;
                r.can_scan = true;
            }
        }
        r
    }

    pub fn set_wifi(_on: bool) -> Result<(), String> { Err("sous Windows, choisissez un réseau ou déconnectez-vous dans la liste".into()) }
    pub fn scan() -> Result<Vec<Network>, String> {
        let current = parse_netsh_interface(&ok("netsh", &["wlan", "show", "interfaces"]).unwrap_or_default()).0;
        let mut v = parse_netsh_networks(&ok_for("netsh", &["wlan", "show", "networks", "mode=bssid"], 20)?);
        for n in &mut v { n.active = current.as_deref() == Some(n.ssid.as_str()); }
        v.sort_by(|a, b| b.active.cmp(&a.active).then(b.signal.cmp(&a.signal)));
        Ok(v)
    }
    pub fn connus() -> Vec<(String, String)> { vec![] }
    pub fn oublier(_: &str) -> Result<(), String> { Err("les réseaux enregistrés se trouvent dans les réglages de l’ordinateur".into()) }
    pub fn liens() -> Vec<Lien> { vec![] }
    pub fn connect(ssid: &str, password: Option<&str>, _cache: bool) -> Result<(), String> {
        if let Some(p) = password {
            // Nouveau réseau : profil WPA2 personnel, écrit dans un fichier temporaire puis supprimé.
            let e = xml_escape(ssid);
            let xml = format!(r#"<?xml version="1.0"?><WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1"><name>{e}</name><SSIDConfig><SSID><name>{e}</name></SSID></SSIDConfig><connectionType>ESS</connectionType><connectionMode>auto</connectionMode><MSM><security><authEncryption><authentication>WPA2PSK</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption><sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>{}</keyMaterial></sharedKey></security></MSM></WLANProfile>"#, xml_escape(p));
            let f = std::env::temp_dir().join(format!("lumen-wifi-{}.xml", std::process::id()));
            std::fs::write(&f, xml).map_err(|e| e.to_string())?;
            let r = ok("netsh", &["wlan", "add", "profile", &format!("filename={}", f.display()), "user=current"]);
            let _ = std::fs::remove_file(&f);
            r?;
        }
        ok_for("netsh", &["wlan", "connect", &format!("name={ssid}")], 30).map(|_| ())
    }
    pub fn disconnect() -> Result<(), String> { ok("netsh", &["wlan", "disconnect"]).map(|_| ()) }
    pub fn set_bluetooth(_on: bool) -> Result<(), String> { Err("non pris en charge sous Windows".into()) }
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn radios() -> Result<Radios, String> { blocking(|| Ok(net::radios())).await }
#[tauri::command]
pub async fn wifi_set(on: bool) -> Result<Radios, String> { blocking(move || { net::set_wifi(on)?; Ok(net::radios()) }).await }
#[tauri::command]
pub async fn wifi_scan() -> Result<Vec<Network>, String> { blocking(net::scan).await }
#[tauri::command]
pub async fn wifi_connect(ssid: String, password: Option<String>, hidden: Option<bool>) -> Result<Radios, String> {
    if ssid.is_empty() || ssid.len() > 32 || ssid.starts_with('-') || ssid.chars().any(char::is_control) { return Err("nom de réseau refusé".into()); }
    blocking(move || { net::connect(&ssid, password.as_deref().filter(|p| !p.is_empty()), hidden.unwrap_or(false))?; Ok(net::radios()) }).await
}
/// Réseaux Wi-Fi enregistrés, à portée ou non.
#[tauri::command]
pub async fn wifi_connus() -> Result<Vec<String>, String> {
    blocking(|| { let mut v: Vec<String> = net::connus().into_iter().map(|(_, s)| s).collect(); v.sort_by_key(|s| s.to_lowercase()); v.dedup(); Ok(v) }).await
}
#[tauri::command]
pub async fn wifi_oublier(ssid: String) -> Result<Radios, String> { blocking(move || { net::oublier(&ssid)?; Ok(net::radios()) }).await }
#[tauri::command]
pub async fn liens() -> Vec<Lien> { blocking(|| Ok(net::liens())).await.unwrap_or_default() }
#[tauri::command]
pub async fn wifi_disconnect() -> Result<Radios, String> { blocking(|| { net::disconnect()?; Ok(net::radios()) }).await }
#[tauri::command]
pub async fn bluetooth_set(on: bool) -> Result<Radios, String> { blocking(move || { net::set_bluetooth(on)?; Ok(net::radios()) }).await }

// ---------------------------------------------------------------- Alimentation et session

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    /// Lumen OS est la session de l'utilisateur (lancé par lumen-os-session) : le quitter ferme la session.
    pub is_session: bool,
    /// Lumen OS démarré depuis l'image ISO (mode essai), installateur disponible.
    pub live: bool,
    /// Affichage sans accélération graphique : l'interface allège ses effets (flou, animations).
    pub soft_render: bool,
    /// Un autre compte peut ouvrir sa session sans fermer celle-ci.
    pub changer: bool,
    /// Machine virtuelle : la mettre en veille verrouille et éteint seulement l'écran (voir `power`).
    pub virtuel: bool,
}

/// L'écran de connexion (LightDM) sait s'ouvrir à côté de la session en cours.
fn peut_changer() -> bool { std::env::var_os("XDG_SEAT_PATH").is_some() && crate::exe_cmd::which("dm-tool").is_some() }

/// Va à l'écran de connexion sans fermer la session : l'interface a verrouillé l'écran juste avant.
#[tauri::command]
pub async fn changer_compte() -> Result<(), String> {
    if !crate::lock_cmd::in_session() || !peut_changer() { return Err("disponible seulement dans la session Lumen OS installée".into()); }
    if crate::lock_cmd::account_mode() && !crate::lock_cmd::verrouille() { return Err("l’écran n’est pas verrouillé".into()); }
    blocking(|| ok("dm-tool", &["switch-to-greeter"]).map(|_| ())).await
}

/// Demandé une seule fois au système : la réponse ne change pas.
pub(crate) fn machine_virtuelle() -> bool {
    static VM: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    cfg!(target_os = "linux") && *VM.get_or_init(|| run_for("systemd-detect-virt", &["--vm", "--quiet"], 3).is_ok_and(|o| o.status.success()))
}

/// Vrai une seule fois après une reprise (bureau relancé à la suite d'un arrêt inattendu).
#[tauri::command]
pub fn reprise() -> bool { crate::roles::reprise() }

/// Mode essai : système démarré depuis le support live, avec le lanceur de l'installateur.
pub(crate) fn live_installer() -> Option<std::path::PathBuf> {
    if !std::path::Path::new("/run/live/medium").is_dir() { return None; }
    ["/usr/bin/lumen-install", "/usr/local/bin/lumen-install"].iter().map(std::path::PathBuf::from).find(|p| p.is_file())
}

#[tauri::command]
pub async fn session_info() -> SessionInfo {
    SessionInfo {
        is_session: std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1"),
        live: live_installer().is_some(),
        // Pas de carte graphique utilisable (machine virtuelle…) : lumen-os-session a coupé l'accélération.
        soft_render: std::env::var("WEBKIT_DISABLE_COMPOSITING_MODE").is_ok_and(|v| v == "1"),
        changer: std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") && live_installer().is_none() && peut_changer(),
        virtuel: machine_virtuelle(),
    }
}

/// Lance l'installateur de Lumen OS (mode essai seulement).
#[tauri::command]
pub fn install_system() -> Result<(), String> {
    let p = live_installer().ok_or("l’installateur n’est disponible qu’en mode essai, depuis l’image ISO")?;
    let mut c = Command::new(p);
    c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    let mut child = c.spawn().map_err(|e| format!("lancement impossible ({e})"))?;
    std::thread::spawn(move || { let _ = child.wait(); });
    Ok(())
}

/// Éteindre, redémarrer, mettre en veille, ou quitter Lumen OS (ce qui ferme la session quand Lumen est la session).
#[tauri::command]
pub async fn power(app: tauri::AppHandle, action: String) -> Result<(), String> {
    if action == "logout" { app.exit(0); return Ok(()); }
    // Une machine virtuelle endormie ne se réveille pas (QEMU, UTM : ni clavier, ni bouton) : seul l'écran s'éteint.
    if action == "suspend" && crate::lock_cmd::in_session() && blocking(|| Ok(machine_virtuelle())).await? {
        // La touche Entrée qui a choisi « Mettre en veille » se relâche d'abord : elle rallumerait l'écran.
        blocking(|| { std::thread::sleep(std::time::Duration::from_millis(700)); Ok(()) }).await?;
        return crate::hw_cmd::screen_off().await;
    }
    blocking(move || {
        let (prog, args): (&str, Vec<&str>) = match (action.as_str(), std::env::consts::OS) {
            ("shutdown", "windows") => ("shutdown", vec!["/s", "/t", "0"]),
            ("reboot", "windows") => ("shutdown", vec!["/r", "/t", "0"]),
            ("suspend", "windows") => ("rundll32.exe", vec!["powrprof.dll,SetSuspendState", "0,1,0"]),
            ("shutdown", "macos") => ("osascript", vec!["-e", "tell application \"System Events\" to shut down"]),
            ("reboot", "macos") => ("osascript", vec!["-e", "tell application \"System Events\" to restart"]),
            ("suspend", "macos") => ("pmset", vec!["sleepnow"]),
            ("shutdown", _) => ("systemctl", vec!["poweroff"]),
            ("reboot", _) => ("systemctl", vec!["reboot"]),
            ("suspend", _) => ("systemctl", vec!["suspend"]),
            _ => return Err("action inconnue".into()),
        };
        ok(prog, &args).map(|_| ())
    }).await
}

/// Ouvre un fichier du dossier personnel avec l'appli par défaut de l'ordinateur (PDF, vidéo, tableur…).
#[tauri::command]
pub fn open_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let target = crate::files_cmd::resolve(&app, &path)?;
    // Lancée par Lumen lui-même, l'appli garde les limites choisies dans Confidentialité.
    if cfg!(target_os = "linux") && target.is_file() && crate::defaut_cmd::ouvrir_defaut(&target) { return Ok(()); }
    let t = target.to_string_lossy().into_owned();
    let (prog, args): (&str, Vec<&str>) = match std::env::consts::OS {
        "windows" => ("explorer", vec![t.as_str()]),
        "macos" => ("open", vec![t.as_str()]),
        _ => ("xdg-open", vec![t.as_str()]),
    };
    let mut c = Command::new(prog);
    c.args(&args);
    crate::exe_cmd::spawn(c).map_err(|e| format!("aucune appli pour ouvrir ce fichier ({e})"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nmcli_errors_in_french() {
        assert_eq!(nmcli_error_fr("Error: Connection activation failed: Secrets were required, but not provided."), "Mot de passe incorrect.");
        assert!(nmcli_error_fr("Error: No network with SSID 'x' found.").starts_with("Réseau introuvable"));
        assert_eq!(nmcli_error_fr("Error: autre chose"), "autre chose");
    }

    #[cfg(unix)]
    #[test]
    fn arrete_un_programme_qui_ne_repond_pas() {
        let t = std::time::Instant::now();
        assert!(run_for("sleep", &["5"], 1).is_err());
        assert!(t.elapsed().as_secs() < 3);
        assert_eq!(ok("echo", &["bonjour"]).unwrap().trim(), "bonjour");
        assert!(ok("false", &[]).is_err());
    }

    #[test]
    fn lit_le_volume() {
        assert_eq!(parse_wpctl("Volume: 0.40\n"), Some((40, false)));
        assert_eq!(parse_wpctl("Volume: 1.00 [MUTED]"), Some((100, true)));
        assert_eq!(parse_wpctl("Volume: 1.50"), Some((100, false)));
        assert_eq!(first_percent("Volume: front-left: 26214 /  40% / -23.88 dB,   front-right: 26214 /  40%"), Some(40));
        assert_eq!(first_percent("  Front Left: Playback 26 [7%] [-20.00dB] [on]"), Some(7));
        assert_eq!(first_percent("rien"), None);
        assert_eq!(parse_osascript("output volume:56, input volume:75, alert volume:100, output muted:true"), Some((56, true)));
    }

    #[test]
    fn lit_les_reseaux_nmcli() {
        assert_eq!(split_terse(r"*:Box\:5G:80:WPA2"), vec!["*", "Box:5G", "80", "WPA2"]);
        let l = parse_nmcli_list(" :Voisin:40:WPA1 WPA2\n*:Maison:72:WPA2\n :Voisin:55:WPA2\n ::30:WPA2\n :Gare:90:\n");
        assert_eq!(l.iter().map(|n| (n.ssid.as_str(), n.signal, n.secure, n.active)).collect::<Vec<_>>(),
            vec![("Maison", 72, true, true), ("Gare", 90, false, false), ("Voisin", 55, true, false)]);
    }

    /// Vrai essai : demande NetworkManager en marche (le profil créé est retiré).
    #[test]
    #[ignore]
    #[cfg(target_os = "linux")]
    fn vrais_reseaux_connus() {
        let nom = "Lumen: essai é";
        ok("nmcli", &["connection", "add", "type", "wifi", "ifname", "*", "con-name", "essai-lumen", "ssid", nom, "autoconnect", "no"]).unwrap();
        assert!(net::connus().iter().any(|(_, s)| s == nom), "{:?}", net::connus());
        net::oublier(nom).unwrap();
        assert!(!net::connus().iter().any(|(_, s)| s == nom));
        assert!(net::oublier(nom).is_err());
        eprintln!("{:?}", net::liens());
    }

    #[test]
    fn lit_les_connexions() {
        let s = "GENERAL.DEVICE:wlan0\nGENERAL.TYPE:wifi\nGENERAL.HWADDR:AA\\:BB\\:CC\\:00\\:11\\:22\nGENERAL.STATE:100 (connected)\nGENERAL.CONNECTION:Maison\nIP4.ADDRESS[1]:192.168.1.20/24\nIP4.GATEWAY:192.168.1.1\nIP4.DNS[1]:192.168.1.1\nIP4.DNS[2]:9.9.9.9\nIP6.ADDRESS[1]:fe80\\:\\:1/64\nIP6.ADDRESS[2]:2001\\:db8\\:\\:2/64\n\nGENERAL.DEVICE:lo\nGENERAL.TYPE:loopback\nGENERAL.STATE:100 (connected (externally))\nIP4.ADDRESS[1]:127.0.0.1/8\n\nGENERAL.DEVICE:eth0\nGENERAL.TYPE:ethernet\nGENERAL.STATE:20 (unavailable)\n";
        assert_eq!(parse_liens(s), vec![Lien {
            genre: "wifi".into(), nom: "Maison".into(), ip: "192.168.1.20".into(), ip6: "2001:db8::2".into(), passerelle: "192.168.1.1".into(),
            dns: vec!["192.168.1.1".into(), "9.9.9.9".into()], mac: "AA:BB:CC:00:11:22".into(),
        }]);
        assert!(parse_liens("").is_empty());
    }

    #[test]
    fn lit_les_reseaux_netsh() {
        let s = "SSID 1 : Maison\r\n    Network type            : Infrastructure\r\n    Authentication          : WPA2-Personal\r\n    BSSID 1                 : aa:bb\r\n         Signal             : 80%\r\n         Signal             : 91%\r\nSSID 2 : Café\r\n    Authentification        : Ouvrir\r\n         Signal             : 40%\r\n";
        let v = parse_netsh_networks(s);
        assert_eq!(v, vec![
            Network { ssid: "Maison".into(), signal: 91, secure: true, active: false, known: false },
            Network { ssid: "Café".into(), signal: 40, secure: false, active: false, known: false },
        ]);
        let i = "    Name                   : Wi-Fi\r\n    State                  : connected\r\n    SSID                   : Maison\r\n    BSSID                  : aa:bb\r\n";
        assert_eq!(parse_netsh_interface(i), (Some("Maison".into()), true));
        assert_eq!(parse_netsh_interface("    État                   : déconnecté\r\n"), (None, false));
        assert_eq!(xml_escape("a<b>&\"'"), "a&lt;b&gt;&amp;&quot;&apos;");
    }
}
