//! Apparence commune à toutes les applis de la session Lumen OS : thème clair ou sombre, couleur, et taille de
//! l'affichage pour les écrans très fins.
//!
//! - Barres de titre (Openbox) : thème « Lumen » dessiné ici, à la bonne taille.
//! - Applis GTK et Qt : réglages XSETTINGS servis par xsettingsd (thème, points par pouce, curseur), et réglage
//!   « clair / sombre » du portail (Firefox, Flatpak…).
//! - Autres (et Wine) : ressource Xft.dpi, et résolution des programmes Windows.
//!
//! Rien hors de la session.

use serde::Deserialize;
use std::path::{Path, PathBuf};

#[derive(Deserialize, Clone, Debug, PartialEq)]
pub struct Apparence { pub sombre: bool, /** « #rrggbb » */ pub accent: String, /** Taille de l'affichage, en %. */ pub zoom: u32, /** Hauteur de la barre des tâches, en pixels de l'écran. */ pub barre: u32 }

fn rgb(c: &str) -> [f64; 3] {
    let n = u32::from_str_radix(c.trim_start_matches('#'), 16).unwrap_or(0xff7a59);
    [(n >> 16 & 255) as f64, (n >> 8 & 255) as f64, (n & 255) as f64]
}
/// Mélange de deux couleurs, `p` de la première (comme color-mix dans l'interface).
fn melange(a: &str, b: &str, p: f64) -> String {
    let (a, b) = (rgb(a), rgb(b));
    let m: Vec<u32> = (0..3).map(|i| (a[i] * p + b[i] * (1.0 - p)).round() as u32).collect();
    format!("#{:02x}{:02x}{:02x}", m[0], m[1], m[2])
}

/// Image XBM carrée de côté n, dessinée point par point.
fn xbm(nom: &str, n: usize, plein: impl Fn(f64, f64) -> bool) -> (String, String) {
    let mut o = Vec::new();
    for y in 0..n { for l in (0..n).collect::<Vec<_>>().chunks(8) {
        o.push(l.iter().enumerate().fold(0u8, |v, (i, &x)| if plein(x as f64 + 0.5, y as f64 + 0.5) { v | 1 << i } else { v }));
    } }
    let v: Vec<String> = o.iter().map(|b| format!("0x{b:02x}")).collect();
    (format!("{nom}.xbm"), format!("#define {nom}_width {n}\n#define {nom}_height {n}\nstatic unsigned char {nom}_bits[] = {{\n{} }};\n", v.chunks(12).map(|l| l.join(", ")).collect::<Vec<_>>().join(",\n")))
}

/// Fichiers du thème d'Openbox : couleurs des fenêtres de Lumen, boutons simples.
pub fn theme(a: &Apparence) -> Vec<(String, String)> {
    let z = a.zoom as f64 / 100.0;
    let px = |v: f64| (v * z).round().max(1.0) as u32;
    let (win, win2, ink, mut_) = if a.sombre { ("#1f2125", "#292b30", "#eef0f3", "#a4aab4") } else { ("#fbfbfc", "#f0f1f4", "#1b1d21", "#5c6370") };
    let (actif, survol, bord) = (melange(&a.accent, win2, 0.09), melange(ink, win2, 0.12), melange(ink, win2, 0.2));
    let n = px(11.0) as usize;
    let (t, e) = (n as f64, (1.2 * z).round().max(1.0));
    let mut f = vec![
        xbm("close", n, |x, y| { let d = (e * 0.8).max(0.75); (x - y).abs() <= d || (x + y - t).abs() <= d }),
        xbm("max", n, |x, y| x < e || y < e || x > t - e || y > t - e),
        xbm("max_toggled", n, |x, y| {
            let d = (t * 0.25).round();
            let devant = x < t - d && y > d;
            if devant { x < e || y < d + e || x > t - d - e || y > t - e } else { (y < e && x > d) || (x > t - e && y < t - d) }
        }),
        xbm("iconify", n, |_, y| (y - (t / 2.0).floor() - 0.5).abs() < e / 2.0 + 0.01),
    ];
    let mut s = format!("!! Thème Lumen OS, écrit par Lumen OS à chaque changement de réglage : toute modification est perdue.\n\
border.width: 1\npadding.width: {}\npadding.height: {}\nwindow.handle.width: 0\nwindow.client.padding.width: 0\nwindow.client.padding.height: 0\nwindow.label.text.justify: left\n\
menu.border.width: 1\nmenu.overlap.x: 0\nmenu.border.color: {bord}\nmenu.items.bg: flat solid\nmenu.items.bg.color: {win}\nmenu.items.text.color: {ink}\nmenu.items.disabled.text.color: {mut_}\nmenu.items.active.bg: flat solid\nmenu.items.active.bg.color: {survol}\nmenu.items.active.text.color: {ink}\nmenu.title.bg: flat solid\nmenu.title.bg.color: {win2}\nmenu.title.text.color: {ink}\n\
osd.border.width: 1\nosd.border.color: {bord}\nosd.bg: flat solid\nosd.bg.color: {win}\nosd.label.bg: parentrelative\nosd.label.text.color: {ink}\n", px(9.0), px(7.0));
    for (etat, fond, texte) in [("active", actif.as_str(), ink), ("inactive", win2, mut_)] {
        s += &format!("window.{etat}.border.color: {bord}\nwindow.{etat}.title.separator.color: {fond}\nwindow.{etat}.title.bg: flat solid\nwindow.{etat}.title.bg.color: {fond}\nwindow.{etat}.label.bg: parentrelative\nwindow.{etat}.label.text.color: {texte}\nwindow.{etat}.client.color: {fond}\nwindow.{etat}.handle.bg: flat solid\nwindow.{etat}.handle.bg.color: {fond}\nwindow.{etat}.grip.bg: parentrelative\n");
        for q in ["unpressed", "pressed", "hover", "disabled", "toggled.unpressed", "toggled.pressed", "toggled.hover"] {
            let bg = if q.ends_with("hover") || q.ends_with(".pressed") || q == "pressed" { format!("flat solid\nwindow.{etat}.button.{q}.bg.color: {survol}") } else { "parentrelative".into() };
            s += &format!("window.{etat}.button.{q}.bg: {bg}\nwindow.{etat}.button.{q}.image.color: {}\n", if q == "disabled" { bord.as_str() } else { texte });
        }
    }
    f.push(("themerc".into(), s));
    f
}

/// Réglages d'Openbox de la session : le modèle livré, avec le thème, la police et la hauteur de la barre.
pub fn openbox(modele: &str, a: &Apparence) -> String {
    let taille = 10 * a.zoom / 100;
    let police = ["ActiveWindow", "InactiveWindow", "MenuHeader", "MenuItem", "ActiveOnScreenDisplay", "InactiveOnScreenDisplay"].iter()
        .map(|p| format!("<font place=\"{p}\"><name>Noto Sans</name><size>{taille}</size><weight>normal</weight><slant>normal</slant></font>")).collect::<String>();
    modele.replace("<name>Clearlooks</name>", "<name>Lumen</name>").replace("</titleLayout></theme>", &format!("</titleLayout>{police}</theme>"))
        .replace("<bottom>48</bottom>", &format!("<bottom>{}</bottom>", a.barre))
}

/// Réglages lus par les applis GTK et Qt. Les tailles entières passent par l'échelle des fenêtres, le reste par les polices.
pub fn xsettings(a: &Apparence) -> String {
    let fois = if a.zoom >= 200 { a.zoom / 100 } else { 1 };
    let ppp = 96 * 1024 * a.zoom / 100;
    format!("Net/ThemeName \"{}\"\nNet/IconThemeName \"Adwaita\"\nGtk/CursorThemeName \"Adwaita\"\nGtk/CursorThemeSize {}\nGtk/DecorationLayout \"icon:minimize,maximize,close\"\nXft/Antialias 1\nXft/Hinting 1\nXft/HintStyle \"hintslight\"\nXft/DPI {ppp}\nGdk/UnscaledDPI {}\nGdk/WindowScalingFactor {fois}\nNet/EnableEventSounds 0\n",
        if a.sombre { "Adwaita-dark" } else { "Adwaita" }, 24 * a.zoom / 100, ppp / fois)
}

/// Taille conseillée d'après l'écran : pixels et millimètres. 100 quand l'écran ne dit pas sa taille (machine virtuelle).
pub fn conseil(w: u32, h: u32, mm_w: u32, mm_h: u32) -> u32 {
    let diag = ((mm_w * mm_w + mm_h * mm_h) as f64).sqrt() / 25.4;
    if !(9.0..=80.0).contains(&diag) { return 100; }
    let ppp = w as f64 / (mm_w as f64 / 25.4);
    // Un téléviseur se regarde de loin : la définition compte alors plus que la finesse.
    let f = if diag > 38.0 { h as f64 / 1080.0 } else { (ppp / 110.0).min(h as f64 / 800.0) };
    [300, 250, 200, 175, 150, 125, 100].into_iter().find(|&z| f * 100.0 >= z as f64 - 8.0).unwrap_or(100)
}

fn session() -> Option<PathBuf> {
    std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1").then(|| std::env::var_os("LUMEN_DOSSIER").map(PathBuf::from)).flatten()
}

/// Écrit seulement si le contenu change ; renvoie vrai dans ce cas.
fn ecrire(p: &Path, s: &str) -> bool {
    if std::fs::read_to_string(p).is_ok_and(|v| v == s) { return false; }
    if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); }
    std::fs::write(p, s).is_ok()
}

#[cfg(target_os = "linux")]
fn appliquer(a: &Apparence) {
    use crate::ctl_cmd::{run_for, run_with};
    let Some(d) = session() else { return };
    let home = PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
    let themes = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".local/share")).join("themes/Lumen/openbox-3");
    let mut change = false;
    for (n, s) in theme(a) { change |= ecrire(&themes.join(n), &s); }
    if let Ok(m) = std::fs::read_to_string("/usr/share/lumen-os/openbox-rc.xml") { change |= ecrire(&d.join("openbox.xml"), &openbox(&m, a)); }

    // Variante sombre d'Adwaita pour GTK 3 : comprise dans GTK, il manque seulement un nom pour la choisir.
    if !Path::new("/usr/share/themes/Adwaita-dark").exists() {
        ecrire(&themes.join("../../Adwaita-dark/gtk-3.0/gtk.css"), "@import url(\"resource:///org/gtk/libgtk/theme/Adwaita/gtk-contained-dark.css\");\n");
    }

    let taille = ecrire(&d.join("xresources"), &format!("Xft.dpi: {}\nXcursor.size: {}\nXcursor.theme: Adwaita\n", 96 * a.zoom / 100, 24 * a.zoom / 100));
    if taille { let _ = run_for("xrdb", &["-merge", &d.join("xresources").to_string_lossy()], 4); }
    if change || taille { let _ = run_for("openbox", &["--reconfigure"], 4); }
    if ecrire(&d.join("xsettings.conf"), &xsettings(a)) {
        if let Some(pid) = std::env::var("LUMEN_XSETTINGS").ok().and_then(|p| p.parse::<i32>().ok()).filter(|p| *p > 1) { unsafe { libc::kill(pid, libc::SIGHUP); } }
        for (k, v) in [("color-scheme", if a.sombre { "prefer-dark" } else { "default" }.to_string()), ("gtk-theme", if a.sombre { "Adwaita-dark" } else { "Adwaita" }.into()), ("cursor-size", (24 * a.zoom / 100).to_string())] {
            let _ = run_for("gsettings", &["set", "org.gnome.desktop.interface", k, &v], 4);
        }
        let _ = run_for("gsettings", &["set", "org.gnome.desktop.wm.preferences", "button-layout", "icon:minimize,maximize,close"], 4);
    }
    // Programmes Windows : la résolution se lit dans leur registre. Seulement si Wine a déjà servi.
    let reg = home.join(".wine/user.reg");
    if reg.is_file() && ecrire(&home.join(".wine/lumen-taille"), &a.zoom.to_string()) && crate::exe_cmd::which("wine").is_some() {
        let v = (96 * a.zoom / 100).to_string();
        std::thread::spawn(move || run_with("wine", &["reg", "add", r"HKCU\Control Panel\Desktop", "/v", "LogPixels", "/t", "REG_DWORD", "/d", &v, "/f"], 60, None));
    }
}

/// Applique le thème et la taille à toutes les applis de la session. Sans effet ailleurs.
#[tauri::command]
pub async fn apparence_set(app: tauri::AppHandle, a: Apparence) -> Result<(), String> {
    if !(50..=400).contains(&a.zoom) || a.accent.len() != 7 || !a.accent[1..].bytes().all(|b| b.is_ascii_hexdigit()) { return Err("réglage inconnu".into()); }
    crate::web_cmd::echelle(&app, a.zoom);
    #[cfg(target_os = "linux")]
    tauri::async_runtime::spawn_blocking(move || {
        // Un seul changement à la fois : le curseur de taille peut en envoyer plusieurs d'affilée.
        static V: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _v = V.lock().unwrap_or_else(|e| e.into_inner());
        appliquer(&a);
    }).await.map_err(|e| e.to_string())?;
    Ok(())
}

/// Taille de l'affichage conseillée pour l'écran principal ; rien hors de la session.
#[tauri::command]
pub fn zoom_conseille() -> Option<u32> {
    session()?;
    #[cfg(target_os = "linux")]
    { crate::xwin_cmd::x::taille_ecran().map(|(w, h, a, b)| conseil(w, h, a, b)) }
    #[cfg(not(target_os = "linux"))]
    { None }
}

/// Lumen OS règle lui-même son thème et son zoom : il ignore les réglages destinés aux autres applis.
#[cfg(target_os = "linux")]
pub fn independant() {
    use gtk::prelude::*;
    if session().is_none() { return; }
    if let Some(s) = gtk::Settings::default() {
        s.set_property("gtk-theme-name", "Adwaita");
        s.set_property("gtk-application-prefer-dark-theme", false);
        s.set_property("gtk-xft-dpi", 96 * 1024);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn a(zoom: u32) -> Apparence { Apparence { sombre: true, accent: "#2a9d8f".into(), zoom, barre: 48 * zoom / 100 } }

    #[test]
    fn boutons_a_la_bonne_taille() {
        let f = theme(&a(200));
        let x = &f.iter().find(|(n, _)| n == "close.xbm").unwrap().1;
        assert!(x.contains("close_width 22") && x.matches("0x").count() == 22 * 3);
        assert!(f.last().unwrap().1.contains("window.active.title.bg.color: #293539"));
        // Bouton Réduire : une ligne pleine, au milieu.
        let (_, i) = xbm("t", 8, |_, y| y as u32 == 3);
        assert!(i.contains("{\n0x00, 0x00, 0x00, 0xff, 0x00, 0x00, 0x00, 0x00"));
    }

    #[test]
    fn openbox_suit_les_reglages() {
        let m = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../linux/openbox-rc.xml")).unwrap();
        let s = openbox(&m, &a(150));
        assert!(s.contains("<name>Lumen</name>") && s.contains("<size>15</size>") && s.contains("<bottom>72</bottom>"));
    }

    #[test]
    fn echelle_des_autres_applis() {
        let s = xsettings(&a(150));
        assert!(s.contains("Gdk/WindowScalingFactor 1\n") && s.contains("Xft/DPI 147456\n") && s.contains("Gdk/UnscaledDPI 147456\n"));
        // 250 % : fenêtres doublées, et le reste par les polices.
        let s = xsettings(&a(250));
        assert!(s.contains("Gdk/WindowScalingFactor 2\n") && s.contains("Xft/DPI 245760\n") && s.contains("Gdk/UnscaledDPI 122880\n"));
    }

    #[test]
    fn taille_conseillee() {
        assert_eq!(conseil(1920, 1080, 510, 290), 100); // 23 pouces
        assert_eq!(conseil(1920, 1080, 309, 174), 125); // portable 14 pouces
        assert_eq!(conseil(2560, 1600, 286, 179), 200); // 13 pouces très fin
        assert_eq!(conseil(3840, 2160, 597, 336), 150); // 27 pouces 4K
        assert_eq!(conseil(3840, 2160, 344, 194), 250); // portable 15 pouces 4K
        assert_eq!(conseil(3840, 2160, 1210, 680), 200); // téléviseur 55 pouces
        assert_eq!(conseil(1280, 800, 0, 0), 100);
    }
}
