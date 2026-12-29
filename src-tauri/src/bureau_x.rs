//! Session Lumen OS (Linux, X11) : ce qui fait vivre ensemble le bureau de Lumen et les fenêtres des autres applis.
//!
//! Un fil écoute le serveur X, sans jamais capturer les clics (une capture bloquait la vue web) :
//! - un clic dans une fenêtre lui donne le clavier et l'amène devant (événements « bruts » de la souris) ;
//! - une fenêtre glissée est suivie, pour l'ancrer aux bords comme celles de Lumen ;
//! - la fenêtre de Lumen OS suit la taille de l'écran, et sa forme suit les autres fenêtres quand elle passe devant ;
//! - les raccourcis de Lumen marchent dans toutes les applis, ainsi que la touche Super, Impr. écran, Alt + Tab
//!   et les touches de lecture du clavier. L'interface reçoit « lumen:touche » et décide.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Jusqu'à quand les changements de fenêtre active ne viennent pas de la personne (fin du verrouillage).
static SILENCE: Mutex<Option<Instant>> = Mutex::new(None);
pub fn silence(d: Duration) { *SILENCE.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now() + d); }

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Touche { /** « ctrl+alt+arrowleft », « super », « super+e », « printscreen », « alt+tab »… */ pub touche: String, /** Fenêtre d'une autre appli qui a le clavier (0 : Lumen). */ pub ext: u32 }

/// Noms des touches comme les donne une page web (KeyboardEvent.key, en minuscules), d'après leur symbole X.
pub fn nom_touche(sym: u32) -> Option<String> {
    Some(match sym {
        0x20 => "space".into(),
        // Lettres, chiffres et signes, accents compris (é, à, ç… sur un clavier français).
        0x21..=0x7e | 0xa1..=0xff => char::from_u32(sym)?.to_lowercase().to_string(),
        0xff51 => "arrowleft".into(), 0xff52 => "arrowup".into(), 0xff53 => "arrowright".into(), 0xff54 => "arrowdown".into(),
        0xff55 => "pageup".into(), 0xff56 => "pagedown".into(), 0xff09 | 0xfe20 => "tab".into(), 0xff1b => "escape".into(), 0xff0d => "enter".into(),
        0xff50 => "home".into(), 0xff57 => "end".into(), 0xff63 => "insert".into(),
        0xff61 => "printscreen".into(), 0xffeb | 0xffec => "super".into(), 0xffe9 | 0xffea => "alt".into(), 0xffc1 => "f4".into(),
        0x1008ff14 => "mediaplay".into(), 0x1008ff31 => "mediapause".into(), 0x1008ff15 => "mediastop".into(),
        0x1008ff16 => "mediaprev".into(), 0x1008ff17 => "medianext".into(),
        _ => return None,
    })
}

/// Touches d'origine des raccourcis Ctrl + Alt et Super (voir src/shell/raccourcis.ts), avant que l'interface donne celles de la personne.
const ORIGINE: [&str; 23] = ["space", "a", "t", "e", "m", "d", "w", "z", "g", "v", "l", "r", "s", "j", "k", "u", "arrowleft", "arrowright", "arrowup", "arrowdown", "pageup", "pagedown", "tab"];
/// Touches choisies dans Paramètres ; None : celles d'origine.
static CHOISIES: Mutex<Option<Vec<String>>> = Mutex::new(None);
/// Les touches ont changé : le fil doit les réserver de nouveau.
static A_RESERVER: AtomicBool = AtomicBool::new(false);
/// Vrai si Ctrl + Alt + cette touche est un raccourci de Lumen.
fn raccourci(nom: &str) -> bool {
    match &*CHOISIES.lock().unwrap_or_else(|e| e.into_inner()) { Some(l) => l.iter().any(|t| t == nom), None => ORIGINE.contains(&nom) }
}
/// Touches des raccourcis Ctrl + Alt, choisies par la personne. Celles qui ne servent plus retournent aux autres applis.
#[tauri::command]
pub fn raccourcis_set(touches: Vec<String>) -> Result<(), String> {
    if touches.len() > 64 || touches.iter().any(|t| t.is_empty() || t.len() > 12) { return Err("raccourcis inconnus".into()); }
    *CHOISIES.lock().unwrap_or_else(|e| e.into_inner()) = Some(touches);
    A_RESERVER.store(true, Ordering::Relaxed);
    Ok(())
}
const MULTIMEDIA: [u32; 5] = [0x1008ff14, 0x1008ff31, 0x1008ff15, 0x1008ff16, 0x1008ff17];

#[cfg(target_os = "linux")]
mod fil {
    use super::*;
    use crate::xwin_cmd::x as xw;
    use std::collections::HashMap;
    use std::os::fd::AsRawFd;
    use tauri::{AppHandle, Emitter};
    use x11rb::connection::Connection;
    use x11rb::protocol::randr::{self, ConnectionExt as _};
    use x11rb::protocol::xinput::{self, ConnectionExt as _, XIEventMask};
    use x11rb::protocol::xproto::{AtomEnum, ChangeWindowAttributesAux, ConnectionExt, EventMask, GrabMode, KeyButMask, ModMask, Window};
    use x11rb::protocol::Event;
    use x11rb::rust_connection::RustConnection;

    type R<T> = Result<T, Box<dyn std::error::Error>>;

    #[derive(Serialize, Clone)]
    struct Glisse { id: u32, x: i32, y: i32, ecran: crate::xwin_cmd::Rect, fin: bool }

    struct Fil {
        c: RustConnection, root: Window, app: AppHandle,
        actif: u32, liste: u32,
        /// Cadre (enfant de la racine) → fenêtre de l'appli.
        cadres: HashMap<Window, Window>, moi: u32,
        geo: HashMap<Window, (i16, i16, u16, u16)>,
        codes: HashMap<u8, u32>,
        bouton: bool, glisse: Option<(Window, Instant)>,
        dernier_clic: Instant,
        /// Touche Super enfoncée : une autre touche a servi entre-temps. Alt + Tab en cours.
        super_seule: bool, alt_tab: bool,
    }

    /// Fenêtres dont la liste a changé, forme à refaire, écrans à relire.
    #[derive(Default)]
    struct AFaire { liste: bool, geo: bool, ecran: bool, sans_actif: Option<Instant>, appareils: Option<Instant> }

    impl Fil {
        fn prop(&self, w: Window, p: u32) -> Vec<u32> {
            self.c.get_property(false, w, p, AtomEnum::ANY, 0, 4096).ok().and_then(|r| r.reply().ok()).and_then(|r| r.value32().map(|v| v.collect())).unwrap_or_default()
        }
        fn relire(&mut self) {
            self.cadres.clear();
            self.moi = xw::principale().unwrap_or(0);
            for w in self.prop(self.root, self.liste) {
                let mut f = w;
                while let Some(t) = self.c.query_tree(f).ok().and_then(|r| r.reply().ok()) { if t.parent == self.root || t.parent == 0 { break; } f = t.parent; }
                self.cadres.insert(f, w);
            }
            let c = &self.cadres;
            self.geo.retain(|k, _| c.contains_key(k));
        }
        fn active(&self) -> u32 { self.prop(self.root, self.actif).first().copied().unwrap_or(0) }
        fn ext_active(&self) -> u32 { let a = self.active(); if a == self.moi { 0 } else { a } }

        /// Réserve les touches. Une touche déjà prise par une autre appli est laissée de côté.
        fn touches(&mut self) -> R<()> {
            let s = self.c.setup();
            let (min, max) = (s.min_keycode, s.max_keycode);
            let m = self.c.get_keyboard_mapping(min, max - min + 1)?.reply()?;
            let n = m.keysyms_per_keycode as usize;
            self.codes.clear();
            self.c.ungrab_key(0, self.root, ModMask::ANY)?;
            let ca = u16::from(ModMask::CONTROL | ModMask::M1);
            let (alt, maj) = (u16::from(ModMask::M1), u16::from(ModMask::SHIFT));
            for (i, l) in m.keysyms.chunks(n).enumerate() {
                let code = min + i as u8;
                let sym = l.first().copied().unwrap_or(0);
                if sym == 0 { continue; }
                self.codes.insert(code, sym);
                let lumen = nom_touche(sym).is_some_and(|n| raccourci(&n));
                let mods: Vec<u16> = match sym {
                    // Super : quel que soit l'état des autres touches (Verr. num., Verr. maj.).
                    0xffeb | 0xffec => { self.reserver(code, u16::from(ModMask::ANY)); continue; }
                    0xff61 => vec![0, maj, alt],
                    s if crate::niveaux::nom(s).is_some() => vec![0],
                    s if MULTIMEDIA.contains(&s) => vec![0],
                    0xff09 => if lumen { vec![ca, alt, alt | maj] } else { vec![alt, alt | maj] },
                    0xffc1 => vec![alt],
                    _ if lumen => vec![ca],
                    _ => continue,
                };
                for m in mods { for v in [0, u16::from(ModMask::LOCK), u16::from(ModMask::M2), u16::from(ModMask::LOCK | ModMask::M2)] { self.reserver(code, m | v); } }
            }
            self.c.flush()?;
            Ok(())
        }
        fn reserver(&self, code: u8, m: u16) {
            if let Ok(c) = self.c.grab_key(true, self.root, ModMask::from(m), code, GrabMode::ASYNC, GrabMode::ASYNC) { let _ = c.check(); }
        }
        fn dire(&self, t: &str) {
            if crate::lock_cmd::verrouille() { return; }
            let _ = self.app.emit_to("main", "lumen:touche", Touche { touche: t.into(), ext: self.ext_active() });
        }
        fn enfoncee(&mut self, code: u8, etat: KeyButMask) {
            if let Some(n) = self.codes.get(&code).and_then(|s| crate::niveaux::nom(*s)) { crate::niveaux::touche(&self.app, n); return; }
            let Some(nom) = self.codes.get(&code).and_then(|s| nom_touche(*s)) else { return };
            let (ctrl, alt, maj, sup) = (etat.contains(KeyButMask::CONTROL), etat.contains(KeyButMask::MOD1), etat.contains(KeyButMask::SHIFT), etat.contains(KeyButMask::MOD4));
            if nom == "printscreen" && (maj || alt) { self.dire(if maj { "maj+printscreen" } else { "alt+printscreen" }); return; }
            if nom == "super" { self.super_seule = !ctrl && !alt; return; }
            if self.alt_tab {
                match nom.as_str() { "tab" => self.dire(if maj { "alt+maj+tab" } else { "alt+tab" }), "escape" | "arrowleft" | "arrowright" | "enter" => self.dire(&format!("alt+{nom}")), _ => {} }
                return;
            }
            if sup { self.super_seule = false; self.dire(&format!("super+{nom}")); return; }
            if ctrl && alt { self.dire(&format!("ctrl+alt+{nom}")); return; }
            if alt && nom == "tab" {
                // Garde le clavier jusqu'à ce que Alt soit relâchée : c'est elle qui valide le choix.
                let ok = self.c.grab_keyboard(true, self.root, x11rb::CURRENT_TIME, GrabMode::ASYNC, GrabMode::ASYNC).ok().and_then(|r| r.reply().ok()).is_some();
                self.alt_tab = ok;
                self.dire(if maj { "alt+maj+tab" } else { "alt+tab" });
                if !ok { self.dire("alt+fin"); }
                return;
            }
            if alt { self.dire(&format!("alt+{nom}")); return; }
            self.dire(&nom);
        }
        fn relachee(&mut self, code: u8) {
            let nom = self.codes.get(&code).and_then(|s| nom_touche(*s));
            match nom.as_deref() {
                Some("super") => { if std::mem::take(&mut self.super_seule) { self.dire("super"); } }
                Some("alt") if self.alt_tab => self.fin_alt_tab(),
                _ => {}
            }
        }
        fn fin_alt_tab(&mut self) {
            self.alt_tab = false;
            let _ = self.c.ungrab_keyboard(x11rb::CURRENT_TIME);
            let _ = self.c.flush();
            self.dire("alt+fin");
        }

        fn pointeur(&self) -> Option<(Window, i32, i32, bool)> {
            let p = self.c.query_pointer(self.root).ok()?.reply().ok()?;
            Some((p.child, p.root_x as i32, p.root_y as i32, p.mask.contains(KeyButMask::BUTTON1)))
        }
        /// Clic : la fenêtre visée prend le clavier et passe devant.
        fn clic(&mut self) {
            if crate::lock_cmd::verrouille() { return; }
            self.dernier_clic = Instant::now();
            let Some((cadre, px, py, _)) = self.pointeur() else { return };
            // Clavier à l'écran : l'appli où l'on écrit garde le clavier.
            if crate::frappe::dans_zone(px, py) { return; }
            // Rien pour les menus et infobulles des applis : ce ne sont pas des fenêtres gérées.
            let Some(&w) = self.cadres.get(&cadre) else { return };
            if w == self.moi { if self.active() != w { let _ = xw::act(w, "activate"); } return; }
            if self.active() != w { let _ = xw::act(w, "activate"); }
            else { let _ = self.app.emit_to("main", "lumen:actif", w); }
        }
        fn dire_glisse(&self, id: Window, fin: bool) {
            let Some((_, x, y, _)) = self.pointeur() else { return };
            let e = xw::ecrans();
            let Some(ecran) = e.iter().find(|r| x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h).or(e.first()).copied() else { return };
            let _ = self.app.emit_to("main", "lumen:glisse", Glisse { id, x, y, ecran, fin });
        }

        fn evenement(&mut self, e: Event, f: &mut AFaire) {
            match e {
                Event::PropertyNotify(p) if p.window == self.root => {
                    if p.atom == self.liste { self.relire(); f.liste = true; f.geo = true; }
                    else if p.atom == self.actif {
                        f.liste = true;
                        let a = self.active();
                        f.sans_actif = (a == 0).then(Instant::now);
                        let muet = SILENCE.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|t| Instant::now() < t);
                        // Bureau actif sans clic (fenêtre fermée ou réduite) : 0, l'interface choisit la suivante.
                        let suite = a == self.moi && self.dernier_clic.elapsed() > Duration::from_millis(400);
                        if a != 0 && (a != self.moi || suite) && !muet && !crate::lock_cmd::verrouille() { let _ = self.app.emit_to("main", "lumen:actif", if suite { 0 } else { a }); }
                    }
                }
                Event::ConfigureNotify(g) => {
                    let Some(&id) = self.cadres.get(&g.window) else { return };
                    let neuf = (g.x, g.y, g.width, g.height);
                    let vieux = self.geo.insert(g.window, neuf);
                    if id == self.moi { return; }
                    f.geo = true;
                    if !self.bouton { f.liste = true; return; }
                    let Some(v) = vieux else { return };
                    if (v.0, v.1) != (neuf.0, neuf.1) && (v.2, v.3) == (neuf.2, neuf.3) && self.glisse.is_none() { self.glisse = Some((id, Instant::now())); }
                }
                Event::MapNotify(_) | Event::UnmapNotify(_) => { f.geo = true; f.liste = true; }
                Event::XinputRawButtonPress(b) if (1..=3).contains(&b.detail) => { if b.detail == 1 { self.bouton = true; self.glisse = None; } self.clic(); }
                Event::XinputRawButtonRelease(b) if b.detail == 1 => {
                    self.bouton = false; f.liste = true;
                    if let Some((id, _)) = self.glisse.take() { self.dire_glisse(id, true); }
                }
                Event::XinputHierarchy(_) => f.appareils = Some(Instant::now()),
                Event::KeyPress(k) => self.enfoncee(k.detail, k.state),
                Event::KeyRelease(k) => self.relachee(k.detail),
                Event::MappingNotify(_) => { let _ = self.touches(); }
                Event::RandrScreenChangeNotify(_) | Event::RandrNotify(_) => f.ecran = true,
                _ => {}
            }
        }
    }

    fn attendre(c: &RustConnection, ms: i32) {
        let mut p = libc::pollfd { fd: c.stream().as_raw_fd(), events: libc::POLLIN, revents: 0 };
        unsafe { libc::poll(&mut p, 1, ms); }
    }

    pub fn tourner(app: AppHandle) -> R<()> {
        let (c, n) = x11rb::connect(None)?;
        let root = c.setup().roots[n].root;
        let atome = |n: &str| -> R<u32> { Ok(c.intern_atom(false, n.as_bytes())?.reply()?.atom) };
        let (actif, liste) = (atome("_NET_ACTIVE_WINDOW")?, atome("_NET_CLIENT_LIST")?);
        c.change_window_attributes(root, &ChangeWindowAttributesAux::new().event_mask(EventMask::PROPERTY_CHANGE | EventMask::SUBSTRUCTURE_NOTIFY))?.check()?;
        // Version 2.2 : les clics bruts arrivent aussi pendant qu'une appli ou Openbox tient la souris.
        c.xinput_xi_query_version(2, 2)?.reply()?;
        c.xinput_xi_select_events(root, &[xinput::EventMask { deviceid: xinput::Device::ALL_MASTER.into(), mask: vec![XIEventMask::RAW_BUTTON_PRESS | XIEventMask::RAW_BUTTON_RELEASE] },
            // Souris ou pavé branché : ses réglages lui sont posés.
            xinput::EventMask { deviceid: xinput::Device::ALL.into(), mask: vec![XIEventMask::HIERARCHY] }])?.check()?;
        let _ = c.randr_select_input(root, randr::NotifyMask::SCREEN_CHANGE | randr::NotifyMask::CRTC_CHANGE | randr::NotifyMask::OUTPUT_CHANGE)?.check();
        let mut s = Fil { c, root, app, actif, liste, cadres: HashMap::new(), moi: 0, geo: HashMap::new(), codes: HashMap::new(), bouton: false, glisse: None, dernier_clic: Instant::now(), super_seule: false, alt_tab: false };
        s.relire();
        s.touches()?;
        xw::ajuster();
        let vm = crate::ctl_cmd::run_for("systemd-detect-virt", &["--vm", "--quiet"], 3).is_ok_and(|o| o.status.success());
        let (mut f, mut dit, mut forme, mut veille) = (AFaire { liste: true, ..AFaire::default() }, Instant::now(), Instant::now(), Instant::now());
        loop {
            if A_RESERVER.swap(false, Ordering::Relaxed) { s.touches()?; }
            while let Some(e) = s.c.poll_for_event()? { s.evenement(e, &mut f); }
            // Fenêtre déplacée ou fermée sous Lumen passé devant : la forme suit tout de suite.
            if f.geo && forme.elapsed() > Duration::from_millis(25) { f.geo = false; forme = Instant::now(); xw::recomposer(); }
            if f.liste && !s.bouton && dit.elapsed() > Duration::from_millis(60) { f.liste = false; dit = Instant::now(); let _ = s.app.emit_to("main", "lumen:fenetres", ()); }
            if let Some((id, t)) = s.glisse {
                if t.elapsed() > Duration::from_millis(40) {
                    // Le relâchement n'a pas été vu (écran changé, machine virtuelle) : on s'en remet à l'état du bouton.
                    if s.pointeur().is_some_and(|p| !p.3) { s.bouton = false; s.glisse = None; s.dire_glisse(id, true); f.liste = true; }
                    else { s.glisse = Some((id, Instant::now())); s.dire_glisse(id, false); }
                }
            }
            // Plus aucune fenêtre n'a le clavier (la dernière vient de se fermer) : il revient au bureau.
            if f.sans_actif.is_some_and(|t| t.elapsed() > Duration::from_millis(250)) { f.sans_actif = None; if s.active() == 0 && s.moi != 0 && !crate::lock_cmd::verrouille() { let _ = xw::act(s.moi, "activate"); } }
            if f.appareils.is_some_and(|t| t.elapsed() > Duration::from_millis(400)) { f.appareils = None; crate::pointeur::reposer(); }
            if s.alt_tab && s.c.query_pointer(s.root)?.reply().is_ok_and(|p| !p.mask.contains(KeyButMask::MOD1)) { s.fin_alt_tab(); }
            if f.ecran { f.ecran = false; std::thread::sleep(Duration::from_millis(150)); xw::ajuster(); f.geo = true; let _ = s.app.emit_to("main", "lumen:ecrans", ()); }
            // Toutes les 3 s : la fenêtre de Lumen est là et à la bonne taille.
            if veille.elapsed() > Duration::from_secs(3) { veille = Instant::now(); if s.moi == 0 { s.relire(); } if !crate::lock_cmd::verrouille() { xw::ajuster(); }
                // Machine virtuelle : le serveur X relit la taille de la fenêtre, et prévient si elle a changé.
                if vm { let _ = s.c.randr_get_screen_resources(s.root)?.reply(); } }
            let presse = s.glisse.is_some() || f.geo || f.liste || s.alt_tab;
            attendre(&s.c, if presse { 25 } else if f.sans_actif.is_some() || f.appareils.is_some() { 120 } else { 1000 });
        }
    }
}

/// Démarre le fil dans la session Lumen OS ; relancé si le serveur X a coupé la connexion.
pub fn start(app: &tauri::AppHandle) {
    #[cfg(target_os = "linux")]
    if std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") {
        let a = app.clone();
        std::thread::spawn(move || loop {
            if let Err(e) = fil::tourner(a.clone()) { eprintln!("lumen-os : fenêtres : {e}"); }
            std::thread::sleep(Duration::from_secs(1));
        });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noms_des_touches() {
        assert_eq!(nom_touche(0x54).as_deref(), Some("t"));
        assert_eq!(nom_touche(0xff51).as_deref(), Some("arrowleft"));
        assert_eq!(nom_touche(0xffeb).as_deref(), Some("super"));
        assert_eq!(nom_touche(0x1008ff14).as_deref(), Some("mediaplay"));
        assert_eq!(nom_touche(0xe9).as_deref(), Some("é"));
        assert_eq!(nom_touche(0xff50).as_deref(), Some("home"));
        assert_eq!(nom_touche(0xffe1), None);
    }

    /// Toute touche d'origine de l'interface doit être réservée, sinon l'appli active l'avale.
    #[test]
    fn touches_d_origine() {
        let ts = include_str!("../../src/shell/raccourcis.ts");
        let l: Vec<&str> = ts.lines().filter(|l| l.starts_with("  ['")).filter_map(|l| l.split('\'').nth(3)).map(|k| if k == " " { "space" } else { k }).collect();
        assert_eq!(l.len(), ORIGINE.len(), "{l:?}");
        for k in l { assert!(ORIGINE.contains(&k), "Ctrl + Alt + {k} non réservé"); }
    }

    #[test]
    fn touches_choisies() {
        assert!(raccourci("t") && raccourci("space") && !raccourci("é"));
        raccourcis_set(vec!["é".into(), "arrowup".into()]).unwrap();
        assert!(raccourci("é") && raccourci("arrowup") && !raccourci("t"));
        assert!(raccourcis_set(vec![String::new()]).is_err());
        *CHOISIES.lock().unwrap() = None;
    }
}
