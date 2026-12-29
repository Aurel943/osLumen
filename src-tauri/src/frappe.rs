//! Écrire à la place du clavier dans la session Lumen OS (X11, extension XTEST) : clavier à l'écran, et collage d'un
//! émoji dans une autre appli. Les touches vont à la fenêtre qui a le clavier, quelle que soit l'appli.

use std::sync::Mutex;

/// Partie de l'écran occupée par le clavier à l'écran (x, y, largeur, hauteur) : un clic dedans ne doit pas donner le
/// clavier à Lumen, sinon les lettres n'iraient plus à l'appli où l'on écrit.
static ZONE: Mutex<Option<(i32, i32, i32, i32)>> = Mutex::new(None);
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn dans_zone(x: i32, y: i32) -> bool {
    ZONE.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|(a, b, l, h)| x >= a && x < a + l && y >= b && y < b + h)
}
#[tauri::command]
pub fn clavier_zone(zone: Option<(i32, i32, i32, i32)>) { *ZONE.lock().unwrap_or_else(|e| e.into_inner()) = zone; }

/// Symboles X possibles d'un caractère, le plus courant d'abord.
pub fn symboles(c: char) -> Vec<u32> {
    let n = c as u32;
    let ancien = match c { '€' => Some(0x20ac), 'œ' => Some(0x13bd), 'Œ' => Some(0x13bc), 'Ÿ' => Some(0x13be), '\n' => Some(0xff0d), '\t' => Some(0xff09), _ => None };
    let mut v: Vec<u32> = ancien.into_iter().collect();
    if matches!(n, 0x20..=0x7e | 0xa0..=0xff) { v.push(n); } else if n > 0xff { v.push(0x0100_0000 + n); }
    v
}
/// Touches spéciales du clavier à l'écran.
pub fn speciale(t: &str) -> Option<u32> {
    Some(match t {
        "Backspace" => 0xff08, "Enter" => 0xff0d, "Tab" => 0xff09, "Escape" => 0xff1b, "Delete" => 0xffff, "Home" => 0xff50, "End" => 0xff57,
        "ArrowLeft" => 0xff51, "ArrowUp" => 0xff52, "ArrowRight" => 0xff53, "ArrowDown" => 0xff54, _ => return None,
    })
}
/// Où est le symbole dans la carte du clavier : (rang de la touche, colonne). Colonnes : simple, Maj, AltGr, AltGr + Maj.
pub fn chercher(carte: &[u32], par: usize, syms: &[u32]) -> Option<(usize, usize)> {
    [0usize, 1, 4, 5].into_iter().filter(|c| *c < par)
        .find_map(|c| carte.chunks(par).position(|l| syms.contains(&l[c])).map(|i| (i, c)))
}

#[cfg(target_os = "linux")]
mod x {
    use super::*;
    use std::time::Duration;
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{ConnectionExt as _, KeyButMask};
    use x11rb::protocol::xtest::ConnectionExt as _;
    use x11rb::rust_connection::RustConnection;

    type R<T> = Result<T, String>;
    const MAJ: u32 = 0xffe1;
    const ALTGR: u32 = 0xfe03;

    struct Clavier { c: RustConnection, root: u32, min: u8, par: usize, carte: Vec<u32> }
    impl Clavier {
        fn ouvrir() -> R<Self> {
            let (c, n) = x11rb::connect(None).map_err(|e| e.to_string())?;
            let (min, max, root) = { let s = c.setup(); (s.min_keycode, s.max_keycode, s.roots[n].root) };
            let m = c.get_keyboard_mapping(min, max - min + 1).map_err(|e| e.to_string())?.reply().map_err(|e| e.to_string())?;
            Ok(Clavier { c, root, min, par: m.keysyms_per_keycode as usize, carte: m.keysyms })
        }
        fn code(&self, sym: u32) -> Option<u8> { self.carte.chunks(self.par).position(|l| l.contains(&sym)).map(|i| self.min + i as u8) }
        fn poser(&self, code: u8, bas: bool) -> R<()> { self.c.xtest_fake_input(if bas { 2 } else { 3 }, code, x11rb::CURRENT_TIME, x11rb::NONE, 0, 0, 0).map(|_| ()).map_err(|e| e.to_string()) }
        /// Touche tapée avec d'autres tenues (Maj, Ctrl…).
        fn taper(&self, code: u8, tenues: &[u8]) -> R<()> {
            for t in tenues { self.poser(*t, true)?; }
            self.poser(code, true)?; self.poser(code, false)?;
            for t in tenues.iter().rev() { self.poser(*t, false)?; }
            // Aller-retour : tout est traité avant la suite.
            self.c.get_input_focus().map_err(|e| e.to_string())?.reply().map(|_| ()).map_err(|e| e.to_string())
        }
        fn caractere(&self, ch: char, plus: &[u8]) -> R<()> {
            let syms = symboles(ch);
            let Some(&premier) = syms.first() else { return Ok(()) };
            let Some((i, col)) = chercher(&self.carte, self.par, &syms) else { return self.ailleurs(premier) };
            let verr = ch.is_alphabetic() && self.c.query_pointer(self.root).ok().and_then(|r| r.reply().ok()).is_some_and(|p| p.mask.contains(KeyButMask::LOCK));
            let mut t = plus.to_vec();
            if (col % 2 == 1) != verr { t.extend(self.code(MAJ)); }
            if col >= 4 { t.extend(self.code(ALTGR)); }
            self.taper(self.min + i as u8, &t)
        }
        /// Caractère absent du clavier : il est posé un instant sur une touche libre.
        fn ailleurs(&self, sym: u32) -> R<()> {
            let i = self.carte.chunks(self.par).rposition(|l| l.iter().all(|s| *s == 0)).ok_or("aucune touche libre pour ce caractère")?;
            let code = self.min + i as u8;
            let carte = |v: [u32; 2]| self.c.change_keyboard_mapping(1, code, 2, &v).map_err(|e| e.to_string())?.check().map_err(|e| e.to_string());
            carte([sym, sym])?;
            std::thread::sleep(Duration::from_millis(40));
            let r = self.taper(code, &[]);
            std::thread::sleep(Duration::from_millis(60));
            carte([0, 0])?;
            r
        }
    }
    fn mods(k: &Clavier, m: &[String]) -> Vec<u8> {
        m.iter().filter_map(|m| k.code(match m.as_str() { "ctrl" => 0xffe3, "alt" => 0xffe9, "maj" => MAJ, _ => return None })).collect()
    }
    pub fn texte(t: &str, m: &[String]) -> R<()> { let k = Clavier::ouvrir()?; let m = mods(&k, m); t.chars().take(200).try_for_each(|c| k.caractere(c, &m)) }
    pub fn touche(t: &str, m: &[String]) -> R<()> {
        let k = Clavier::ouvrir()?;
        let c = speciale(t).and_then(|s| k.code(s)).ok_or("touche inconnue")?;
        k.taper(c, &mods(&k, m))
    }
}

/// Écrit des caractères dans la fenêtre qui a le clavier.
#[tauri::command]
pub async fn clavier_texte(texte: String, mods: Vec<String>) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if crate::lock_cmd::in_session() { return tauri::async_runtime::spawn_blocking(move || x::texte(&texte, &mods)).await.map_err(|e| e.to_string())?; }
    let _ = (texte, mods);
    Err("disponible dans la session Lumen OS".into())
}
/// Appuie sur une touche spéciale (« Enter », « Backspace », flèches…).
#[tauri::command]
pub async fn clavier_touche(touche: String, mods: Vec<String>) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if crate::lock_cmd::in_session() { return tauri::async_runtime::spawn_blocking(move || x::touche(&touche, &mods)).await.map_err(|e| e.to_string())?; }
    let _ = (touche, mods);
    Err("disponible dans la session Lumen OS".into())
}

/// Colle un texte dans la fenêtre `id` d'une autre appli : presse-papiers, clavier rendu à l'appli, puis Ctrl + V.
#[tauri::command]
pub async fn coller_dans(app: tauri::AppHandle, texte: String, id: u32) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if crate::lock_cmd::in_session() && !crate::lock_cmd::verrouille() {
        if texte.len() > 100_000 { return Err("texte trop long".into()); }
        app.run_on_main_thread(move || gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD).set_text(&texte)).map_err(|e| e.to_string())?;
        return tauri::async_runtime::spawn_blocking(move || {
            crate::xwin_cmd::ext_act(id, "activate")?;
            std::thread::sleep(std::time::Duration::from_millis(180));
            x::texte("v", &["ctrl".to_string()])
        }).await.map_err(|e| e.to_string())?;
    }
    let _ = (app, texte, id);
    Err("disponible dans la session Lumen OS".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trouve_les_caracteres() {
        // Clavier français réduit : « a A », « é 2 ~ », « e E € ».
        let l = |a, b, c, d| vec![a, b, a, b, c, d];
        let carte = [l(0x61, 0x41, 0xe6, 0xc6), l(0xe9, 0x32, 0x7e, 0), l(0x65, 0x45, 0x20ac, 0xa2), vec![0; 6]].concat();
        let ou = |c: char| chercher(&carte, 6, &symboles(c));
        assert_eq!([ou('a'), ou('A'), ou('2'), ou('é'), ou('€'), ou('~')], [Some((0, 0)), Some((0, 1)), Some((1, 1)), Some((1, 0)), Some((2, 4)), Some((1, 4))]);
        assert_eq!(ou('ж'), None);
        assert_eq!(symboles('ж'), [0x0100_0436]);
        assert!(symboles('\u{1}').is_empty());
    }

    #[test]
    fn zone_du_clavier() {
        assert!(!dans_zone(10, 10));
        clavier_zone(Some((0, 5, 100, 20)));
        assert!(dans_zone(10, 10) && !dans_zone(10, 30) && !dans_zone(100, 10));
        clavier_zone(None);
        assert!(!dans_zone(10, 10));
    }
}
