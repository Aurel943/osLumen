//! Sorties audio et micros (Linux) : liste par PipeWire (pw-dump), choix par wpctl ; repli sur pactl (PulseAudio).
//! Ailleurs, ce choix reste dans les réglages de l'ordinateur.

use crate::ctl_cmd::{ok_for, parse_wpctl};
use crate::exe_cmd::which;
use serde::Serialize;
use serde_json::Value;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct AudioDev { pub id: String, pub name: String, pub current: bool }

#[derive(Serialize, Debug, Default, PartialEq)]
pub struct Audio {
    pub outputs: Vec<AudioDev>,
    pub inputs: Vec<AudioDev>,
    /// Niveau du micro choisi (0 à 100) et coupure.
    pub mic: Option<(u8, bool)>,
}

const NODE: &str = "PipeWire:Interface:Node";

/// Appareils d'après « pw-dump ». Identifiants : « n:ID » (déjà disponible) ou « p:CARTE:PROFIL »
/// (autre sortie d'une même carte, par exemple HDMI sur un portable : il faut changer le profil de la carte).
pub fn parse_pw_dump(json: &str) -> Option<Audio> {
    let v: Vec<Value> = serde_json::from_str(json).ok()?;
    let default = |key: &str| v.iter().filter_map(|o| o["metadata"].as_array()).flatten()
        .find(|m| m["key"] == key).and_then(|m| m["value"]["name"].as_str()).map(str::to_string);
    let nodes = |class: &str, def: Option<String>| -> Vec<AudioDev> {
        v.iter().filter(|o| o["type"] == NODE && o["info"]["props"]["media.class"] == class).filter_map(|o| {
            let p = &o["info"]["props"];
            let name = p["node.description"].as_str().or(p["node.nick"].as_str()).or(p["node.name"].as_str())?;
            Some(AudioDev { id: format!("n:{}", o["id"].as_u64()?), name: name.into(), current: def.is_some() && p["node.name"].as_str() == def.as_deref() })
        }).collect()
    };
    let mut a = Audio { outputs: nodes("Audio/Sink", default("default.audio.sink")), inputs: nodes("Audio/Source", default("default.audio.source")), mic: None };
    for d in v.iter().filter(|o| o["info"]["props"]["media.class"] == "Audio/Device") {
        let pr = &d["info"]["params"];
        let Some(id) = d["id"].as_u64() else { continue };
        let current = pr["Profile"][0]["name"].as_str().unwrap_or_default();
        // « output:hdmi-stereo+input:analog-stereo » → sortie « output:hdmi-stereo », entrée « input:analog-stereo ».
        let part = |n: &str, k: &str| n.split('+').find(|x| x.starts_with(k)).unwrap_or_default().to_string();
        let mut seen = vec![part(current, "output:")];
        let mut all: Vec<&Value> = pr["EnumProfile"].as_array().into_iter().flatten().filter(|p| p["available"] == "yes").collect();
        // À sortie égale, le profil qui garde le micro actuel passe devant.
        all.sort_by_key(|p| part(p["name"].as_str().unwrap_or_default(), "input:") != part(current, "input:"));
        for p in all {
            let out = part(p["name"].as_str().unwrap_or_default(), "output:");
            if out.is_empty() || seen.contains(&out) { continue; }
            let Some(i) = p["index"].as_u64() else { continue };
            let desc = p["description"].as_str().unwrap_or(&out).split(" + ").next().unwrap_or_default();
            seen.push(out.clone());
            a.outputs.push(AudioDev { id: format!("p:{id}:{i}"), name: format!("{} {desc}", d["info"]["props"]["device.description"].as_str().unwrap_or_default()).trim().into(), current: false });
        }
    }
    Some(a)
}

/// « pactl -f json list sinks » (ou sources) ; les « monitors » (écoute d'une sortie) ne sont pas des micros.
pub fn parse_pactl(json: &str, default: &str) -> Vec<AudioDev> {
    let v: Vec<Value> = serde_json::from_str(json).unwrap_or_default();
    v.iter().filter_map(|s| {
        let n = s["name"].as_str()?;
        if n.ends_with(".monitor") { return None; }
        Some(AudioDev { id: format!("a:{n}"), name: s["description"].as_str().unwrap_or(n).into(), current: n == default })
    }).collect()
}

fn read() -> Option<Audio> {
    if !cfg!(target_os = "linux") { return None; }
    if which("pw-dump").is_some() && which("wpctl").is_some() {
        if let Some(mut a) = ok_for("pw-dump", &[], 6).ok().and_then(|s| parse_pw_dump(&s)) {
            if !a.inputs.is_empty() { a.mic = ok_for("wpctl", &["get-volume", "@DEFAULT_AUDIO_SOURCE@"], 5).ok().and_then(|s| parse_wpctl(&s)); }
            return Some(a);
        }
    }
    which("pactl")?;
    let get = |a: &[&str]| ok_for("pactl", a, 6).unwrap_or_default();
    Some(Audio {
        outputs: parse_pactl(&get(&["-f", "json", "list", "sinks"]), get(&["get-default-sink"]).trim()),
        inputs: parse_pactl(&get(&["-f", "json", "list", "sources"]), get(&["get-default-source"]).trim()),
        mic: None,
    })
}

/// Son d'une appli ouverte. Ses flux (plusieurs onglets, plusieurs fenêtres) se règlent ensemble.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct SonAppli { pub nom: String, pub ids: Vec<u64>, pub niveau: u8, pub muet: bool }

/// Applis qui jouent du son d'après « pw-dump ». Les niveaux suivent la même échelle (cubique) que wpctl.
pub fn parse_sons(json: &str) -> Vec<SonAppli> {
    let v: Vec<Value> = serde_json::from_str(json).unwrap_or_default();
    let mut out: Vec<SonAppli> = Vec::new();
    for o in v.iter().filter(|o| o["type"] == NODE && o["info"]["props"]["media.class"] == "Stream/Output/Audio") {
        let (p, Some(id)) = (&o["info"]["props"], o["id"].as_u64()) else { continue };
        let s = |k: &str| p[k].as_str().map(str::trim).filter(|x| !x.is_empty());
        let prog = s("application.process.binary").unwrap_or_default();
        let nom = if prog.starts_with("lumen-os") || prog.starts_with("WebKit") { "Lumen OS" } else {
            let Some(n) = s("application.name").or(s("node.description")).or(s("node.name")) else { continue };
            n
        };
        let Some(son) = o["info"]["params"]["Props"].as_array().and_then(|l| l.iter().find(|x| x["channelVolumes"].as_array().is_some_and(|l| !l.is_empty()))) else { continue };
        let fort = son["channelVolumes"].as_array().into_iter().flatten().filter_map(Value::as_f64).fold(0.0, f64::max);
        let (niveau, muet) = ((fort.cbrt() * 100.0).round().clamp(0.0, 100.0) as u8, son["mute"].as_bool().unwrap_or(false));
        match out.iter_mut().find(|a| a.nom == nom) {
            Some(a) => { a.ids.push(id); a.niveau = a.niveau.max(niveau); a.muet &= muet; }
            None => out.push(SonAppli { nom: nom.into(), ids: vec![id], niveau, muet }),
        }
    }
    out.sort_by_key(|a| a.nom.to_lowercase());
    out
}

fn sons() -> Vec<SonAppli> {
    if which("pw-dump").is_none() || which("wpctl").is_none() { return vec![]; }
    ok_for("pw-dump", &[], 6).map(|s| parse_sons(&s)).unwrap_or_default()
}

/// Applis qui jouent du son en ce moment ; liste vide ailleurs que sous Linux avec PipeWire.
#[tauri::command]
pub async fn sons_applis() -> Vec<SonAppli> { tauri::async_runtime::spawn_blocking(sons).await.unwrap_or_default() }

/// Règle le niveau ou la coupure d'une appli, par son nom dans la liste ; renvoie la liste à jour.
#[tauri::command]
pub async fn son_appli(nom: String, niveau: Option<u8>, muet: Option<bool>) -> Result<Vec<SonAppli>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let a = sons().into_iter().find(|a| a.nom == nom).ok_or("cette appli ne joue plus de son")?;
        for id in a.ids.iter().map(u64::to_string) {
            if let Some(n) = niveau { ok_for("wpctl", &["set-volume", &id, &format!("{}%", n.min(100))], 5)?; }
            if let Some(m) = muet { ok_for("wpctl", &["set-mute", &id, if m { "1" } else { "0" }], 5)?; }
        }
        Ok(sons())
    }).await.map_err(|e| e.to_string())?
}

/// Une appli joue-t-elle du son en ce moment (film dans un autre lecteur, appel…) ?
pub fn sound_running(json: &str) -> bool {
    serde_json::from_str::<Vec<Value>>(json).unwrap_or_default().iter()
        .any(|o| o["type"] == NODE && o["info"]["props"]["media.class"] == "Stream/Output/Audio" && o["info"]["state"] == "running")
}

/// Son en cours, toutes applis confondues : l'ordinateur n'est pas inactif même sans clavier ni souris.
#[tauri::command]
pub async fn audio_busy() -> bool {
    tauri::async_runtime::spawn_blocking(|| {
        if !cfg!(target_os = "linux") { return false; }
        if which("pw-dump").is_some() { return ok_for("pw-dump", &[], 6).is_ok_and(|s| sound_running(&s)); }
        which("pactl").is_some() && ok_for("pactl", &["list", "short", "sinks"], 6).is_ok_and(|s| s.contains("RUNNING"))
    }).await.unwrap_or(false)
}

#[tauri::command]
pub async fn audio_devices() -> Option<Audio> { tauri::async_runtime::spawn_blocking(read).await.ok().flatten() }

fn digits(s: &str) -> bool { !s.is_empty() && s.len() < 9 && s.chars().all(|c| c.is_ascii_digit()) }

fn select(id: &str) -> Result<(), String> {
    let ko = |_| "ce choix n’a pas été accepté par le système audio".to_string();
    match id.split(':').collect::<Vec<_>>()[..] {
        ["n", n] if digits(n) => ok_for("wpctl", &["set-default", n], 5).map(|_| ()).map_err(ko),
        ["p", dev, prof] if digits(dev) && digits(prof) => {
            ok_for("wpctl", &["set-profile", dev, prof], 5).map_err(ko)?;
            // La nouvelle sortie apparaît juste après : elle devient la sortie par défaut.
            for _ in 0..10 {
                std::thread::sleep(std::time::Duration::from_millis(200));
                let Some(v) = ok_for("pw-dump", &[], 6).ok().and_then(|s| serde_json::from_str::<Vec<Value>>(&s).ok()) else { continue };
                let sink = v.iter().find(|o| o["info"]["props"]["media.class"] == "Audio/Sink" && o["info"]["props"]["device.id"].as_u64().map(|x| x.to_string()).as_deref() == Some(dev));
                if let Some(n) = sink.and_then(|o| o["id"].as_u64()) { return ok_for("wpctl", &["set-default", &n.to_string()], 5).map(|_| ()).map_err(ko); }
            }
            Ok(())
        }
        // Seulement un nom de la liste, jamais une option.
        ["a", n] => {
            let a = read().unwrap_or_default();
            let cmd = if a.outputs.iter().any(|d| d.id == id) { "set-default-sink" } else if a.inputs.iter().any(|d| d.id == id) { "set-default-source" } else { return Err("appareil débranché".into()) };
            ok_for("pactl", &[cmd, n], 5).map(|_| ()).map_err(ko)
        }
        _ => Err("appareil inconnu".into()),
    }
}

/// Choisit une sortie ou un micro de la liste ; renvoie le nouvel état.
#[tauri::command]
pub async fn audio_select(id: String) -> Result<Option<Audio>, String> {
    tauri::async_runtime::spawn_blocking(move || { select(&id)?; std::thread::sleep(std::time::Duration::from_millis(150)); Ok(read()) }).await.map_err(|e| e.to_string())?
}

/// Niveau et coupure du micro.
#[tauri::command]
pub async fn mic_set(level: Option<u8>, muted: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(l) = level { ok_for("wpctl", &["set-volume", "@DEFAULT_AUDIO_SOURCE@", &format!("{}%", l.min(100))], 5)?; }
        if let Some(m) = muted { ok_for("wpctl", &["set-mute", "@DEFAULT_AUDIO_SOURCE@", if m { "1" } else { "0" }], 5)?; }
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appareils_pipewire() {
        let j = r#"[
          {"id":40,"type":"PipeWire:Interface:Device","info":{"props":{"media.class":"Audio/Device","device.description":"Built-in Audio"},"params":{
            "EnumProfile":[{"index":0,"name":"off","available":"yes"},
              {"index":1,"name":"output:analog-stereo+input:analog-stereo","description":"Analog Stereo Duplex","available":"yes"},
              {"index":2,"name":"output:hdmi-stereo","description":"Digital Stereo (HDMI) Output","available":"yes"},
              {"index":3,"name":"output:hdmi-stereo+input:analog-stereo","description":"Digital Stereo (HDMI) Output + Analog Stereo Input","available":"yes"},
              {"index":4,"name":"output:hdmi-stereo-extra1","description":"HDMI 2","available":"no"}],
            "Profile":[{"index":1,"name":"output:analog-stereo+input:analog-stereo"}]}}},
          {"id":50,"type":"PipeWire:Interface:Node","info":{"props":{"media.class":"Audio/Sink","node.name":"alsa_output.x","node.description":"Built-in Audio Analog Stereo"}}},
          {"id":51,"type":"PipeWire:Interface:Node","info":{"props":{"media.class":"Audio/Sink","node.name":"bluez.y","node.description":"Casque Bluetooth"}}},
          {"id":52,"type":"PipeWire:Interface:Node","info":{"props":{"media.class":"Audio/Source","node.name":"alsa_input.x","node.description":"Micro"}}},
          {"id":53,"type":"PipeWire:Interface:Node","info":{"props":{"media.class":"Stream/Output/Audio","node.name":"firefox"}}},
          {"id":30,"type":"PipeWire:Interface:Metadata","metadata":[{"subject":0,"key":"default.audio.sink","value":{"name":"bluez.y"}},{"subject":0,"key":"default.audio.source","value":{"name":"alsa_input.x"}}]}]"#;
        let a = parse_pw_dump(j).unwrap();
        assert_eq!(a.outputs.iter().map(|d| (d.id.as_str(), d.current)).collect::<Vec<_>>(), [("n:50", false), ("n:51", true), ("p:40:3", false)]);
        assert_eq!(a.outputs[2].name, "Built-in Audio Digital Stereo (HDMI) Output");
        assert_eq!(a.inputs, [AudioDev { id: "n:52".into(), name: "Micro".into(), current: true }]);
        assert!(parse_pw_dump("rien").is_none());
    }

    #[test]
    fn son_par_appli() {
        let flux = |id: u32, nom: &str, prog: &str, v: f64, m: bool| format!(r#"{{"id":{id},"type":"PipeWire:Interface:Node","info":{{"props":{{"media.class":"Stream/Output/Audio","application.name":"{nom}","application.process.binary":"{prog}"}},"params":{{"Props":[{{"volume":1.0,"mute":{m},"channelVolumes":[{v},{v}]}},{{"params":[]}}]}}}}}}"#);
        let l = parse_sons(&format!("[{},{},{},{}]", flux(70, "Firefox", "firefox", 0.125, false), flux(71, "Firefox", "firefox", 1.0, true), flux(72, "x", "WebKitWebProcess", 0.0, true), r#"{"id":5,"type":"PipeWire:Interface:Node","info":{"props":{"media.class":"Audio/Sink"}}}"#));
        assert_eq!(l, [SonAppli { nom: "Firefox".into(), ids: vec![70, 71], niveau: 100, muet: false }, SonAppli { nom: "Lumen OS".into(), ids: vec![72], niveau: 0, muet: true }]);
        assert_eq!(parse_sons(&format!("[{}]", flux(70, "Firefox", "firefox", 0.125, false)))[0].niveau, 50);
        assert!(parse_sons("rien").is_empty());
    }

    /// Vrai essai : demande PipeWire en marche et un son en cours (« pw-play »).
    #[test]
    #[ignore]
    fn vrai_son_appli() {
        let l = sons();
        let nom = l.first().expect("aucun son en cours").nom.clone();
        let r = tauri::async_runtime::block_on(son_appli(nom.clone(), Some(30), Some(true))).unwrap();
        let a = r.iter().find(|a| a.nom == nom).unwrap();
        assert_eq!((a.niveau, a.muet), (30, true), "{r:?}");
        let r = tauri::async_runtime::block_on(son_appli(nom.clone(), Some(80), Some(false))).unwrap();
        assert!(r.iter().any(|a| a.nom == nom && a.niveau == 80 && !a.muet), "{r:?}");
    }

    #[test]
    fn son_en_cours() {
        let j = |s: &str| format!(r#"[{{"id":53,"type":"PipeWire:Interface:Node","info":{{"state":"{s}","props":{{"media.class":"Stream/Output/Audio"}}}}}}]"#);
        assert!(sound_running(&j("running")));
        assert!(!sound_running(&j("idle")) && !sound_running(&j("suspended")) && !sound_running("rien"));
    }

    #[test]
    fn appareils_pulseaudio() {
        let j = r#"[{"name":"in.a","description":"Micro"},{"name":"out.a.monitor","description":"Monitor of A"}]"#;
        assert_eq!(parse_pactl(j, "in.a"), [AudioDev { id: "a:in.a".into(), name: "Micro".into(), current: true }]);
        assert!(select("n:1;reboot").is_err() && select("x").is_err());
    }
}
