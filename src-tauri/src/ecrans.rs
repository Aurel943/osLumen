//! Plusieurs écrans dans la session Lumen OS (Linux) : Lumen OS occupe l'écran où il a démarré ; chaque autre
//! écran reçoit une fenêtre « fond » qui affiche le fond d'écran, sous les fenêtres des applis (qu'Openbox y place
//! et agrandit normalement). Sans elle, un deuxième écran resterait noir. Les écrans branchés, débranchés ou
//! réglés autrement (Paramètres › Écrans) sont suivis toutes les 3 secondes.

use tauri::{Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

/// Rectangle d'un écran (pixels physiques).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect { pub x: i32, pub y: i32, pub w: u32, pub h: u32 }

impl Rect {
    fn of(m: &Monitor) -> Self { Rect { x: m.position().x, y: m.position().y, w: m.size().width, h: m.size().height } }
    /// Nom de la fenêtre de fond d'un écran, d'après sa position (lettres, chiffres et tirets seulement).
    pub fn label(&self) -> String {
        let n = |v: i32| if v < 0 { format!("m{}", -v) } else { v.to_string() };
        format!("fond-{}-{}", n(self.x), n(self.y))
    }
}

/// Écrans à couvrir d'un fond : tous sauf celui de Lumen OS (et sans doublon, pour les écrans en miroir).
pub fn others(all: &[Rect], main: Option<Rect>) -> Vec<Rect> {
    let mut v: Vec<Rect> = Vec::new();
    for r in all {
        let mirror_of_main = main.is_some_and(|m| m.x == r.x && m.y == r.y);
        if !mirror_of_main && !v.iter().any(|o| o.x == r.x && o.y == r.y) { v.push(*r); }
    }
    v
}

pub fn start(app: &tauri::AppHandle) {
    if !std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") { return; }
    #[cfg(target_os = "linux")]
    clavier(app);
    let app = app.clone();
    std::thread::spawn(move || {
        // Laisse d'abord la fenêtre principale se mettre en plein écran.
        std::thread::sleep(std::time::Duration::from_secs(2));
        loop {
            sync(&app);
            desktop(&app);
            std::thread::sleep(std::time::Duration::from_secs(3));
        }
    });
}

/// Openbox ne donne jamais le clavier à un « bureau » quand la souris y entre ou y clique : Lumen OS le reprend
/// lui-même. Sinon, après une appli de l'ordinateur, on taperait encore dans celle-ci en étant dans Lumen OS.
#[cfg(target_os = "linux")]
fn clavier(app: &tauri::AppHandle) {
    use gtk::{gdk, glib, prelude::*};
    /// `clic` : après un clic, toujours ; au survol, sauf si un menu ouvert tient la souris.
    fn reprend(w: &impl IsA<gtk::Widget>, time: u32, clic: bool) {
        let Some(g) = w.toplevel().and_then(|t| t.downcast::<gtk::Window>().ok()) else { return };
        let tenue = || {
            let d = g.display();
            gtk::grab_get_current().is_some() || d.default_seat().and_then(|s| s.pointer()).is_some_and(|p| d.device_is_grabbed(&p))
        };
        if g.is_active() || (!clic && tenue()) { return; }
        if let Some(f) = g.window() { f.focus(time); }
    }
    let Some(main) = app.get_webview_window("main") else { return };
    let _ = main.with_webview(|v| {
        let v = v.inner();
        v.add_events(gdk::EventMask::ENTER_NOTIFY_MASK | gdk::EventMask::BUTTON_PRESS_MASK);
        v.connect_enter_notify_event(|w, e| {
            if e.mode() == gdk::CrossingMode::Normal { reprend(w, e.time(), false); }
            glib::Propagation::Proceed
        });
        v.connect_button_press_event(|w, e| { reprend(w, e.time(), true); glib::Propagation::Proceed });
    });
}

/// Lumen OS et les fonds sont le bureau : sous les fenêtres des applis, même quand ils ont le clavier.
/// Écran verrouillé, la fenêtre principale redevient une fenêtre normale, pour rester devant tout.
pub fn desktop(app: &tauri::AppHandle) {
    #[cfg(target_os = "linux")]
    {
        if !std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") { return; }
        let a = app.clone();
        // Tout se fait sur le fil principal : l'état du verrouillage est lu au moment d'agir, sans ordre croisé.
        let _ = app.run_on_main_thread(move || {
            use gtk::prelude::*;
            for (label, w) in a.webview_windows() {
                if label != "main" && !label.starts_with("fond-") { continue; }
                let on = label != "main" || !crate::lock_cmd::locked();
                let Some(x) = w.gtk_window().ok().and_then(|g| g.window()).and_then(|g| g.downcast::<gdkx11::X11Window>().ok()) else { continue };
                let _ = crate::xwin_cmd::set_desktop(x.xid() as u32, on);
            }
        });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}

fn sync(app: &tauri::AppHandle) {
    let Some(main) = app.get_webview_window("main") else { return };
    let all: Vec<Rect> = app.available_monitors().unwrap_or_default().iter().map(Rect::of).collect();
    if all.is_empty() { return; }
    let cur = main.current_monitor().ok().flatten().map(|m| Rect::of(&m));
    let want = others(&all, cur);
    let labels: Vec<String> = want.iter().map(Rect::label).collect();
    // Écrans débranchés : leur fond disparaît.
    for (label, w) in app.webview_windows() {
        if label.starts_with("fond-") && !labels.contains(&label) { let _ = w.destroy(); }
    }
    for r in want {
        let label = r.label();
        if let Some(w) = app.get_webview_window(&label) {
            // Même position, autre définition : on suit.
            if w.outer_size().ok() != Some(PhysicalSize::new(r.w, r.h)) {
                let _ = w.set_fullscreen(false);
                let _ = w.set_size(PhysicalSize::new(r.w, r.h));
                let _ = w.set_fullscreen(true);
            }
            continue;
        }
        let built = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("fond.html".into()))
            .title("Lumen OS fond")
            .decorations(false)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .always_on_bottom(true)
            .build();
        if let Ok(w) = built {
            let _ = w.set_position(PhysicalPosition::new(r.x, r.y));
            let _ = w.set_size(PhysicalSize::new(r.w, r.h));
            let _ = w.show();
            let _ = w.set_fullscreen(true);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_fond_par_autre_ecran() {
        let a = Rect { x: 0, y: 0, w: 1920, h: 1080 };
        let b = Rect { x: 1920, y: 0, w: 1280, h: 1024 };
        let c = Rect { x: -1280, y: 0, w: 1280, h: 800 };
        assert_eq!(others(&[a, b, c], Some(a)), vec![b, c]);
        assert_eq!(others(&[a, b], Some(b)), vec![a]);
        // Écrans en miroir (même position) : pas de fond par-dessus Lumen OS.
        assert_eq!(others(&[a, Rect { w: 1280, h: 720, ..a }], Some(a)), vec![]);
        assert_eq!(b.label(), "fond-1920-0");
        assert_eq!(c.label(), "fond-m1280-0");
    }
}
