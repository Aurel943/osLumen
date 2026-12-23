//! Habillage des fenêtres qui ne sont pas dessinées par Lumen (session Linux) : barres de titre d'Openbox, menus,
//! listes et boutons GTK (Navigateur, Firefox, fenêtres de mot de passe…). Couleurs, accent, contraste et taille
//! suivent Paramètres. Les thèmes sont écrits dans le dossier personnel, puis relus à chaud par les applis ouvertes.

/// Ce que l'interface transmet : mode sombre, accent « #rrggbb », taille en %, contraste élevé.
#[derive(Clone, Debug, PartialEq)]
pub struct Style { pub sombre: bool, pub accent: [u8; 3], pub taille: u32, pub contraste: bool }

type C = [u8; 3];
fn hex(c: C) -> String { format!("#{:02x}{:02x}{:02x}", c[0], c[1], c[2]) }
pub fn lire_couleur(s: &str) -> Option<C> {
    let h = s.strip_prefix('#').filter(|h| h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit()))?;
    let n = u32::from_str_radix(h, 16).ok()?;
    Some([(n >> 16) as u8, (n >> 8) as u8, n as u8])
}
/// Mélange : p % de a dans b.
fn mele(a: C, b: C, p: u32) -> C { std::array::from_fn(|i| ((a[i] as u32 * p + b[i] as u32 * (100 - p) + 50) / 100) as u8) }

/// Mêmes couleurs que src/styles/base.css (--win, --win2, --ink, --mut, --line), sans transparence.
struct Palette { win: C, win2: C, encre: C, gris: C, ligne: C }

impl Style {
    fn palette(&self) -> Palette {
        match (self.sombre, self.contraste) {
            (false, false) => Palette { win: [0xfb, 0xfb, 0xfc], win2: [0xf0, 0xf1, 0xf4], encre: [0x1b, 0x1d, 0x21], gris: [0x5c, 0x63, 0x70], ligne: [0xd8, 0xd9, 0xdc] },
            (true, false) => Palette { win: [0x1f, 0x21, 0x25], win2: [0x29, 0x2b, 0x30], encre: [0xee, 0xf0, 0xf3], gris: [0xa4, 0xaa, 0xb4], ligne: [0x3e, 0x40, 0x45] },
            (false, true) => Palette { win: [255; 3], win2: [0xec; 3], encre: [0; 3], gris: [0x2b; 3], ligne: [0; 3] },
            (true, true) => Palette { win: [0; 3], win2: [0x15; 3], encre: [255; 3], gris: [0xe6; 3], ligne: [255; 3] },
        }
    }
    /// Longueur en pixels de l'écran, à la taille choisie.
    fn px(&self, n: u32) -> u32 { (n * self.taille + 50) / 100 }
    /// Échelle entière que GTK applique lui-même (×2 à partir de 200 %) : tout est dessiné en haute définition.
    pub fn echelle(&self) -> u32 { (self.taille / 100).max(1) }
    /// Ce qui reste à agrandir une fois l'échelle entière appliquée (%).
    fn reste(&self) -> u32 { self.taille / self.echelle() }
    /// Longueur dans les unités de GTK, qui les multiplie par l'échelle entière.
    fn u(&self, n: u32) -> u32 { (n * self.reste() + 50) / 100 }
    /// Nom du thème GTK : il change avec chaque réglage, pour que les applis ouvertes le relisent.
    /// Le suffixe « -dark » est celui que WebKit, Firefox et Chrome reconnaissent pour le mode sombre.
    pub fn nom_gtk(&self) -> String {
        format!("Lumen-{}-{}{}{}", &hex(self.accent)[1..], self.taille, if self.contraste { "-contraste" } else { "" }, if self.sombre { "-dark" } else { "" })
    }
}

// ---------------------------------------------------------------- Openbox

/// Dessin d'un bouton de fenêtre : image XBM (1 bit par pixel) de côté n. Lignes courtes : X11 n'en lit que 255 caractères.
fn xbm(n: u32, noir: impl Fn(u32, u32) -> bool) -> String {
    let mut o = vec![];
    for y in 0..n {
        for x0 in (0..n).step_by(8) {
            let b = (0..8).filter(|i| x0 + i < n && noir(x0 + i, y)).fold(0u8, |b, i| b | 1 << i);
            o.push(format!("0x{b:02x}"));
        }
    }
    format!("#define b_width {n}\n#define b_height {n}\nstatic unsigned char b_bits[] = {{\n{}\n}};\n", o.chunks(12).map(|l| l.join(", ")).collect::<Vec<_>>().join(",\n"))
}

/// Fichiers du thème Openbox (nom, contenu).
pub fn theme_openbox(s: &Style) -> Vec<(&'static str, String)> {
    let p = s.palette();
    let (n, e) = (s.px(10), s.px(1).max(1));
    let (act, inact) = (mele(s.accent, p.win2, if s.contraste { 0 } else { 9 }), p.win2);
    let survol = mele(p.encre, act, 9);
    let carre = move |x: u32, y: u32, a: u32, b: u32, c: u32, d: u32| (a..c).contains(&x) && (b..d).contains(&y) && (x < a + e || x >= c - e || y < b + e || y >= d - e);
    let d = s.px(2).max(2);
    let mut t = String::from("# Écrit par Lumen OS : tout changement est remplacé.\n");
    let mut l = |k: &str, v: String| { t += k; t += ": "; t += &v; t.push('\n'); };
    l("border.width", if s.contraste { s.px(2) } else { 1 }.to_string());
    l("padding.width", "0".into());
    l("padding.height", "0".into());
    // Marge fine autour de la page : de quoi attraper le bord pour redimensionner.
    l("window.client.padding.width", s.px(3).to_string());
    l("window.client.padding.height", "0".into());
    l("window.handle.width", s.px(3).to_string());
    l("menu.overlap", "0".into());
    // Openbox règle la hauteur de la barre sur celle du texte, ombre comprise : une ombre invisible la porte à
    // la hauteur des barres de Lumen, avec des boutons carrés de la même taille.
    l("window.inactive.label.text.font", format!("shadow=y:shadowtint=0:shadowoffset={}", s.px(18)));
    l("window.label.text.justify", "center".into());
    for (a, fond, encre) in [("active", act, p.encre), ("inactive", inact, p.gris)] {
        let w = format!("window.{a}");
        l(&format!("{w}.border.color"), hex(p.ligne));
        l(&format!("{w}.title.separator.color"), hex(fond));
        l(&format!("{w}.client.color"), hex(p.win2));
        for z in ["title", "handle", "grip"] {
            l(&format!("{w}.{z}.bg"), "flat solid".into());
            l(&format!("{w}.{z}.bg.color"), hex(if z == "title" { fond } else { p.win2 }));
        }
        l(&format!("{w}.label.bg"), "parentrelative".into());
        l(&format!("{w}.label.text.color"), hex(encre));
        for etat in ["unpressed", "disabled", "toggled.unpressed"] {
            l(&format!("{w}.button.{etat}.bg"), "parentrelative".into());
            l(&format!("{w}.button.{etat}.image.color"), hex(encre));
        }
        for etat in ["hover", "pressed", "toggled.hover", "toggled.pressed"] {
            l(&format!("{w}.button.{etat}.bg"), "flat solid".into());
            l(&format!("{w}.button.{etat}.bg.color"), hex(survol));
            l(&format!("{w}.button.{etat}.image.color"), hex(p.encre));
        }
        for etat in ["hover", "pressed"] {
            l(&format!("{w}.button.close.{etat}.bg"), "flat solid".into());
            l(&format!("{w}.button.close.{etat}.bg.color"), "#d93f3f".into());
            l(&format!("{w}.button.close.{etat}.image.color"), "#ffffff".into());
        }
    }
    // Menus et petit écran d'Openbox (Alt + Tab).
    for (k, v) in [("menu.border.color", p.ligne), ("menu.items.bg.color", p.win), ("menu.items.text.color", p.encre), ("menu.items.disabled.text.color", p.gris),
        ("menu.items.active.bg.color", mele(p.encre, p.win, 9)), ("menu.items.active.text.color", p.encre), ("menu.title.bg.color", p.win2), ("menu.title.text.color", p.encre),
        ("menu.separator.color", p.ligne), ("osd.border.color", p.ligne), ("osd.bg.color", p.win), ("osd.label.text.color", p.encre), ("osd.hilight.bg.color", s.accent), ("osd.unhilight.bg.color", p.win2)] { l(k, hex(v)); }
    for k in ["menu.items.bg", "menu.items.active.bg", "menu.title.bg", "osd.bg", "osd.hilight.bg", "osd.unhilight.bg"] { l(k, "flat solid".into()); }
    l("osd.label.bg", "parentrelative".into());
    vec![
        ("themerc", t),
        ("close.xbm", xbm(n, |x, y| x.abs_diff(y) < d.div_ceil(2) || (n - 1 - x).abs_diff(y) < d.div_ceil(2))),
        ("iconify.xbm", xbm(n, |_, y| (n / 2..n / 2 + e).contains(&y))),
        ("max.xbm", xbm(n, |x, y| carre(x, y, 0, 0, n, n))),
        ("max_toggled.xbm", {
            let k = s.px(2).max(2);
            xbm(n, move |x, y| carre(x, y, 0, k, n - k, n) || ((x >= n - e || y < e) && x >= k && y < n - k))
        }),
    ]
}

/// Remplace le contenu de la première balise <b>…</b> trouvée après « apres ».
fn balise(s: &str, apres: &str, b: &str, v: &str) -> String {
    let (o, f) = (format!("<{b}>"), format!("</{b}>"));
    let r = || {
        let d = s.find(apres)?;
        let i = d + s[d..].find(&o)? + o.len();
        Some(format!("{}{v}{}", &s[..i], &s[i + s[i..].find(&f)?..]))
    };
    r().unwrap_or_else(|| s.to_string())
}

/// Configuration d'Openbox au thème Lumen : la barre des tâches (48 pixels à 100 %) reste visible, le texte suit la taille.
pub fn regler_rc(rc: &str, s: &Style) -> String {
    let rc = balise(rc, "<theme>", "name", "Lumen");
    let rc = balise(&rc, "<margins>", "bottom", &s.px(48).to_string());
    let t = ((s.taille + 5) / 10).to_string();
    let rc = balise(&rc, "place=\"ActiveWindow\"", "size", &t);
    balise(&rc, "place=\"InactiveWindow\"", "size", &t)
}

// ---------------------------------------------------------------- GTK

/// Thème GTK 3 : celui que GTK contient (Adwaita), aux couleurs, aux arrondis et à la taille de Lumen.
pub fn theme_gtk(s: &Style) -> String {
    let p = s.palette();
    let (win, win2, encre, gris, ligne, acc) = (hex(p.win), hex(p.win2), hex(p.encre), hex(p.gris), hex(p.ligne), hex(s.accent));
    let survol = hex(mele(p.encre, p.win, 9));
    let titre = hex(mele(s.accent, p.win2, if s.contraste { 0 } else { 9 }));
    // Texte lisible sur l'accent, clair ou foncé.
    let lum = (s.accent[0] as u32 * 299 + s.accent[1] as u32 * 587 + s.accent[2] as u32 * 114) / 1000;
    let sur = if lum > 170 { "#1b1d21" } else { "#ffffff" };
    // Pas d'arrondi sur les menus et les bulles : sans gestionnaire de transparence, leurs coins seraient noirs.
    let (r, h, v, b) = (s.u(6), s.u(12), s.u(6), if s.contraste { 2 } else { 1 });
    let (tb, ic, bt) = (s.u(38), s.u(16), s.u(46));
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
"#, dark = if s.sombre { "-dark" } else { "" }, bh = s.u(24), bp = s.u(3), v2 = s.u(10))
}

/// Réglages communs aux applis X11 (norme XSETTINGS, relue à chaud) : thème, texte, curseur, boutons des fenêtres.
fn xsettings(s: &Style) -> String {
    format!("# Écrit par Lumen OS\nNet/ThemeName \"{}\"\nNet/IconThemeName \"Adwaita\"\nGtk/FontName \"Noto Sans 10\"\nGtk/DecorationLayout \"icon:minimize,maximize,close\"\nGtk/CursorThemeName \"Adwaita\"\nGtk/CursorThemeSize {}\nGdk/WindowScalingFactor {}\nGdk/UnscaledDPI {}\nXft/DPI {}\nXft/Antialias 1\nXft/Hinting 1\nXft/HintStyle \"hintslight\"\nXft/RGBA \"none\"\n",
        s.nom_gtk(), s.px(24), s.echelle(), s.reste() * 96 * 1024 / 100, s.taille * 96 * 1024 / 100)
}

const MARQUE: &str = "# Écrit par Lumen OS";

fn reglages_gtk(s: &Style) -> String {
    format!("{MARQUE}\n[Settings]\ngtk-theme-name={}\ngtk-font-name=Noto Sans 10\ngtk-application-prefer-dark-theme={}\ngtk-cursor-theme-size={}\ngtk-decoration-layout=icon:minimize,maximize,close\n", s.nom_gtk(), s.sombre, s.px(24))
}

// ---------------------------------------------------------------- Application

#[cfg(target_os = "linux")]
mod pose {
    use super::*;
    use std::io::Write;
    use std::path::{Path, PathBuf};
    use std::process::{Child, Command, Stdio};
    use std::sync::Mutex;

    static SERVICE: Mutex<Option<Child>> = Mutex::new(None);

    /// Écrit à côté puis renomme : une appli ne lit jamais un fichier à moitié écrit.
    fn ecrire(f: &Path, s: &str) -> std::io::Result<()> {
        if std::fs::read_to_string(f).is_ok_and(|a| a == s) { return Ok(()); }
        if let Some(d) = f.parent() { std::fs::create_dir_all(d)?; }
        let t = f.with_extension("lumen-tmp");
        std::fs::write(&t, s)?;
        std::fs::rename(&t, f)
    }

    fn lancer(prog: &str, args: &[&str], entree: Option<&str>) {
        let Ok(mut c) = Command::new(prog).args(args).stdin(if entree.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::null()).stderr(Stdio::null()).spawn() else { return };
        if let (Some(e), Some(mut i)) = (entree, c.stdin.take()) { let _ = i.write_all(e.as_bytes()); }
        let _ = c.wait();
    }

    /// Le service XSETTINGS tourne avec Lumen OS ; il relit son fichier au signal HUP.
    fn service(conf: &Path) {
        let mut g = SERVICE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(c) = g.as_mut() {
            if matches!(c.try_wait(), Ok(None)) { unsafe { libc::kill(c.id() as i32, libc::SIGHUP); } return; }
        }
        *g = Command::new("xsettingsd").arg("-c").arg(conf).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().ok();
    }

    pub fn poser(s: &Style, donnees: PathBuf, config: PathBuf) -> std::io::Result<()> {
        let themes = donnees.join("themes");
        let ob = themes.join("Lumen/openbox-3");
        for (n, c) in theme_openbox(s) { ecrire(&ob.join(n), &c)?; }
        let nom = s.nom_gtk();
        ecrire(&themes.join(&nom).join("gtk-3.0/gtk.css"), &theme_gtk(s))?;
        let conf = config.join("lumen-os/xsettingsd.conf");
        ecrire(&conf, &xsettings(s))?;
        // Réglages lus au démarrage des applis ; un fichier que l'utilisateur a écrit lui-même est laissé tel quel.
        for v in ["gtk-3.0", "gtk-4.0"] {
            let f = config.join(v).join("settings.ini");
            if std::fs::read_to_string(&f).map_or(!f.exists(), |a| a.starts_with(MARQUE)) { ecrire(&f, &reglages_gtk(s))?; }
        }
        lancer("xrdb", &["-nocpp", "-merge", "-"], Some(&format!("Xft.dpi: {}\nXcursor.size: {}\nXcursor.theme: Adwaita\n", s.taille * 96 / 100, s.px(24))));
        service(&conf);
        lancer("gsettings", &["set", "org.gnome.desktop.interface", "color-scheme", if s.sombre { "prefer-dark" } else { "default" }], None);
        // Openbox : fichier propre à la session, indiqué par lumen-os-session.
        if let Some(rc) = std::env::var_os("LUMEN_OPENBOX_RC").map(PathBuf::from) {
            ecrire(&rc, &regler_rc(&std::fs::read_to_string(&rc)?, s))?;
            lancer("openbox", &["--reconfigure"], None);
        }
        // Anciennes variantes du thème GTK.
        for e in std::fs::read_dir(&themes)?.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if n.starts_with("Lumen-") && n != nom { let _ = std::fs::remove_dir_all(e.path()); }
        }
        Ok(())
    }
}

/// Applique l'apparence de Lumen aux autres fenêtres. Sans effet hors de la session Lumen OS.
#[tauri::command]
pub async fn habiller(app: tauri::AppHandle, sombre: bool, accent: String, taille: u32, contraste: bool) -> Result<(), String> {
    if !std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") { return Ok(()); }
    let s = Style { sombre, accent: lire_couleur(&accent).ok_or("couleur inconnue")?, taille: taille.clamp(100, 300), contraste };
    #[cfg(target_os = "linux")]
    {
        use tauri::Manager;
        // Une pose à la fois, dans l'ordre des demandes.
        static TOUR: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let (d, c) = (app.path().data_dir().map_err(|e| e.to_string())?, app.path().config_dir().map_err(|e| e.to_string())?);
        let (s2, reste) = (s.clone(), s.reste());
        tauri::async_runtime::spawn_blocking(move || { let _g = TOUR.lock().unwrap_or_else(|e| e.into_inner()); pose::poser(&s2, d, c) })
            .await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
        // Menus et listes de Lumen lui-même et du Navigateur, même sans le service XSETTINGS.
        let app2 = app.clone();
        app.run_on_main_thread(move || {
            use gtk::prelude::*;
            if let Some(g) = gtk::Settings::default() {
                g.set_gtk_theme_name(Some(&s.nom_gtk()));
                let k = s.echelle() as i32;
                if let Ok(d) = gtk::gdk::Display::default().ok_or(()).and_then(|d| d.downcast::<gdkx11::X11Display>().map_err(|_| ())) {
                    d.set_window_scale(k);
                    // Les fenêtres déjà ouvertes gardent leur taille à l'écran : on leur fait recalculer leur mise en page.
                    for w in app2.windows().into_values() {
                        let Some(x) = w.gtk_window().ok().and_then(|g| g.window()).and_then(|g| g.downcast::<gdkx11::X11Window>().ok()) else { continue };
                        let _ = crate::xwin_cmd::redire_taille(x.xid() as u32);
                    }
                }
                // WebKit agrandit déjà ses pages d'après cette densité : Lumen et le Navigateur ont leur propre zoom,
                // elle reste donc à 96 ici, et ce sont les menus dont le texte est agrandi.
                g.set_gtk_xft_dpi(96 * 1024);
                g.set_gtk_font_name(Some(&format!("Noto Sans {}", s.reste() as f32 / 10.0)));
            }
        }).map_err(|e| e.to_string())?;
        crate::web_cmd::regler_echelle(&app, reste as f64 / 100.0);
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (app, s);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn st(sombre: bool, taille: u32) -> Style { Style { sombre, accent: [0xff, 0x7a, 0x59], taille, contraste: false } }

    #[test]
    fn couleurs() {
        assert_eq!(lire_couleur("#ff7a59"), Some([0xff, 0x7a, 0x59]));
        for x in ["ff7a59", "#fff", "#gg0000", "#ff7a59; }", ""] { assert_eq!(lire_couleur(x), None); }
        assert_eq!(mele([255; 3], [0; 3], 50), [128; 3]);
    }

    #[test]
    fn noms_et_tailles() {
        assert_eq!(st(true, 200).nom_gtk(), "Lumen-ff7a59-200-dark");
        assert_eq!(st(false, 100).nom_gtk(), "Lumen-ff7a59-100");
        assert!(xsettings(&st(false, 200)).contains("Xft/DPI 196608"));
        assert_eq!(st(false, 125).px(48), 60);
    }

    #[test]
    fn configuration_openbox() {
        let rc = include_str!("../../linux/openbox-rc.xml");
        let a = regler_rc(rc, &st(false, 200));
        assert!(a.contains("<theme><name>Lumen</name>") && a.contains("<bottom>96</bottom>"));
        assert_eq!(a.matches("<size>20</size>").count(), 2);
        // Rejouable : le fichier déjà réglé se règle à nouveau, et revient à l'identique.
        assert_eq!(regler_rc(&regler_rc(&a, &st(false, 100)), &st(false, 200)), a);
    }

    #[test]
    fn dessins_des_boutons() {
        assert!(xbm(10, |x, _| x == 0).contains("b_width 10") && xbm(10, |x, _| x == 0).contains("0x01, 0x00"));
        let t = theme_openbox(&st(true, 200));
        assert!(t.iter().any(|(n, c)| *n == "max_toggled.xbm" && c.contains("b_width 20")));
        assert!(t[0].1.contains("window.active.button.close.hover.bg.color: #d93f3f"));
    }
}
