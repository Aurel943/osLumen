//! Pavé tactile et souris de la session Lumen OS : réglages de libinput, posés sur chaque appareil par ses
//! propriétés X (comme « xinput set-prop »), et reposés quand un appareil arrive.

use serde::{Deserialize, Serialize};
use std::sync::Mutex;

#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reglages {
    /** Toucher pour cliquer. */ pub tap: bool,
    /** Défilement « naturel » : la page suit les doigts. */ pub pad_natural: bool,
    /** De -10 à 10. */ pub pad_speed: i32,
    /** Pavé coupé pendant la frappe. */ pub pad_typing: bool,
    pub mouse_natural: bool, pub mouse_speed: i32,
    /** Boutons inversés (gaucher). */ pub left_handed: bool,
}
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Presents { pave: bool, souris: bool }

static CHOIX: Mutex<Option<Reglages>> = Mutex::new(None);

/// Valeur d'une propriété : bascule ou nombre à virgule.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Valeur { Oui(bool), Nombre(f32) }

/// Propriétés à poser ; un appareil n'a que celles qu'il connaît.
pub fn proprietes(r: &Reglages, pave: bool) -> Vec<(&'static str, Valeur)> {
    let v = |n: i32| Valeur::Nombre(n.clamp(-10, 10) as f32 / 10.0);
    let mut l = vec![("libinput Left Handed Enabled", Valeur::Oui(r.left_handed))];
    if pave {
        l.extend([("libinput Tapping Enabled", Valeur::Oui(r.tap)), ("libinput Natural Scrolling Enabled", Valeur::Oui(r.pad_natural)),
            ("libinput Disable While Typing Enabled", Valeur::Oui(r.pad_typing)), ("libinput Accel Speed", v(r.pad_speed))]);
    } else {
        l.extend([("libinput Natural Scrolling Enabled", Valeur::Oui(r.mouse_natural)), ("libinput Accel Speed", v(r.mouse_speed))]);
    }
    l
}

#[cfg(target_os = "linux")]
fn parcourir(r: Option<&Reglages>) -> Option<Presents> {
    use x11rb::connection::{Connection, RequestConnection};
    use x11rb::protocol::xinput::{self, ConnectionExt as _, DeviceType, XIChangePropertyAux};
    use x11rb::protocol::xproto::{ConnectionExt as _, PropMode};
    let (c, _) = x11rb::connect(None).ok()?;
    c.extension_information(xinput::X11_EXTENSION_NAME).ok()??;
    c.xinput_xi_query_version(2, 2).ok()?.reply().ok()?;
    let atome = |n: &str| c.intern_atom(false, n.as_bytes()).ok().and_then(|r| r.reply().ok()).map(|r| r.atom);
    let (tap, acc, float) = (atome("libinput Tapping Enabled")?, atome("libinput Accel Speed")?, atome("FLOAT")?);
    let mut p = Presents::default();
    for d in c.xinput_xi_query_device(xinput::Device::ALL).ok()?.reply().ok()?.infos {
        if d.type_ != DeviceType::SLAVE_POINTER && d.type_ != DeviceType::FLOATING_SLAVE { continue; }
        let Some(props) = c.xinput_xi_list_properties(d.deviceid).ok().and_then(|r| r.reply().ok()).map(|r| r.properties) else { continue };
        let pave = props.contains(&tap);
        if !pave && !props.contains(&acc) { continue; }
        if pave { p.pave = true } else { p.souris = true }
        let Some(r) = r else { continue };
        for (nom, v) in proprietes(r, pave) {
            let Some(a) = atome(nom).filter(|a| props.contains(a)) else { continue };
            // Même type que la valeur en place : libinput refuse tout autre.
            let Some(t) = c.xinput_xi_get_property(d.deviceid, false, a, 0u32, 0, 1).ok().and_then(|r| r.reply().ok()).map(|r| r.type_) else { continue };
            let _ = match v {
                Valeur::Oui(b) => c.xinput_xi_change_property(d.deviceid, PropMode::REPLACE, a, t, 1, &XIChangePropertyAux::Data8(vec![b as u8])).ok().map(|k| k.check().is_ok()),
                Valeur::Nombre(n) => c.xinput_xi_change_property(d.deviceid, PropMode::REPLACE, a, float, 1, &XIChangePropertyAux::Data32(vec![n.to_bits()])).ok().map(|k| k.check().is_ok()),
            };
        }
    }
    let _ = c.flush();
    Some(p)
}

/// Un appareil vient d'être branché : il prend les réglages choisis.
#[cfg(target_os = "linux")]
pub fn reposer() {
    let r = *CHOIX.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(r) = r { parcourir(Some(&r)); }
}

/// Pose les réglages (session Lumen OS seulement) et dit quels appareils sont là.
#[tauri::command]
pub async fn pointeur_set(r: Reglages) -> Option<Presents> {
    if !std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") { return None; }
    *CHOIX.lock().unwrap_or_else(|e| e.into_inner()) = Some(r);
    #[cfg(target_os = "linux")]
    { tauri::async_runtime::spawn_blocking(move || parcourir(Some(&r))).await.ok().flatten() }
    #[cfg(not(target_os = "linux"))]
    { None }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chaque_appareil_a_ses_reglages() {
        let r = Reglages { tap: true, pad_natural: true, pad_speed: 5, pad_typing: true, mouse_natural: false, mouse_speed: -40, left_handed: false };
        let p = proprietes(&r, true);
        assert!(p.contains(&("libinput Tapping Enabled", Valeur::Oui(true))) && p.contains(&("libinput Accel Speed", Valeur::Nombre(0.5))));
        let s = proprietes(&r, false);
        assert!(s.contains(&("libinput Natural Scrolling Enabled", Valeur::Oui(false))) && s.contains(&("libinput Accel Speed", Valeur::Nombre(-1.0))));
        assert!(!s.iter().any(|(n, _)| n.contains("Tapping")));
    }
}
