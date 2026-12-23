//! Fenêtres des autres applis (Firefox, programmes .exe, applis de la Boutique) pour la barre des tâches de Lumen OS.
//! Linux (X11) : liste EWMH du gestionnaire de fenêtres (Openbox), activation, réduction et fermeture.
//! Ailleurs, la liste est vide : le système affiche déjà sa propre barre des tâches.

use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExtWin {
    pub id: u32,
    pub title: String,
    /// Nom du programme (WM_CLASS), pour regrouper et pour l'initiale de secours.
    pub class: String,
    pub active: bool,
    /// Réduite dans la barre des tâches.
    pub hidden: bool,
    /// Icône 32 × 32 en PNG (adresse data:), si la fenêtre en fournit une.
    pub icon: Option<String>,
}

// ---------------------------------------------------------------- Icône PNG (sans bibliothèque)

fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xffff_ffffu32;
    for &b in data {
        c ^= b as u32;
        for _ in 0..8 { c = if c & 1 != 0 { 0xedb8_8320 ^ (c >> 1) } else { c >> 1 }; }
    }
    !c
}

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend((data.len() as u32).to_be_bytes());
    let start = out.len();
    out.extend(kind);
    out.extend(data);
    let crc = crc32(&out[start..]);
    out.extend(crc.to_be_bytes());
}

/// PNG RGBA non compressé (blocs « stored » de zlib) : quelques kilo-octets pour 32 × 32.
pub fn png_rgba(w: u32, h: u32, rgba: &[u8]) -> Vec<u8> {
    let mut raw = Vec::with_capacity((w * 4 + 1) as usize * h as usize);
    for row in rgba.chunks(w as usize * 4) { raw.push(0); raw.extend(row); }
    let mut z = vec![0x78, 0x01];
    let blocks: Vec<&[u8]> = raw.chunks(65_535).collect();
    for (i, b) in blocks.iter().enumerate() {
        z.push(u8::from(i + 1 == blocks.len()));
        z.extend((b.len() as u16).to_le_bytes());
        z.extend((!(b.len() as u16)).to_le_bytes());
        z.extend(*b);
    }
    let (mut a, mut b) = (1u32, 0u32);
    for &x in &raw { a = (a + x as u32) % 65_521; b = (b + a) % 65_521; }
    z.extend(((b << 16) | a).to_be_bytes());
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    let mut ihdr = Vec::new();
    ihdr.extend(w.to_be_bytes()); ihdr.extend(h.to_be_bytes());
    ihdr.extend([8, 6, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"IDAT", &z);
    chunk(&mut out, b"IEND", &[]);
    out
}

fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 { s.push(if i <= c.len() { T[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' }); }
    }
    s
}

/// Icône _NET_WM_ICON (suite de largeur, hauteur, pixels ARGB) : la taille la plus proche de 32, ramenée à 32 × 32.
pub fn icon_from_netwm(v: &[u32]) -> Option<String> {
    let mut i = 0;
    let mut best: Option<(u32, u32, &[u32])> = None;
    while i + 2 <= v.len() {
        let (w, h) = (v[i], v[i + 1]);
        let n = (w as usize).checked_mul(h as usize)?;
        if w == 0 || h == 0 || i + 2 + n > v.len() { break; }
        let px = &v[i + 2..i + 2 + n];
        let score = |w: u32| if w >= 32 { w - 32 } else { 1000 + 32 - w };
        if best.is_none_or(|(bw, _, _)| score(w) < score(bw)) { best = Some((w, h, px)); }
        i += 2 + n;
    }
    let (w, h, px) = best?;
    const S: u32 = 32;
    let mut rgba = Vec::with_capacity((S * S * 4) as usize);
    for y in 0..S {
        for x in 0..S {
            let p = px[((y * h / S) * w + x * w / S) as usize];
            rgba.extend([(p >> 16) as u8, (p >> 8) as u8, p as u8, (p >> 24) as u8]);
        }
    }
    Some(format!("data:image/png;base64,{}", base64(&png_rgba(S, S, &rgba))))
}

// ---------------------------------------------------------------- X11

#[cfg(target_os = "linux")]
mod x {
    use super::{icon_from_netwm, ExtWin};
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{AtomEnum, ClientMessageEvent, ConnectionExt, EventMask, Window};
    use x11rb::rust_connection::RustConnection;

    struct X { c: RustConnection, root: Window, a: HashMap<&'static str, u32>, icons: HashMap<u32, Option<String>> }

    const NAMES: [&str; 16] = ["_NET_CLIENT_LIST", "_NET_ACTIVE_WINDOW", "_NET_WM_NAME", "UTF8_STRING", "_NET_WM_STATE", "_NET_WM_STATE_HIDDEN",
        "_NET_WM_STATE_SKIP_TASKBAR", "_NET_WM_WINDOW_TYPE", "_NET_WM_WINDOW_TYPE_NORMAL", "_NET_WM_WINDOW_TYPE_DIALOG", "_NET_WM_PID",
        "_NET_WM_ICON", "_NET_CLOSE_WINDOW", "WM_CHANGE_STATE", "_NET_WM_WINDOW_TYPE_UTILITY",
        "_NET_WM_WINDOW_TYPE_DESKTOP"];

    fn conn() -> &'static Mutex<Option<X>> {
        static C: OnceLock<Mutex<Option<X>>> = OnceLock::new();
        C.get_or_init(|| Mutex::new(None))
    }

    fn open() -> Option<X> {
        std::env::var_os("DISPLAY")?;
        let (c, n) = x11rb::connect(None).ok()?;
        let root = c.setup().roots[n].root;
        let mut a = HashMap::new();
        for name in NAMES { a.insert(name, c.intern_atom(false, name.as_bytes()).ok()?.reply().ok()?.atom); }
        Some(X { c, root, a, icons: HashMap::new() })
    }

    impl X {
        fn prop32(&self, w: Window, p: u32, max: u32) -> Vec<u32> {
            self.c.get_property(false, w, p, AtomEnum::ANY, 0, max).ok().and_then(|r| r.reply().ok())
                .and_then(|r| r.value32().map(|v| v.collect())).unwrap_or_default()
        }
        fn text(&self, w: Window, p: u32) -> Option<String> {
            let r = self.c.get_property(false, w, p, AtomEnum::ANY, 0, 1024).ok()?.reply().ok()?;
            let s = String::from_utf8_lossy(&r.value).trim_end_matches('\0').trim().to_string();
            (!s.is_empty()).then_some(s)
        }
        fn list(&mut self) -> Vec<ExtWin> {
            let me = std::process::id();
            let active = self.prop32(self.root, self.a["_NET_ACTIVE_WINDOW"], 1).first().copied().unwrap_or(0);
            let ids = self.prop32(self.root, self.a["_NET_CLIENT_LIST"], 4096);
            let ok_types = [self.a["_NET_WM_WINDOW_TYPE_NORMAL"], self.a["_NET_WM_WINDOW_TYPE_DIALOG"]];
            let mut out = Vec::new();
            for &w in &ids {
                if self.prop32(w, self.a["_NET_WM_PID"], 1).first() == Some(&me) { continue; }
                let state = self.prop32(w, self.a["_NET_WM_STATE"], 64);
                if state.contains(&self.a["_NET_WM_STATE_SKIP_TASKBAR"]) { continue; }
                let types = self.prop32(w, self.a["_NET_WM_WINDOW_TYPE"], 16);
                if !types.is_empty() && !types.iter().any(|t| ok_types.contains(t)) { continue; }
                let class = self.text(w, AtomEnum::WM_CLASS.into())
                    .map(|s| s.split('\0').next_back().unwrap_or_default().to_string()).unwrap_or_default();
                if class.eq_ignore_ascii_case("lumen-os") { continue; }
                let title = self.text(w, self.a["_NET_WM_NAME"]).or_else(|| self.text(w, AtomEnum::WM_NAME.into())).unwrap_or_else(|| class.clone());
                let icon = match self.icons.get(&w) {
                    Some(i) => i.clone(),
                    None => {
                        let i = icon_from_netwm(&self.prop32(w, self.a["_NET_WM_ICON"], 1 << 20));
                        self.icons.insert(w, i.clone());
                        i
                    }
                };
                out.push(ExtWin { id: w, title, class, active: w == active, hidden: state.contains(&self.a["_NET_WM_STATE_HIDDEN"]), icon });
            }
            self.icons.retain(|k, _| ids.contains(k));
            out
        }
        fn send(&self, w: Window, kind: &str, data: [u32; 5]) -> Result<(), String> {
            let ev = ClientMessageEvent::new(32, w, self.a[kind], data);
            self.c.send_event(false, self.root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, ev).map_err(|e| e.to_string())?;
            self.c.flush().map_err(|e| e.to_string())
        }
    }

    /// Déclare une fenêtre de Lumen OS comme « bureau » (toujours sous les applis) ou comme fenêtre normale (verrouillage).
    /// Sans cela, Openbox fait passer une fenêtre plein écran devant toutes les autres dès qu'elle a le clavier :
    /// il suffisait que la souris sorte d'une appli pour que celle-ci disparaisse derrière Lumen OS.
    pub fn set_desktop(w: Window, on: bool) -> Result<(), String> {
        use x11rb::protocol::xproto::PropMode;
        use x11rb::wrapper::ConnectionExt as _;
        with(|x| {
            let kind = x.a[if on { "_NET_WM_WINDOW_TYPE_DESKTOP" } else { "_NET_WM_WINDOW_TYPE_NORMAL" }];
            if x.prop32(w, x.a["_NET_WM_WINDOW_TYPE"], 16) == [kind] { return Ok(()); }
            let go = || -> Result<(), Box<dyn std::error::Error>> {
                x.c.change_property32(PropMode::REPLACE, w, x.a["_NET_WM_WINDOW_TYPE"], AtomEnum::ATOM, &[kind])?;
                // Openbox ne relit le type d'une fenêtre déjà ouverte que si WM_TRANSIENT_FOR change. Une fenêtre
                // « rattachée à elle-même » est ignorée : l'écrire puis l'effacer ne change rien d'autre.
                x.c.change_property32(PropMode::REPLACE, w, AtomEnum::WM_TRANSIENT_FOR, AtomEnum::WINDOW, &[w])?;
                x.c.delete_property(w, AtomEnum::WM_TRANSIENT_FOR.into())?;
                x.c.flush()?;
                Ok(())
            };
            go().map_err(|e| e.to_string())
        }).unwrap_or_else(|| Err("affichage X11 indisponible".into()))
    }

    /// Renvoie à une fenêtre de Lumen sa propre taille, comme si elle venait de changer : GTK refait sa mise en page.
    pub fn resend_size(w: Window) -> Result<(), String> {
        use x11rb::protocol::xproto::{ConfigureNotifyEvent, CONFIGURE_NOTIFY_EVENT};
        with(|x| {
            let go = || -> Result<(), Box<dyn std::error::Error>> {
                let g = x.c.get_geometry(w)?.reply()?;
                let p = x.c.translate_coordinates(w, x.root, 0, 0)?.reply()?;
                // GTK ignore une taille identique à la dernière connue : une taille voisine d'abord, puis la vraie.
                for m in [2, 0] {
                    let ev = ConfigureNotifyEvent { response_type: CONFIGURE_NOTIFY_EVENT, sequence: 0, event: w, window: w, above_sibling: x11rb::NONE,
                        x: p.dst_x, y: p.dst_y, width: g.width.saturating_sub(m).max(1), height: g.height.saturating_sub(m).max(1), border_width: 0, override_redirect: false };
                    x.c.send_event(false, w, EventMask::STRUCTURE_NOTIFY, ev)?;
                }
                x.c.flush()?;
                Ok(())
            };
            go().map_err(|e| e.to_string())
        }).unwrap_or_else(|| Err("affichage X11 indisponible".into()))
    }

    fn with<T>(f: impl FnOnce(&mut X) -> T) -> Option<T> {
        let mut g = conn().lock().ok()?;
        if g.is_none() { *g = open(); }
        let r = g.as_mut().map(f);
        // Connexion perdue (serveur X redémarré) : on la rouvrira au prochain appel.
        if g.as_ref().is_some_and(|x| x.c.flush().is_err()) { *g = None; }
        r
    }

    pub fn list() -> Vec<ExtWin> { with(|x| x.list()).unwrap_or_default() }

    /// Image de tout l'écran : largeur et hauteur (u32 petit-boutiste) puis les pixels RGBA.
    pub fn capture() -> Result<Vec<u8>, String> {
        use x11rb::protocol::xproto::ImageFormat;
        with(|x| {
            let s = &x.c.setup().roots[0];
            let (w, h) = (s.width_in_pixels, s.height_in_pixels);
            let bpp = x.c.setup().pixmap_formats.iter().find(|f| f.depth == s.root_depth).map(|f| f.bits_per_pixel).unwrap_or(0);
            if bpp != 32 { return Err(format!("format d'écran non pris en charge ({bpp} bits)")); }
            let img = x.c.get_image(ImageFormat::Z_PIXMAP, x.root, 0, 0, w, h, !0).map_err(|e| e.to_string())?.reply().map_err(|e| e.to_string())?;
            Ok(super::bgrx_to_rgba(w as u32, h as u32, &img.data))
        }).unwrap_or_else(|| Err("affichage X11 indisponible".into()))
    }
    /// Temps écoulé depuis la dernière action au clavier ou à la souris, dans n'importe quelle appli.
    pub fn idle_ms() -> Option<u64> {
        use x11rb::protocol::screensaver::ConnectionExt as _;
        with(|x| x.c.screensaver_query_info(x.root).ok()?.reply().ok().map(|r| r.ms_since_user_input as u64)).flatten()
    }
    pub fn act(id: u32, action: &str) -> Result<(), String> {
        with(|x| match action {
            // Source 2 : demande venue d'une barre des tâches (Openbox l'honore toujours).
            "activate" => x.send(id, "_NET_ACTIVE_WINDOW", [2, 0, 0, 0, 0]),
            "minimize" => x.send(id, "WM_CHANGE_STATE", [3, 0, 0, 0, 0]),
            "close" => x.send(id, "_NET_CLOSE_WINDOW", [0, 2, 0, 0, 0]),
            _ => Err("action inconnue".into()),
        }).unwrap_or_else(|| Err("affichage X11 indisponible".into()))
    }
}

/// Pixels BGRX (X11, 32 bits) → en-tête largeur/hauteur + RGBA opaque.
pub fn bgrx_to_rgba(w: u32, h: u32, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(8 + data.len());
    out.extend(w.to_le_bytes());
    out.extend(h.to_le_bytes());
    for p in data.chunks_exact(4) { out.extend([p[2], p[1], p[0], 255]); }
    out
}

/// Capture d'écran de la session Lumen OS (Linux) ; ailleurs, l'interface passe par le partage d'écran du navigateur.
#[tauri::command]
pub async fn screen_capture() -> Result<tauri::ipc::Response, String> {
    #[cfg(target_os = "linux")]
    { tauri::async_runtime::spawn_blocking(x::capture).await.map_err(|e| e.to_string())?.map(tauri::ipc::Response::new) }
    #[cfg(not(target_os = "linux"))]
    { Err("non pris en charge sur ce système".into()) }
}

/// Inactivité de l'utilisateur (ms), pour le verrouillage automatique ; 0 si une appli l'empêche (vidéo en cours).
/// None hors de la session Lumen OS : l'interface mesure alors l'activité elle-même.
#[tauri::command]
pub async fn idle_ms() -> Option<u64> {
    #[cfg(target_os = "linux")]
    {
        if crate::notif_srv::inhibited() { return Some(0); }
        tauri::async_runtime::spawn_blocking(x::idle_ms).await.ok().flatten()
    }
    #[cfg(not(target_os = "linux"))]
    { None }
}

/// Fenêtres des autres applis, et action sur l'une d'elles, pour le verrouillage de l'écran.
#[cfg(target_os = "linux")]
pub(crate) fn ext_list() -> Vec<ExtWin> { x::list() }
#[cfg(target_os = "linux")]
pub(crate) fn ext_act(id: u32, action: &str) -> Result<(), String> { x::act(id, action) }

#[cfg(target_os = "linux")]
pub(crate) fn set_desktop(id: u32, on: bool) -> Result<(), String> { x::set_desktop(id, on) }

#[cfg(target_os = "linux")]
pub(crate) fn redire_taille(id: u32) -> Result<(), String> { x::resend_size(id) }

#[tauri::command]
pub async fn ext_windows() -> Vec<ExtWin> {
    #[cfg(target_os = "linux")]
    { tauri::async_runtime::spawn_blocking(x::list).await.unwrap_or_default() }
    #[cfg(not(target_os = "linux"))]
    { Vec::new() }
}

#[tauri::command]
pub fn ext_window_action(id: u32, action: String) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    { x::act(id, &action) }
    #[cfg(not(target_os = "linux"))]
    { let _ = (id, action); Err("non pris en charge sur ce système".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn png_valide() {
        let p = png_rgba(2, 1, &[255, 0, 0, 255, 0, 0, 255, 128]);
        assert_eq!(&p[..8], b"\x89PNG\r\n\x1a\n");
        assert_eq!(&p[12..16], b"IHDR");
        assert_eq!(crc32(b"IEND"), 0xae42_6082);
        assert_eq!(&p[p.len() - 8..p.len() - 4], b"IEND");
    }

    #[test]
    fn pixels_rgba() {
        assert_eq!(bgrx_to_rgba(1, 1, &[10, 20, 30, 0]), vec![1, 0, 0, 0, 1, 0, 0, 0, 30, 20, 10, 255]);
    }

    #[test]
    fn base64_standard() {
        assert_eq!(base64(b"Lumen"), "THVtZW4=");
        assert_eq!(base64(b"ab"), "YWI=");
        assert_eq!(base64(b"abc"), "YWJj");
    }

    #[test]
    fn icone_la_plus_proche_de_32() {
        let mut v = vec![16, 16]; v.extend(std::iter::repeat_n(0xff00_00ff, 256));
        v.extend([48, 48]); v.extend(std::iter::repeat_n(0xffff_0000, 48 * 48));
        let s = icon_from_netwm(&v).unwrap();
        assert!(s.starts_with("data:image/png;base64,iVBORw0KGgo"));
        assert_eq!(icon_from_netwm(&[]), None);
        assert_eq!(icon_from_netwm(&[100, 100, 1]), None); // données tronquées
    }
}

/// Essai sur un vrai affichage : DISPLAY=:9 cargo test fenetres_reelles -- --ignored --nocapture
#[cfg(all(test, target_os = "linux"))]
#[test]
#[ignore]
fn fenetres_reelles() {
    let v = x::list();
    for w in &v { println!("{} {:?} {:?} actif={} réduit={} icône={}", w.id, w.title, w.class, w.active, w.hidden, w.icon.as_ref().map_or(0, |i| i.len())); }
    let shot = x::capture().unwrap();
    assert_eq!(shot.len(), 8 + 1280 * 800 * 4);
    if let Some(w) = v.first() {
        x::act(w.id, "minimize").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(x::list().iter().find(|x| x.id == w.id).unwrap().hidden);
        x::act(w.id, "activate").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let after = x::list();
        let again = after.iter().find(|x| x.id == w.id).unwrap();
        assert!(!again.hidden && again.active);
        if let Some(i) = &again.icon { std::fs::write("/tmp/icone-fenetre.txt", i).unwrap(); }
    }
}
