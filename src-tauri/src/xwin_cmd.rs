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
    /// Bureau virtuel (0 : le premier) ; -1 : sur tous.
    pub desk: i64,
    /// Agrandie.
    pub max: bool,
    /// Plein écran (vidéo, jeu) : passe même devant la barre des tâches.
    pub full: bool,
    /// Cadre visible, en pixels de l'écran (sans l'ombre que certaines applis dessinent autour d'elles).
    pub x: i32, pub y: i32, pub w: i32, pub h: i32,
    /// Fenêtre du Navigateur de Lumen : son nom (« web1 ») ; rien pour les autres applis.
    pub label: Option<String>,
}

/// Rectangle en pixels de l'écran.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Rect { pub x: i32, pub y: i32, pub w: i32, pub h: i32 }

impl Rect {
    pub fn croise(&self, o: &Rect) -> bool { self.x < o.x + o.w && o.x < self.x + self.w && self.y < o.y + o.h && o.y < self.y + self.h }
    /// Ce qui reste de self une fois o retiré : au plus quatre morceaux.
    pub fn moins(&self, o: &Rect) -> Vec<Rect> {
        if !self.croise(o) { return vec![*self]; }
        let (x1, y1, x2, y2) = (self.x.max(o.x), self.y.max(o.y), (self.x + self.w).min(o.x + o.w), (self.y + self.h).min(o.y + o.h));
        [Rect { x: self.x, y: self.y, w: self.w, h: y1 - self.y }, Rect { x: self.x, y: y2, w: self.w, h: self.y + self.h - y2 },
         Rect { x: self.x, y: y1, w: x1 - self.x, h: y2 - y1 }, Rect { x: x2, y: y1, w: self.x + self.w - x2, h: y2 - y1 }]
            .into_iter().filter(|r| r.w > 0 && r.h > 0).collect()
    }
}

/// Bords d'une fenêtre : gauche, droite, haut, bas.
pub type Bords = [i32; 4];

/// Position du coin du cadre et taille du contenu à demander au gestionnaire de fenêtres pour que la partie visible
/// occupe `r`. `cadre` : bordures et barre de titre d'Openbox ; `ombre` : marge transparente dessinée par l'appli.
pub fn demande(r: Rect, cadre: Bords, ombre: Bords) -> Rect {
    Rect { x: r.x - ombre[0], y: r.y - ombre[2], w: (r.w + ombre[0] + ombre[1] - cadre[0] - cadre[1]).max(1), h: (r.h + ombre[2] + ombre[3] - cadre[2] - cadre[3]).max(1) }
}

/// Zone de Lumen OS (fenêtre, menu, notification, barre) : ses coins sont arrondis de `rayon`, et les fenêtres
/// `sous` des autres applis passent devant elle.
#[derive(Clone, Debug, PartialEq)]
pub struct Zone { pub r: Rect, pub rayon: i32, pub sous: Vec<u32> }

fn retirer(v: Vec<Rect>, o: &Rect) -> Vec<Rect> { v.iter().flat_map(|r| r.moins(o)).collect() }

impl Zone {
    /// Zone sans ses coins : une ligne d'un pixel par rangée arrondie.
    fn arrondie(&self) -> Vec<Rect> {
        let (r, n) = (self.r, self.rayon.min(self.r.w / 2).min(self.r.h / 2).max(0));
        let mut v = vec![Rect { y: r.y + n, h: r.h - 2 * n, ..r }];
        for i in 0..n {
            let dy = n as f64 - i as f64 - 0.5;
            let d = (n as f64 - ((n * n) as f64 - dy * dy).max(0.0).sqrt()).round() as i32;
            v.push(Rect { x: r.x + d, y: r.y + i, w: r.w - 2 * d, h: 1 });
            v.push(Rect { x: r.x + d, y: r.y + r.h - 1 - i, w: r.w - 2 * d, h: 1 });
        }
        v
    }
}

/// Forme de la fenêtre de Lumen OS quand elle passe devant les autres applis : tout l'écran, percé à
/// l'emplacement des autres fenêtres, sauf là où quelque chose de Lumen doit être vu par-dessus.
/// Rien si aucune zone de Lumen n'est devant une autre appli : la fenêtre reste alors dessous.
pub fn percer(ecran: Rect, autres: &[(u32, Rect)], zones: &[Zone]) -> Option<Vec<Rect>> {
    let devant: Vec<Rect> = zones.iter().filter(|z| autres.iter().any(|(_, o)| o.croise(&z.r))).flat_map(|z| {
        autres.iter().filter(|(id, _)| z.sous.contains(id)).fold(z.arrondie(), |v, (_, o)| retirer(v, o))
    }).filter(|r| r.w > 0 && r.h > 0).collect();
    if !devant.iter().any(|r| autres.iter().any(|(_, o)| o.croise(r))) { return None; }
    let mut v = autres.iter().fold(vec![ecran], |v, (_, o)| retirer(v, o));
    v.extend(devant);
    Some(v)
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
pub(crate) mod x {
    use super::{demande, icon_from_netwm, percer, Bords, ExtWin, Rect, Zone};
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};
    use x11rb::connection::Connection;
    use x11rb::protocol::randr::ConnectionExt as _;
    use x11rb::protocol::shape::{self, ConnectionExt as _};
    use x11rb::protocol::xproto::{AtomEnum, ClientMessageEvent, ClipOrdering, ConnectionExt, EventMask, Rectangle, Window};
    use x11rb::rust_connection::RustConnection;

    /// Écrans à couvrir : tous sauf celui qui contient ce point (des écrans en double image se recouvrent : gardés visibles).
    pub(super) fn autres_ecrans(e: &[Rect], (px, py): (i32, i32)) -> Vec<Rect> {
        e.iter().copied().filter(|r| !(px >= r.x && py >= r.y && px < r.x + r.w && py < r.y + r.h)).collect()
    }
    struct X { c: RustConnection, root: Window, a: HashMap<&'static str, u32>, icons: HashMap<u32, Option<String>>, /** Voiles posés sur les autres écrans pendant le verrouillage. */ voiles: Vec<Window> }

    const NAMES: [&str; 33] = ["_NET_CLIENT_LIST", "_NET_ACTIVE_WINDOW", "_NET_WM_NAME", "UTF8_STRING", "_NET_WM_STATE", "_NET_WM_STATE_HIDDEN",
        "_NET_WM_STATE_SKIP_TASKBAR", "_NET_WM_WINDOW_TYPE", "_NET_WM_WINDOW_TYPE_NORMAL", "_NET_WM_WINDOW_TYPE_DIALOG", "_NET_WM_PID",
        "_NET_WM_ICON", "_NET_CLOSE_WINDOW", "WM_CHANGE_STATE", "_NET_WM_WINDOW_TYPE_UTILITY", "_NET_WM_DESKTOP", "_NET_CURRENT_DESKTOP",
        "_NET_NUMBER_OF_DESKTOPS", "_NET_FRAME_EXTENTS", "_GTK_FRAME_EXTENTS", "_NET_MOVERESIZE_WINDOW", "_NET_WM_STATE_MAXIMIZED_VERT",
        "_NET_WM_STATE_MAXIMIZED_HORZ", "_NET_WM_STATE_ABOVE", "_NET_WM_STATE_BELOW", "_NET_WM_STATE_FULLSCREEN", "WM_WINDOW_ROLE",
        "_NET_WM_WINDOW_TYPE_DESKTOP", "_NET_WM_WINDOW_TYPE_DOCK", "_NET_WM_WINDOW_TYPE_SPLASH", "_NET_WM_WINDOW_TYPE_TOOLBAR", "_NET_WM_WINDOW_TYPE_MENU", "_OB_WM_STATE_UNDECORATED"];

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
        Some(X { c, root, a, icons: HashMap::new(), voiles: Vec::new() })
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
        fn bords(&self, w: Window, p: &str) -> Bords {
            let v = self.prop32(w, self.a[p], 4);
            if v.len() == 4 { [v[0] as i32, v[1] as i32, v[2] as i32, v[3] as i32] } else { [0; 4] }
        }
        /// Partie visible d'une fenêtre, cadre d'Openbox compris.
        fn cadre(&self, w: Window) -> Option<Rect> {
            let g = self.c.get_geometry(w).ok()?.reply().ok()?;
            let t = self.c.translate_coordinates(w, self.root, 0, 0).ok()?.reply().ok()?;
            let (f, o) = (self.bords(w, "_NET_FRAME_EXTENTS"), self.bords(w, "_GTK_FRAME_EXTENTS"));
            Some(Rect { x: t.dst_x as i32 - f[0] + o[0], y: t.dst_y as i32 - f[2] + o[2],
                w: g.width as i32 + f[0] + f[1] - o[0] - o[1], h: g.height as i32 + f[2] + f[3] - o[2] - o[3] })
        }
        fn ids(&self) -> Vec<u32> { self.prop32(self.root, self.a["_NET_CLIENT_LIST"], 4096) }
        fn est_a_nous(&self, w: Window) -> bool { self.prop32(w, self.a["_NET_WM_PID"], 1).first() == Some(&std::process::id()) }
        /// Rôle donné à nos propres fenêtres au démarrage : « main », « fond », « web1 »…
        fn role(&self, w: Window) -> Option<String> { self.text(w, self.a["WM_WINDOW_ROLE"]) }
        fn principale(&self) -> Option<u32> { self.ids().into_iter().find(|&w| self.est_a_nous(w) && self.role(w).as_deref() == Some("main")) }
        fn bureau(&self) -> i64 { self.prop32(self.root, self.a["_NET_CURRENT_DESKTOP"], 1).first().copied().unwrap_or(0) as i64 }

        /// Nom que l'appli donne à cette fenêtre.
        fn classe(&self, w: Window) -> String {
            self.text(w, AtomEnum::WM_CLASS.into()).map(|s| s.split('\0').next_back().unwrap_or_default().to_string()).unwrap_or_default()
        }
        fn list(&mut self, nous: bool) -> Vec<ExtWin> {
            let active = self.prop32(self.root, self.a["_NET_ACTIVE_WINDOW"], 1).first().copied().unwrap_or(0);
            let ids = self.ids();
            let ok_types = [self.a["_NET_WM_WINDOW_TYPE_NORMAL"], self.a["_NET_WM_WINDOW_TYPE_DIALOG"]];
            let mut out = Vec::new();
            for &w in &ids {
                let label = if self.est_a_nous(w) { if !nous { continue; } self.role(w).filter(|r| r.starts_with("web")) } else { None };
                if label.is_none() && self.est_a_nous(w) { continue; }
                let state = self.prop32(w, self.a["_NET_WM_STATE"], 64);
                if state.contains(&self.a["_NET_WM_STATE_SKIP_TASKBAR"]) { continue; }
                let types = self.prop32(w, self.a["_NET_WM_WINDOW_TYPE"], 16);
                if !types.is_empty() && !types.iter().any(|t| ok_types.contains(t)) { continue; }
                // Boîte de dialogue : elle appartient à l'appli de sa fenêtre, même si elle porte un autre nom (LibreOffice).
                let mere = self.prop32(w, AtomEnum::WM_TRANSIENT_FOR.into(), 1).first().copied().filter(|m| *m != w && ids.contains(m)).unwrap_or(w);
                let class = self.classe(mere);
                // Une ancienne instance de Lumen OS qui se ferme n'est pas une autre appli.
                if label.is_none() && class.eq_ignore_ascii_case("lumen-os") { continue; }
                let title = self.text(w, self.a["_NET_WM_NAME"]).or_else(|| self.text(w, AtomEnum::WM_NAME.into())).unwrap_or_else(|| class.clone());
                let icon = match self.icons.get(&w) {
                    Some(i) => i.clone(),
                    None => {
                        let i = icon_from_netwm(&self.prop32(w, self.a["_NET_WM_ICON"], 1 << 20));
                        self.icons.insert(w, i.clone());
                        i
                    }
                };
                let d = self.prop32(w, self.a["_NET_WM_DESKTOP"], 1).first().copied().unwrap_or(0);
                let r = self.cadre(w).unwrap_or(Rect { x: 0, y: 0, w: 0, h: 0 });
                out.push(ExtWin { id: w, title, class, active: w == active, hidden: state.contains(&self.a["_NET_WM_STATE_HIDDEN"]), icon,
                    desk: if d == u32::MAX { -1 } else { d as i64 },
                    max: state.contains(&self.a["_NET_WM_STATE_MAXIMIZED_VERT"]) && state.contains(&self.a["_NET_WM_STATE_MAXIMIZED_HORZ"]),
                    full: state.contains(&self.a["_NET_WM_STATE_FULLSCREEN"]),
                    x: r.x, y: r.y, w: r.w, h: r.h, label });
            }
            self.icons.retain(|k, _| ids.contains(k));
            out
        }
        /// Fenêtres vues en ce moment, hors bureau de Lumen et fonds d'écran : elles percent Lumen OS quand il passe devant.
        fn visibles(&self) -> Vec<(u32, Rect)> {
            let cur = self.bureau();
            self.ids().into_iter().filter(|&w| {
                if self.est_a_nous(w) && !self.role(w).is_some_and(|r| r.starts_with("web")) { return false; }
                if self.prop32(w, self.a["_NET_WM_STATE"], 64).contains(&self.a["_NET_WM_STATE_HIDDEN"]) { return false; }
                let d = self.prop32(w, self.a["_NET_WM_DESKTOP"], 1).first().copied().unwrap_or(0);
                d == u32::MAX || d as i64 == cur
            }).filter_map(|w| self.cadre(w).map(|r| (w, r))).collect()
        }
        fn send(&self, w: Window, kind: &str, data: [u32; 5]) -> Result<(), String> {
            let ev = ClientMessageEvent::new(32, w, self.a[kind], data);
            self.c.send_event(false, self.root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, ev).map_err(|e| e.to_string())?;
            self.c.flush().map_err(|e| e.to_string())
        }
        /// Ajoute (true) ou retire un état de la fenêtre.
        fn etat(&self, w: Window, on: bool, a: &str, b: &str) -> Result<(), String> {
            self.send(w, "_NET_WM_STATE", [on as u32, self.a[a], if b.is_empty() { 0 } else { self.a[b] }, 2, 0])
        }
        fn placer(&self, w: Window, r: Rect) -> Result<(), String> {
            self.etat(w, false, "_NET_WM_STATE_MAXIMIZED_VERT", "_NET_WM_STATE_MAXIMIZED_HORZ")?;
            let d = demande(r, self.bords(w, "_NET_FRAME_EXTENTS"), self.bords(w, "_GTK_FRAME_EXTENTS"));
            // Gravité « nord-ouest » (1) : x et y sont ceux du cadre ; les quatre valeurs sont données ; source 2 : barre des tâches.
            self.send(w, "_NET_MOVERESIZE_WINDOW", [1 | 0xf << 8 | 2 << 12, d.x as u32, d.y as u32, d.w as u32, d.h as u32])
        }
        /// Écrans allumés, le principal d'abord.
        fn ecrans(&self) -> Vec<Rect> {
            let v = self.c.randr_get_monitors(self.root, true).ok().and_then(|r| r.reply().ok()).map(|r| r.monitors).unwrap_or_default();
            let mut l: Vec<(bool, Rect)> = v.iter().map(|m| (m.primary, Rect { x: m.x as i32, y: m.y as i32, w: m.width as i32, h: m.height as i32 })).collect();
            l.sort_by_key(|(p, r)| (!*p, r.x, r.y));
            if l.is_empty() { let s = &self.c.setup().roots[0]; l.push((true, Rect { x: 0, y: 0, w: s.width_in_pixels as i32, h: s.height_in_pixels as i32 })); }
            l.into_iter().map(|(_, r)| r).collect()
        }
        fn forme(&self, w: Window, v: Option<&[Rect]>) {
            let _ = match v {
                None => self.c.shape_mask(shape::SO::SET, shape::SK::BOUNDING, w, 0, 0, x11rb::NONE),
                Some(v) => {
                    let l: Vec<Rectangle> = v.iter().map(|r| Rectangle { x: r.x as i16, y: r.y as i16, width: r.w.max(0) as u16, height: r.h.max(0) as u16 }).collect();
                    self.c.shape_rectangles(shape::SO::SET, shape::SK::BOUNDING, ClipOrdering::UNSORTED, w, 0, 0, &l)
                }
            };
            let _ = self.c.flush();
        }
    }

    fn with<T>(f: impl FnOnce(&mut X) -> T) -> Option<T> {
        let mut g = conn().lock().ok()?;
        if g.is_none() { *g = open(); }
        let r = g.as_mut().map(f);
        // Connexion perdue (serveur X redémarré) : on la rouvrira au prochain appel.
        if g.as_ref().is_some_and(|x| x.c.flush().is_err()) { *g = None; }
        r
    }
    fn sans_x<T>() -> Result<T, String> { Err("affichage X11 indisponible".into()) }

    /// Fenêtres des autres applis ; avec `nous`, celles du Navigateur de Lumen aussi.
    pub fn list(nous: bool) -> Vec<ExtWin> { with(|x| x.list(nous)).unwrap_or_default() }

    /// Image de tout l'écran : largeur et hauteur (u32 petit-boutiste) puis les pixels RGBA.
    pub fn capture() -> Result<Vec<u8>, String> {
        use x11rb::protocol::xproto::ImageFormat;
        with(|x| {
            // Taille lue maintenant : celle du début de session a pu changer (écran branché, autre définition).
            let g = x.c.get_geometry(x.root).map_err(|e| e.to_string())?.reply().map_err(|e| e.to_string())?;
            let (w, h) = (g.width, g.height);
            let bpp = x.c.setup().pixmap_formats.iter().find(|f| f.depth == g.depth).map(|f| f.bits_per_pixel).unwrap_or(0);
            if bpp != 32 { return Err(format!("format d'écran non pris en charge ({bpp} bits)")); }
            let img = x.c.get_image(ImageFormat::Z_PIXMAP, x.root, 0, 0, w, h, !0).map_err(|e| e.to_string())?.reply().map_err(|e| e.to_string())?;
            Ok(super::bgrx_to_rgba(w as u32, h as u32, &img.data))
        }).unwrap_or_else(sans_x)
    }
    /// Loupe : `l` × `h` pixels autour de la souris (l'image s'arrête au bord de l'écran, sans se décaler).
    /// En-tête : largeur, hauteur, souris dans l'image (x, y), souris dans l'écran (x, y) ; puis les pixels RGBA.
    pub fn loupe(l: u16, h: u16) -> Result<Vec<u8>, String> {
        use x11rb::protocol::xproto::ImageFormat;
        with(|x| {
            let s = |e: &dyn std::fmt::Display| e.to_string();
            let g = x.c.get_geometry(x.root).map_err(|e| s(&e))?.reply().map_err(|e| s(&e))?;
            let p = x.c.query_pointer(x.root).map_err(|e| s(&e))?.reply().map_err(|e| s(&e))?;
            let (l, h) = (l.min(g.width), h.min(g.height));
            let (gx, gy) = ((p.root_x as i32 - l as i32 / 2).clamp(0, (g.width - l) as i32), (p.root_y as i32 - h as i32 / 2).clamp(0, (g.height - h) as i32));
            let img = x.c.get_image(ImageFormat::Z_PIXMAP, x.root, gx as i16, gy as i16, l, h, !0).map_err(|e| s(&e))?.reply().map_err(|e| s(&e))?;
            if img.data.len() != l as usize * h as usize * 4 { return Err("format d'écran non pris en charge".into()); }
            let rgba = super::bgrx_to_rgba(l as u32, h as u32, &img.data);
            let mut v = rgba[..8].to_vec();
            for n in [p.root_x as i32 - gx, p.root_y as i32 - gy, p.root_x as i32, p.root_y as i32] { v.extend(n.to_le_bytes()); }
            v.extend(&rgba[8..]);
            Ok(v)
        }).unwrap_or_else(sans_x)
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
            // Sa croix couperait l'écran à part, et l'appli avec : c'est à l'appli de se fermer.
            "close" if crate::protege::x::est_protegee(&x.c, id) => crate::protege::x::envoyer_fermeture(&x.c, id),
            "close" => x.send(id, "_NET_CLOSE_WINDOW", [0, 2, 0, 0, 0]),
            "maximize" => x.etat(id, true, "_NET_WM_STATE_MAXIMIZED_VERT", "_NET_WM_STATE_MAXIMIZED_HORZ"),
            "unmaximize" => x.etat(id, false, "_NET_WM_STATE_MAXIMIZED_VERT", "_NET_WM_STATE_MAXIMIZED_HORZ"),
            _ => Err("action inconnue".into()),
        }).unwrap_or_else(sans_x)
    }
    /// Amène devant la fenêtre de Lumen qui porte ce rôle ; faux si elle n'est pas encore à l'écran.
    pub fn devant(role: &str) -> bool {
        with(|x| {
            let Some(w) = x.ids().into_iter().find(|&w| x.est_a_nous(w) && x.role(w).as_deref() == Some(role)) else { return false };
            x.send(w, "_NET_ACTIVE_WINDOW", [2, 0, 0, 0, 0]).is_ok()
        }).unwrap_or(false)
    }
    pub fn placer(id: u32, r: Rect) -> Result<(), String> { with(|x| x.placer(id, r)).unwrap_or_else(sans_x) }
    /// Écran principal : pixels et millimètres.
    pub fn taille_ecran() -> Option<(u32, u32, u32, u32)> {
        with(|x| {
            let m = x.c.randr_get_monitors(x.root, true).ok()?.reply().ok()?.monitors;
            let m = m.iter().find(|m| m.primary).or(m.first())?;
            Some((m.width as u32, m.height as u32, m.width_in_millimeters, m.height_in_millimeters))
        }).flatten()
    }
    pub fn ecrans() -> Vec<Rect> { with(|x| x.ecrans()).unwrap_or_default() }

    /// Bureau affiché et nombre de bureaux.
    pub fn bureaux() -> (u32, u32) {
        with(|x| (x.bureau() as u32, x.prop32(x.root, x.a["_NET_NUMBER_OF_DESKTOPS"], 1).first().copied().unwrap_or(1))).unwrap_or((0, 1))
    }
    pub fn regler_bureaux(cur: u32, n: u32) -> Result<(), String> {
        with(|x| {
            x.send(x.root, "_NET_NUMBER_OF_DESKTOPS", [n, 0, 0, 0, 0])?;
            x.send(x.root, "_NET_CURRENT_DESKTOP", [cur, 0, 0, 0, 0])
        }).unwrap_or_else(sans_x)
    }
    pub fn changer_de_bureau(id: u32, d: u32) -> Result<(), String> { with(|x| x.send(id, "_NET_WM_DESKTOP", [d, 2, 0, 0, 0])).unwrap_or_else(sans_x) }

    // ------------------------------------------------ Lumen OS devant ou derrière les autres applis

    /// Ce que Lumen OS veut montrer par-dessus les autres applis (menu, notification, fenêtre utilisée en dernier).
    static DEVANT: Mutex<(Vec<Zone>, bool)> = Mutex::new((Vec::new(), false));

    pub fn principale() -> Option<u32> { with(|x| x.principale()).flatten() }

    /// Occupe l'écran principal sans le mode « plein écran » : Openbox met une fenêtre plein écran au-dessus de tout dès
    /// qu'elle a le clavier, et les autres applis disparaîtraient. Un pixel de plus que l'écran suffit à l'éviter.
    pub fn ajuster() {
        with(|x| {
            let (Some(w), Some(e)) = (x.principale(), x.ecrans().first().copied()) else { return };
            let vu = x.cadre(w);
            let veut = Rect { h: e.h + 1, ..e };
            if vu != Some(veut) { let _ = x.placer(w, veut); }
        });
    }

    pub fn montrer(devant: Vec<Zone>) {
        DEVANT.lock().unwrap_or_else(|e| e.into_inner()).0 = devant;
        recomposer();
    }

    /// Refait la forme de la fenêtre de Lumen OS d'après les autres fenêtres. Renvoie vrai si elle est devant.
    pub fn recomposer() -> bool {
        if crate::lock_cmd::verrouille() { return false; }
        let mut g = DEVANT.lock().unwrap_or_else(|e| e.into_inner());
        let (zones, etait) = (g.0.clone(), g.1);
        if zones.is_empty() && !etait { return false; }
        let on = with(|x| {
            let w = x.principale()?;
            let e = *x.ecrans().first()?;
            let ici = |r: &Rect| Rect { x: r.x - e.x, y: r.y - e.y, ..*r };
            let autres: Vec<(u32, Rect)> = x.visibles().iter().map(|(i, r)| (*i, ici(r))).collect();
            let forme = percer(Rect { x: 0, y: 0, w: e.w, h: e.h + 1 }, &autres, &zones);
            if let Some(f) = &forme {
                // Forme d'abord, passage devant ensuite : rien ne clignote.
                x.forme(w, Some(f));
                if !etait { let _ = x.etat(w, false, "_NET_WM_STATE_BELOW", ""); let _ = x.etat(w, true, "_NET_WM_STATE_ABOVE", ""); }
            } else if etait {
                let _ = x.etat(w, false, "_NET_WM_STATE_ABOVE", "");
                let _ = x.etat(w, true, "_NET_WM_STATE_BELOW", "");
                std::thread::sleep(std::time::Duration::from_millis(40));
                x.forme(w, None);
            }
            Some(forme.is_some())
        }).flatten().unwrap_or(false);
        g.1 = on;
        on
    }

    /// Écran verrouillé : Lumen OS entier, au-dessus de tout. Déverrouillé : de nouveau sous les autres applis.
    /// Écran verrouillé : un voile noir couvre chaque écran autre que celui de Lumen OS, par-dessus tout. Réduire les
    /// fenêtres ne suffit pas (boîtes de dialogue, menus et fenêtres sans barre des tâches resteraient lisibles).
    /// Le serveur X retire les voiles tout seul si Lumen OS s'arrête. `lumen` : un point de l'écran de Lumen OS.
    pub fn voiler(lumen: Option<(i32, i32)>) {
        use x11rb::protocol::xproto::{ConfigureWindowAux, CreateWindowAux, StackMode, WindowClass};
        with(|x| {
            let caches: Vec<Rect> = match lumen {
                Some(p) => autres_ecrans(&x.ecrans(), p),
                None => Vec::new(),
            };
            while x.voiles.len() > caches.len() { if let Some(w) = x.voiles.pop() { let _ = x.c.destroy_window(w); } }
            while x.voiles.len() < caches.len() {
                let Ok(w) = x.c.generate_id() else { return };
                let _ = x.c.create_window(0, w, x.root, 0, 0, 1, 1, 0, WindowClass::INPUT_OUTPUT, 0, &CreateWindowAux::new().override_redirect(1).background_pixel(0));
                let _ = x.c.map_window(w);
                x.voiles.push(w);
            }
            for (w, r) in x.voiles.iter().zip(&caches) {
                let _ = x.c.configure_window(*w, &ConfigureWindowAux::new().x(r.x).y(r.y).width(r.w.max(1) as u32).height(r.h.max(1) as u32).stack_mode(StackMode::ABOVE));
            }
        });
    }
    pub fn verrou(on: bool) {
        let mut g = DEVANT.lock().unwrap_or_else(|e| e.into_inner());
        with(|x| {
            let Some(w) = x.principale() else { return };
            x.forme(w, None);
            let _ = x.etat(w, on, "_NET_WM_STATE_FULLSCREEN", "");
            let _ = x.etat(w, on, "_NET_WM_STATE_ABOVE", "");
            let _ = x.etat(w, !on, "_NET_WM_STATE_BELOW", "");
        });
        *g = (Vec::new(), false);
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

/// Ce qui entoure la souris, pour la loupe (session Lumen OS).
#[tauri::command]
pub async fn loupe_image(l: u16, h: u16) -> Result<tauri::ipc::Response, String> {
    #[cfg(target_os = "linux")]
    if crate::lock_cmd::in_session() {
        let (l, h) = (l.clamp(16, 2000), h.clamp(16, 1200));
        return tauri::async_runtime::spawn_blocking(move || x::loupe(l, h)).await.map_err(|e| e.to_string())?.map(tauri::ipc::Response::new);
    }
    let _ = (l, h);
    Err("disponible dans la session Lumen OS".into())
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
pub(crate) fn ext_list() -> Vec<ExtWin> { x::list(false) }
#[cfg(target_os = "linux")]
pub(crate) fn ext_act(id: u32, action: &str) -> Result<(), String> { x::act(id, action) }

#[tauri::command]
pub async fn ext_windows() -> Vec<ExtWin> {
    #[cfg(target_os = "linux")]
    { tauri::async_runtime::spawn_blocking(|| x::list(true)).await.unwrap_or_default() }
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

/// Range une fenêtre dans un rectangle de l'écran (moitié, quart…) ; `action` agit sur elle sans la placer.
#[tauri::command]
pub async fn ext_place(id: u32, x: i32, y: i32, w: i32, h: i32) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    { tauri::async_runtime::spawn_blocking(move || x::placer(id, Rect { x, y, w, h })).await.map_err(|e| e.to_string())? }
    #[cfg(not(target_os = "linux"))]
    { let _ = (id, x, y, w, h); Err("non pris en charge sur ce système".into()) }
}

#[derive(Serialize)]
pub struct Bureaux { cur: u32, n: u32, ecrans: Vec<Rect> }

/// Bureaux virtuels d'Openbox et écrans (le principal d'abord).
#[tauri::command]
pub async fn bureaux_get() -> Bureaux {
    #[cfg(target_os = "linux")]
    { tauri::async_runtime::spawn_blocking(|| { let (cur, n) = x::bureaux(); Bureaux { cur, n, ecrans: x::ecrans() } }).await.unwrap_or(Bureaux { cur: 0, n: 1, ecrans: vec![] }) }
    #[cfg(not(target_os = "linux"))]
    { Bureaux { cur: 0, n: 1, ecrans: vec![] } }
}
#[tauri::command]
pub fn bureaux_set(cur: u32, n: u32) -> Result<(), String> {
    if n == 0 || n > 32 || cur >= n { return Err("bureau inconnu".into()); }
    #[cfg(target_os = "linux")]
    { x::regler_bureaux(cur, n) }
    #[cfg(not(target_os = "linux"))]
    { Ok(()) }
}
#[tauri::command]
pub fn ext_desk(id: u32, desk: u32) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    { x::changer_de_bureau(id, desk) }
    #[cfg(not(target_os = "linux"))]
    { let _ = (id, desk); Ok(()) }
}

/// Zone de la page à placer par rapport aux autres applis, en pixels de la page.
#[derive(serde::Deserialize)]
pub struct ZonePage { x: f64, y: f64, w: f64, h: f64, rayon: f64, sous: Vec<u32> }

/// Ce que Lumen OS montre (fenêtres, menus, notifications, barre) ; `largeur` : celle de la page.
#[tauri::command]
pub fn lumen_devant(zones: Vec<ZonePage>, largeur: f64) {
    #[cfg(target_os = "linux")]
    {
        if !std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") || largeur < 1.0 { return; }
        let Some(e) = x::ecrans().first().copied() else { return };
        let k = e.w as f64 / largeur;
        let p = |v: f64| (v * k).round() as i32;
        x::montrer(zones.into_iter().map(|z| Zone { r: Rect { x: p(z.x), y: p(z.y), w: p(z.x + z.w) - p(z.x), h: p(z.y + z.h) - p(z.y) }, rayon: p(z.rayon), sous: z.sous }).collect());
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (zones, largeur);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn aire(v: &[Rect]) -> i32 { v.iter().map(|r| r.w * r.h).sum() }

    #[cfg(target_os = "linux")]
    #[test]
    fn ecrans_a_couvrir() {
        let r = |x, w| Rect { x, y: 0, w, h: 800 };
        let deux = [r(0, 1280), r(1280, 1920)];
        assert_eq!(x::autres_ecrans(&deux, (0, 0)), vec![r(1280, 1920)]);
        assert_eq!(x::autres_ecrans(&deux, (1280, 0)), vec![r(0, 1280)]);
        // Même image sur les deux : rien à couvrir.
        assert!(x::autres_ecrans(&[r(0, 1280), r(0, 1920)], (0, 0)).is_empty());
    }

    #[test]
    fn percer_l_ecran() {
        let e = Rect { x: 0, y: 0, w: 100, h: 80 };
        let f = Rect { x: 20, y: 10, w: 30, h: 40 };
        let z = |r: Rect, sous: &[u32]| Zone { r, rayon: 0, sous: sous.to_vec() };
        // Rien de Lumen devant une autre appli : la fenêtre reste dessous.
        assert_eq!(percer(e, &[(1, f)], &[]), None);
        assert_eq!(percer(e, &[(1, f)], &[z(Rect { x: 60, y: 0, w: 10, h: 10 }, &[])]), None);
        assert_eq!(percer(e, &[(1, f)], &[z(f, &[1])]), None);
        // Un menu devant : l'écran est percé, sauf sous le menu (10 × 40 sur la fenêtre, 10 × 40 à côté).
        let menu = Rect { x: 40, y: 10, w: 20, h: 40 };
        assert_eq!(aire(&percer(e, &[(1, f)], &[z(menu, &[])]).unwrap()), 8000 - 1200 + 800);
        // Entre deux fenêtres : devant la 1, derrière la 2.
        let g = Rect { x: 40, y: 10, w: 10, h: 10 };
        let v = percer(e, &[(1, f), (2, g)], &[z(menu, &[2])]).unwrap();
        assert!(v.iter().all(|r| !r.croise(&g)) && v.iter().any(|r| r.croise(&f)));
    }

    #[test]
    fn coins_arrondis() {
        let z = Zone { r: Rect { x: 0, y: 0, w: 40, h: 40 }, rayon: 10, sous: vec![] };
        let a = aire(&z.arrondie());
        // Aire d'un carré aux coins arrondis : 1600 − (4 − π) × 100 ≈ 1514.
        assert!((1505..=1523).contains(&a), "{a}");
        assert_eq!(z.arrondie().iter().map(|r| r.y).min(), Some(0));
        assert_eq!(aire(&Zone { rayon: 0, ..z }.arrondie()), 1600);
    }

    #[test]
    fn place_une_fenetre_avec_ses_bords() {
        let r = Rect { x: 640, y: 0, w: 640, h: 752 };
        // Cadre d'Openbox : la taille demandée est celle du contenu.
        assert_eq!(demande(r, [1, 1, 32, 1], [0; 4]), Rect { x: 640, y: 0, w: 638, h: 719 });
        // Appli qui dessine sa propre ombre : la partie visible tombe juste.
        assert_eq!(demande(r, [0; 4], [26, 26, 23, 29]), Rect { x: 614, y: -23, w: 692, h: 804 });
    }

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
    let v = x::list(true);
    for w in &v { println!("{} {:?} {:?} actif={} réduit={} icône={}", w.id, w.title, w.class, w.active, w.hidden, w.icon.as_ref().map_or(0, |i| i.len())); }
    let shot = x::capture().unwrap();
    assert_eq!(shot.len(), 8 + 1280 * 800 * 4);
    if let Some(w) = v.first() {
        x::act(w.id, "minimize").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(x::list(true).iter().find(|x| x.id == w.id).unwrap().hidden);
        x::act(w.id, "activate").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let after = x::list(true);
        let again = after.iter().find(|x| x.id == w.id).unwrap();
        assert!(!again.hidden && again.active);
        if let Some(i) = &again.icon { std::fs::write("/tmp/icone-fenetre.txt", i).unwrap(); }
    }
}
