//! Touches de volume, de micro et de luminosité du clavier (session Lumen OS) : le réglage est fait ici, puis
//! l'interface reçoit « lumen:niveau » et montre le nouveau niveau à l'écran.

use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Niveau { /** « son », « micro » ou « lum ». */ pub quoi: &'static str, /** 0 à 100 ; None : écran non pilotable, l'interface s'en charge. */ pub valeur: Option<u8>, pub muet: bool, /** Sens demandé : 1, -1 ou 0. */ pub sens: i8 }

/// Touches prises en charge, avec leur symbole X.
pub const TOUCHES: [(u32, &str); 6] = [
    (0x1008ff13, "sonplus"), (0x1008ff11, "sonmoins"), (0x1008ff12, "sonmuet"), (0x1008ffb2, "micromuet"),
    (0x1008ff02, "lumplus"), (0x1008ff03, "lummoins"),
];
pub fn nom(sym: u32) -> Option<&'static str> { TOUCHES.iter().find(|t| t.0 == sym).map(|t| t.1) }

/// Pas de 5, en s'alignant : 43 monte à 45 et descend à 40.
pub fn pas(v: u8, sens: i8) -> u8 {
    let v = v.min(100) as i32;
    (if sens > 0 { (v / 5 + 1) * 5 } else { ((v + 4) / 5 - 1) * 5 }).clamp(0, 100) as u8
}

#[cfg(target_os = "linux")]
fn faire(t: &str) -> Option<Niveau> {
    use crate::ctl_cmd::{ok_for, parse_wpctl, volume_read, volume_write};
    let sens = if t.ends_with("plus") { 1 } else if t.ends_with("moins") { -1 } else { 0 };
    match t {
        "sonplus" | "sonmoins" => {
            let v = volume_read().ok()?;
            volume_write(Some(pas(v.level, sens)), if sens > 0 && v.muted { Some(false) } else { None }).ok()?;
        }
        "sonmuet" => { let v = volume_read().ok()?; volume_write(None, Some(!v.muted)).ok()?; }
        "micromuet" => {
            ok_for("wpctl", &["set-mute", "@DEFAULT_AUDIO_SOURCE@", "toggle"], 5).ok()?;
            let (valeur, muet) = parse_wpctl(&ok_for("wpctl", &["get-volume", "@DEFAULT_AUDIO_SOURCE@"], 5).ok()?)?;
            return Some(Niveau { quoi: "micro", valeur: Some(valeur), muet, sens });
        }
        "lumplus" | "lummoins" => {
            let lire = || ok_for("brightnessctl", &["-m", "-c", "backlight"], 5).ok().and_then(|s| crate::hw_cmd::parse_brightness(&s));
            let Some(v) = lire() else { return Some(Niveau { quoi: "lum", valeur: None, muet: false, sens }) };
            ok_for("brightnessctl", &["-q", "-c", "backlight", "set", &format!("{}%", pas(v, sens).max(5))], 5).ok()?;
            return Some(Niveau { quoi: "lum", valeur: lire(), muet: false, sens });
        }
        _ => return None,
    }
    volume_read().ok().map(|v| Niveau { quoi: "son", valeur: Some(v.level), muet: v.muted, sens })
}

/// Traite une touche, dans l'ordre d'arrivée et sans retenir le fil du clavier. Touche tenue : jamais plus de deux en attente.
pub fn touche(app: &tauri::AppHandle, nom: &str) {
    #[cfg(target_os = "linux")]
    {
        use std::sync::{mpsc, OnceLock};
        use tauri::Emitter;
        static FILE: OnceLock<mpsc::SyncSender<String>> = OnceLock::new();
        let f = FILE.get_or_init(|| {
            let (tx, rx) = mpsc::sync_channel::<String>(2);
            let app = app.clone();
            std::thread::spawn(move || while let Ok(t) = rx.recv() { if let Some(n) = faire(&t) { let _ = app.emit_to("main", "lumen:niveau", n); } });
            tx
        });
        let _ = f.try_send(nom.to_string());
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (app, nom);
}

/// Écran verrouillé : le clavier est tenu par Lumen, c'est l'interface qui reçoit la touche.
#[tauri::command]
pub fn niveau_touche(app: tauri::AppHandle, touche: String) {
    if crate::lock_cmd::in_session() && TOUCHES.iter().any(|t| t.1 == touche) { self::touche(&app, &touche); }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pas_de_cinq() {
        assert_eq!([pas(43, 1), pas(43, -1), pas(45, 1), pas(45, -1), pas(100, 1), pas(98, 1), pas(0, -1), pas(3, -1)], [45, 40, 50, 40, 100, 100, 0, 0]);
        assert_eq!(nom(0x1008ff13), Some("sonplus"));
        assert_eq!(nom(0x20), None);
    }

    /// Une touche encore gérée par Openbox ne pourrait pas l'être ici.
    #[test]
    fn openbox_les_laisse() { assert!(!include_str!("../../linux/openbox-rc.xml").contains("XF86")); }
}
