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

/// Place gardée au bord de l'écran pour la barre des tâches (ou son bord sensible, quand elle se masque), en pixels.
#[derive(Deserialize, Clone, Copy, Debug, Default, PartialEq)]
pub struct Marges { pub haut: u32, pub droite: u32, pub bas: u32, pub gauche: u32 }

#[derive(Deserialize, Clone, Debug, PartialEq)]
pub struct Apparence { pub sombre: bool, /** « #rrggbb » */ pub accent: String, /** Taille de l'affichage, en %. */ pub zoom: u32, pub marges: Marges, #[serde(default)] pub contraste: bool }

impl Apparence {
    /// Agrandissement entier confié à GTK (×2 dès 200 %) ; le reste passe par les textes et le thème.
    fn fois(&self) -> u32 { (self.zoom / 100).max(1) }
    /// Nom du thème GTK : il change avec les réglages, pour que les applis ouvertes le relisent.
    /// « -dark » est ce que Firefox et d'autres reconnaissent comme un thème sombre.
    pub fn nom(&self) -> String { format!("Lumen-{}-{}{}{}", &self.accent[1..], self.zoom, if self.contraste { "-contraste" } else { "" }, if self.sombre { "-dark" } else { "" }) }
    /// Le même, pour les menus de Lumen OS. Sans « -dark » à la fin : les pages choisissent leur mode sans lui.
    pub fn nom_interne(&self) -> String { format!("{}-interne", self.nom()) }
}

/// Fond, second fond, texte et texte discret, comme dans l'interface.
fn couleurs(a: &Apparence) -> (&'static str, &'static str, &'static str, &'static str) {
    match (a.sombre, a.contraste) {
        (false, false) => ("#fbfbfc", "#f0f1f4", "#1b1d21", "#5c6370"),
        (true, false) => ("#1f2125", "#292b30", "#eef0f3", "#a4aab4"),
        (false, true) => ("#ffffff", "#ececec", "#000000", "#2b2b2b"),
        (true, true) => ("#000000", "#151515", "#ffffff", "#e6e6e6"),
    }
}

fn rgb(c: &str) -> [f64; 3] {
    let n = u32::from_str_radix(c.trim_start_matches('#'), 16).unwrap_or(0xff7a59);
    [(n >> 16 & 255) as f64, (n >> 8 & 255) as f64, (n & 255) as f64]
}
/// Texte lisible sur une couleur : blanc, ou foncé quand le blanc s'y perd (même règle que `surAccent` dans l'interface).
fn sur_accent(c: &str) -> &'static str {
    let l = rgb(c).map(|v| { let v = v / 255.0; if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) } });
    if 1.05 / (0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] + 0.05) < 3.0 { "#1b1d21" } else { "#ffffff" }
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
    let (win, win2, ink, mut_) = couleurs(a);
    let (actif, survol, bord) = (melange(&a.accent, win2, 0.09), melange(ink, win2, 0.12), melange(ink, win2, if a.contraste { 1.0 } else { 0.2 }));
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

/// Cases à cocher et ronds des menus, dans chacun de leurs états.
fn cases_menu() -> String {
    ["check", "radio"].iter().flat_map(|c| ["", ":checked", ":indeterminate"].iter().flat_map(move |e| ["", ":hover", ":disabled"].iter().map(move |s| format!("menu menuitem {c}{e}{s}")))).collect::<Vec<_>>().join(", ")
}

/// Thème GTK 3 : celui que GTK contient (Adwaita), aux couleurs, aux arrondis et à la taille de Lumen.
/// `pct` : ce qu'il reste à agrandir ici (%). `interne` : pour Lumen OS lui-même, dont GTK n'agrandit pas les textes.
pub fn theme_gtk(a: &Apparence, pct: u32, interne: bool) -> String {
    let u = |n: u32| (n * pct + 50) / 100;
    let (win, win2, encre, gris) = couleurs(a);
    let ligne = melange(encre, win2, if a.contraste { 1.0 } else { 0.13 });
    let acc = &a.accent;
    let survol = melange(encre, win, 0.09);
    let titre = melange(acc, win2, if a.contraste { 0.0 } else { 0.09 });
    // Texte lisible sur l'accent, clair ou foncé.
    let sur = sur_accent(acc);
    // Pas d'arrondi sur les menus et les bulles : sans gestionnaire de transparence, leurs coins seraient noirs.
    let (r, h, v, b) = (u(6), u(12), u(6), if a.contraste { 2 } else { 1 });
    let (tb, ic, bt) = (u(38), u(16), u(46));
    format!(r#"/* Écrit par Lumen OS : tout changement est remplacé. */
@import url("resource:///org/gtk/libgtk/theme/Adwaita/gtk-contained{dark}.css");
@define-color theme_bg_color {win2}; @define-color theme_base_color {win}; @define-color theme_fg_color {encre}; @define-color theme_text_color {encre};
@define-color theme_selected_bg_color {acc}; @define-color theme_selected_fg_color {sur}; @define-color borders {ligne}; @define-color insensitive_fg_color {gris};
@define-color theme_unfocused_bg_color {win2}; @define-color theme_unfocused_base_color {win}; @define-color theme_unfocused_fg_color {encre}; @define-color theme_unfocused_text_color {encre};
@define-color theme_unfocused_selected_bg_color {acc}; @define-color theme_unfocused_selected_fg_color {sur}; @define-color unfocused_borders {ligne};
window.background, dialog, .background {{ background-color: {win2}; color: {encre}; }}
.view, textview text, treeview.view {{ background-color: {win}; color: {encre}; }}
*:selected, *:selected:focus, .view:selected, .view:selected:focus, treeview.view:selected:focus, treeview.view:selected, textview text selection, entry selection, label selection, row:selected {{ background-color: {acc}; color: {sur}; }}

menu, .menu, .context-menu {{ background-color: {win}; color: {encre}; border: {b}px solid {ligne}; border-radius: 0; padding: {v}px; }}
menuitem, menu menuitem, .menu menuitem {{ min-height: {ic}px; padding: {v}px {h}px; border-radius: {r}px; color: {encre}; text-shadow: none; }}
menu menuitem:hover, .menu menuitem:hover, menubar > menuitem:hover {{ background-color: {survol}; color: {encre}; box-shadow: none; }}
menu menuitem:disabled, menu menuitem:disabled label, menu menuitem accelerator {{ color: {gris}; }}
/* Cases, ronds et flèches des menus : à la taille du texte. GTK fixe la sienne pour chaque état : il faut tous les nommer. */
{cases} {{ min-width: {ca}px; min-height: {ca}px; }}
menu menuitem check:dir(ltr), menu menuitem radio:dir(ltr) {{ margin-right: {ecart}px; }}
menu menuitem check {{ border-radius: {coin}px; }}
/* Coche prise dans les icônes : celle du thème est une image de 16 pixels, floue une fois agrandie. */
menu menuitem check:checked {{ -gtk-icon-source: -gtk-icontheme("object-select-symbolic"); }}
menu menuitem arrow {{ min-width: {ic}px; min-height: {ic}px; }}
menu separator, .menu separator {{ background-color: {ligne}; min-height: 1px; margin: {v}px 0; }}
menubar {{ background-color: {win2}; color: {encre}; box-shadow: none; }}
popover.background {{ background-color: {win}; border: {b}px solid {ligne}; border-radius: 0; padding: {v}px; color: {encre}; }}
modelbutton {{ min-height: {ic}px; padding: {v}px {h}px; border-radius: {r}px; }}
modelbutton:hover {{ background-color: {survol}; }}
combobox window.popup, window.popup {{ background-color: {win}; }}
/* Listes déroulantes des pages web et de Lumen : la ligne survolée comme dans les menus. */
window.popup treeview.view, window.popup .view {{ padding: {v}px; background-color: {win}; color: {encre}; }}
window.popup treeview.view {{ outline-style: none; -GtkTreeView-vertical-separator: {v2}; -GtkTreeView-horizontal-separator: {h}; }}
window.popup treeview.view:selected, window.popup treeview.view:selected:focus {{ background-color: {survol}; color: {encre}; }}
window.popup > frame > border, window.popup border {{ border: {b}px solid {ligne}; }}
tooltip, tooltip.background {{ background-color: {win}; color: {encre}; border: {b}px solid {ligne}; border-radius: 0; box-shadow: none; }}
tooltip * {{ color: {encre}; background: none; text-shadow: none; }}

headerbar, .titlebar {{ min-height: {tb}px; padding: 0 0 0 {h}px; background: {titre}; color: {encre}; border-color: {ligne}; box-shadow: none; }}
headerbar:backdrop, .titlebar:backdrop {{ background: {win2}; color: {gris}; }}
headerbar button.titlebutton, .titlebar button.titlebutton {{ min-width: {bt}px; min-height: {tb}px; margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; color: {encre}; -gtk-icon-shadow: none; }}
headerbar button.titlebutton:hover, .titlebar button.titlebutton:hover {{ background: {survol}; }}
headerbar button.titlebutton.close:hover, .titlebar button.titlebutton.close:hover {{ background: #d93f3f; color: #ffffff; }}
decoration {{ border-radius: 0; }}

button:not(.titlebutton) {{ min-height: {bh}px; padding: {bp}px {h}px; border: {b}px solid {ligne}; border-radius: {r}px; background: {win}; color: {encre}; box-shadow: none; text-shadow: none; }}
button:not(.titlebutton):hover {{ background: {survol}; }}
button:not(.titlebutton):disabled {{ color: {gris}; }}
button.suggested-action:not(.titlebutton), button.suggested-action:not(.titlebutton):hover, button.default:not(.titlebutton) {{ background: {acc}; color: {sur}; border-color: {acc}; }}
button:not(.titlebutton):focus, entry:focus {{ outline: none; border-color: {acc}; box-shadow: 0 0 0 1px {acc}; }}
entry {{ min-height: {bh}px; padding: {bp}px {v}px; border: {b}px solid {ligne}; border-radius: {r}px; background: {win}; color: {encre}; box-shadow: none; }}
check:checked, radio:checked, switch:checked, scale highlight, progressbar progress {{ background: {acc}; border-color: {acc}; color: {sur}; }}
scrollbar slider {{ background-color: {gris}; }}
{texte}"#, texte = if interne { format!("menu, .menu, window.popup, treeview, treeview.view, tooltip {{ font-size: {}px; }}\ntreeview.view {{ -GtkTreeView-vertical-separator: {}; -GtkTreeView-horizontal-separator: {h}; outline-style: none; }}\n", (40 * pct + 150) / 300, u(8)) } else { String::new() }, dark = if a.sombre { "-dark" } else { "" }, cases = cases_menu(), ca = u(14), ecart = u(7), coin = u(3), bh = u(24), bp = u(3), v2 = u(10))
}

/// Marges du modèle livré (linux/openbox-rc.xml) : celles de la barre d'origine.
const MARGES: &str = "<margins><top>0</top><bottom>48</bottom><left>0</left><right>0</right></margins>";

/// Réglages d'Openbox de la session : le modèle livré, avec le thème, la police et la place de la barre.
pub fn openbox(modele: &str, a: &Apparence) -> String {
    let taille = 10 * a.zoom / 100;
    let police = ["ActiveWindow", "InactiveWindow", "MenuHeader", "MenuItem", "ActiveOnScreenDisplay", "InactiveOnScreenDisplay"].iter()
        .map(|p| format!("<font place=\"{p}\"><name>Noto Sans</name><size>{taille}</size><weight>normal</weight><slant>normal</slant></font>")).collect::<String>();
    modele.replace("<name>Clearlooks</name>", "<name>Lumen</name>").replace("</titleLayout></theme>", &format!("</titleLayout>{police}</theme>"))
        .replace(MARGES, &format!("<margins><top>{}</top><bottom>{}</bottom><left>{}</left><right>{}</right></margins>", a.marges.haut, a.marges.bas, a.marges.gauche, a.marges.droite))
}

/// Réglages lus par les applis GTK et Qt. Les tailles entières passent par l'échelle des fenêtres, le reste par les polices.
pub fn xsettings(a: &Apparence) -> String {
    let fois = a.fois();
    let ppp = 96 * 1024 * a.zoom / 100;
    format!("Net/ThemeName \"{}\"\nNet/IconThemeName \"Adwaita\"\nGtk/CursorThemeName \"Adwaita\"\nGtk/CursorThemeSize {}\nGtk/DecorationLayout \"icon:minimize,maximize,close\"\nXft/Antialias 1\nXft/Hinting 1\nXft/HintStyle \"hintslight\"\nXft/DPI {ppp}\nGdk/UnscaledDPI {}\nGdk/WindowScalingFactor {fois}\nNet/EnableEventSounds 0\n",
        a.nom(), 24 * a.zoom / 100, ppp / fois)
}

/// Taille conseillée d'après l'écran : pixels et millimètres.
pub fn conseil(w: u32, h: u32, mm_w: u32, mm_h: u32, virtuelle: bool) -> u32 {
    let diag = ((mm_w * mm_w + mm_h * mm_h) as f64).sqrt() / 25.4;
    // Écran sans taille, ou taille inventée par une machine virtuelle : seule la définition compte.
    // Un tel nombre de pixels y vient d'un écran très fin (Retina).
    if virtuelle || !(9.0..=80.0).contains(&diag) { return if w.min(h) >= 1600 { 200 } else { 100 }; }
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

    // Thèmes GTK 3, pour les autres applis et pour Lumen OS. Les précédents ne servent plus.
    let gtk = themes.join("../..");
    let garde = [a.nom(), a.nom_interne()];
    ecrire(&gtk.join(&garde[0]).join("gtk-3.0/gtk.css"), &theme_gtk(a, a.zoom / a.fois(), false));
    ecrire(&gtk.join(&garde[1]).join("gtk-3.0/gtk.css"), &theme_gtk(a, a.zoom, true));
    for e in std::fs::read_dir(&gtk).into_iter().flatten().flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        if n.starts_with("Lumen-") && !garde.contains(&n) { let _ = std::fs::remove_dir_all(e.path()); }
    }

    let taille = ecrire(&d.join("xresources"), &format!("Xft.dpi: {}\nXcursor.size: {}\nXcursor.theme: Adwaita\n", 96 * a.zoom / 100, 24 * a.zoom / 100));
    if taille { let _ = run_for("xrdb", &["-merge", &d.join("xresources").to_string_lossy()], 4); }
    if change || taille { let _ = run_for("openbox", &["--reconfigure"], 4); }
    if ecrire(&d.join("xsettings.conf"), &xsettings(a)) {
        if let Some(pid) = std::env::var("LUMEN_XSETTINGS").ok().and_then(|p| p.parse::<i32>().ok()).filter(|p| *p > 1) { unsafe { libc::kill(pid, libc::SIGHUP); } }
        for (k, v) in [("color-scheme", if a.sombre { "prefer-dark" } else { "default" }.to_string()), ("gtk-theme", a.nom()), ("cursor-size", (24 * a.zoom / 100).to_string())] {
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
    if [a.marges.haut, a.marges.droite, a.marges.bas, a.marges.gauche].iter().any(|m| *m > 400) || !(50..=400).contains(&a.zoom) || a.accent.len() != 7 || !a.accent[1..].bytes().all(|b| b.is_ascii_hexdigit()) { return Err("réglage inconnu".into()); }
    crate::web_cmd::echelle(&app, a.zoom);
    #[cfg(target_os = "linux")]
    tauri::async_runtime::spawn_blocking(move || {
        // Un seul changement à la fois : le curseur de taille peut en envoyer plusieurs d'affilée.
        static V: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _v = V.lock().unwrap_or_else(|e| e.into_inner());
        appliquer(&a);
        // Menus, listes déroulantes et bulles de Lumen OS et de son Navigateur.
        if session().is_some() {
            let nom = a.nom_interne();
            let _ = app.run_on_main_thread(move || { use gtk::prelude::*; if let Some(s) = gtk::Settings::default() { s.set_property("gtk-theme-name", nom); } });
        }
    }).await.map_err(|e| e.to_string())?;
    Ok(())
}

/// Taille de l'affichage conseillée pour l'écran principal ; rien hors de la session.
#[tauri::command]
pub fn zoom_conseille() -> Option<u32> {
    session()?;
    #[cfg(target_os = "linux")]
    {
        let vm = crate::ctl_cmd::run_for("systemd-detect-virt", &["--vm", "--quiet"], 3).is_ok_and(|o| o.status.success());
        crate::xwin_cmd::x::taille_ecran().map(|(w, h, a, b)| conseil(w, h, a, b, vm))
    }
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

    fn a(zoom: u32) -> Apparence { Apparence { sombre: true, accent: "#2a9d8f".into(), zoom, marges: Marges { bas: 48 * zoom / 100, ..Default::default() }, contraste: false } }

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
    fn texte_lisible_sur_l_accent() {
        assert_eq!(["#ff7a59", "#d9a400", "#3d8bfd", "#2a9d8f"].map(sur_accent), ["#1b1d21", "#1b1d21", "#ffffff", "#ffffff"]);
    }

    #[test]
    fn openbox_suit_les_reglages() {
        let m = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../linux/openbox-rc.xml")).unwrap();
        let s = openbox(&m, &a(150));
        assert!(s.contains("<name>Lumen</name>") && s.contains("<size>15</size>") && s.contains("<top>0</top><bottom>72</bottom>"));
        // Barre rangée à gauche.
        let g = Apparence { marges: Marges { gauche: 60, ..Default::default() }, ..a(100) };
        assert!(openbox(&m, &g).contains("<margins><top>0</top><bottom>0</bottom><left>60</left><right>0</right></margins>"));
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
        assert_eq!(conseil(1920, 1080, 510, 290, false), 100); // 23 pouces
        assert_eq!(conseil(1920, 1080, 309, 174, false), 125); // portable 14 pouces
        assert_eq!(conseil(2560, 1600, 286, 179, false), 200); // 13 pouces très fin
        assert_eq!(conseil(3840, 2160, 597, 336, false), 150); // 27 pouces 4K
        assert_eq!(conseil(3840, 2160, 344, 194, false), 250); // portable 15 pouces 4K
        assert_eq!(conseil(3840, 2160, 1210, 680, false), 200); // téléviseur 55 pouces
        assert_eq!(conseil(1280, 800, 0, 0, false), 100);
        // Machine virtuelle : la taille annoncée ne veut rien dire.
        assert_eq!(conseil(2880, 1800, 762, 476, true), 200);
        assert_eq!(conseil(1440, 900, 381, 238, true), 100);
    }

    #[test]
    fn theme_des_autres_applis() {
        let s = theme_gtk(&a(200), 100, false);
        assert!(s.contains("gtk-contained-dark.css") && s.contains("theme_selected_bg_color #2a9d8f") && !s.contains("font-size"));
        let s = theme_gtk(&a(200), 200, true);
        assert!(s.contains("tooltip { font-size: 27px; }"));
        assert!(s.contains("menu menuitem radio:indeterminate:disabled { min-width: 28px; min-height: 28px; }"));
        assert_eq!(a(200).nom(), "Lumen-2a9d8f-200-dark");
        assert!(!a(200).nom_interne().ends_with("-dark"));
    }
}
