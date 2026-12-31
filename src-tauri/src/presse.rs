//! Presse-papiers partagé avec les autres applis.
//!
//! - Un fichier copié ou coupé dans Lumen est annoncé comme le font les gestionnaires de fichiers de Linux : il se colle
//!   dans une autre appli.
//! - Dans la session Lumen OS, tout changement est suivi (événement « lumen:presse ») : textes pour l'historique, fichiers
//!   copiés ailleurs pour Fichiers et le bureau. Seuls ceux du dossier personnel et des disques branchés passent, jamais
//!   les fichiers cachés.
//! - Un mot de passe copié (coffre de Lumen, ou gestionnaire de mots de passe qui le signale) n'est jamais transmis, ni
//!   ce qui est copié dans une fenêtre de navigation privée du Navigateur.

use serde::Serialize;
use std::path::{Path, PathBuf};

/// Au-delà, un texte n'entre pas dans l'historique (même limite que src/shell/clipboard.ts, en octets).
const TEXTE_MAX: usize = 80_000;
const FICHIERS_MAX: usize = 10_000;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "genre", rename_all = "lowercase")]
pub enum Presse {
    Texte { texte: String },
    /// `ailleurs` : éléments hors du dossier personnel et des disques, cachés ou introuvables.
    Fichiers { chemins: Vec<String>, couper: bool, ailleurs: usize },
    /// Rien, une image, ou un mot de passe.
    Autre,
}

/// Liste d'adresses (« text/uri-list ») ; None si ce ne sont pas des fichiers (lien d'une page web).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn adresses(s: &str) -> Option<Vec<String>> {
    let l: Vec<String> = s.lines().map(|l| l.trim_matches(['\r', '\0', ' '])).filter(|l| !l.is_empty() && !l.starts_with('#')).map(String::from).collect();
    (!l.is_empty() && l.iter().all(|u| ["file:", "smb:", "mtp:", "gphoto2:", "trash:"].iter().any(|p| u.starts_with(p)))).then_some(l)
}
/// « x-special/gnome-copied-files » : « copy » ou « cut », puis une adresse par ligne.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn copies(s: &str) -> Option<(Vec<String>, bool)> {
    let (tete, reste) = s.split_once('\n')?;
    let couper = match tete.trim() { "copy" => false, "cut" => true, _ => return None };
    Some((adresses(reste)?, couper))
}

/// Chemin de Lumen (« Documents/x », « disque:NOM/x ») d'un vrai fichier, ou None s'il n'y est pas accessible.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn vers_lumen(racines: &[(String, PathBuf)], p: &Path) -> Option<String> {
    let nom = p.file_name()?.to_str().filter(|n| !n.starts_with('.'))?;
    p.symlink_metadata().ok()?;
    let parent = p.parent()?;
    racines.iter().find_map(|(seg, r)| {
        let mut l = crate::trash_cmd::origin_in_home(&r.canonicalize().ok()?, parent)?;
        if !seg.is_empty() { l.insert(0, seg.clone()); }
        l.push(nom.into());
        Some(l.join("/"))
    })
}

/// Vrais chemins d'éléments de Lumen. Chaque disque n'est cherché qu'une fois.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn reels(home: &Path, chemins: &[String], disque: impl Fn(&str) -> Result<PathBuf, String>) -> Result<Vec<PathBuf>, String> {
    let mut racines = std::collections::HashMap::<&str, PathBuf>::new();
    chemins.iter().map(|c| {
        if crate::systeme::est_systeme(c) { return crate::systeme::resolve(c); }
        if !c.starts_with(crate::drives_cmd::PREFIX) { return crate::trash_cmd::resolve_in_home(home, c); }
        let (seg, reste) = c.split_once('/').ok_or("chemin refusé")?;
        if !racines.contains_key(seg) { racines.insert(seg, disque(seg)?); }
        crate::trash_cmd::resolve_in_home(&racines[seg], reste)
    }).collect()
}

#[cfg(target_os = "linux")]
mod x {
    use super::*;
    use gtk::{gdk, glib, Clipboard, SelectionData, TargetEntry, TargetFlags};
    use std::cell::RefCell;
    use std::rc::{Rc, Weak};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use tauri::{AppHandle, Emitter, Manager};

    const GNOME: &str = "x-special/gnome-copied-files";
    const URIS: &str = "text/uri-list";
    const KDE: &str = "application/x-kde-cutselection";
    /// Posé par les gestionnaires de mots de passe (KeePassXC, coffre de Lumen) : à ne garder nulle part.
    const SECRET: &str = "x-kde-passwordManagerHint";
    const TEXTES: [&str; 3] = ["UTF8_STRING", "text/plain;charset=utf-8", "text/plain"];

    /// Numéro du dernier changement : une réponse arrivée après un autre changement est ignorée.
    static TOUR: AtomicU64 = AtomicU64::new(0);
    static SUIVI: AtomicBool = AtomicBool::new(false);
    thread_local! {
        /// Vivant tant que les fichiers annoncés par Lumen sont dans le presse-papiers (GTK libère l'annonce remplacée).
        static NOTRE: RefCell<Weak<()>> = const { RefCell::new(Weak::new()) };
    }
    fn notre() -> bool { NOTRE.with(|n| n.borrow().upgrade().is_some()) }
    fn presse() -> Clipboard { Clipboard::get(&gdk::SELECTION_CLIPBOARD) }

    /// Annonce un contenu sous plusieurs formes ; le témoin rendu vit tant qu'il est en place.
    fn annoncer(formes: Vec<(&'static str, Vec<u8>)>) -> Result<Weak<()>, String> {
        let temoin = Rc::new(());
        let faible = Rc::downgrade(&temoin);
        let cibles: Vec<TargetEntry> = formes.iter().enumerate().map(|(i, (n, _))| TargetEntry::new(n, TargetFlags::empty(), i as u32)).collect();
        let ok = presse().set_with_data(&cibles, move |_, s, i| {
            let _ = &temoin;
            if let Some((n, d)) = formes.get(i as usize) { s.set(&gdk::Atom::intern(n), 8, d); }
        });
        if ok { Ok(faible) } else { Err("presse-papiers indisponible".into()) }
    }

    pub fn fichiers(l: &[PathBuf], couper: bool) -> Result<(), String> {
        let u: Vec<String> = l.iter().map(|p| glib::filename_to_uri(p, None).map(|u| u.to_string()).map_err(|e| e.to_string())).collect::<Result<_, _>>()?;
        let noms = l.iter().map(|p| p.to_string_lossy()).collect::<Vec<_>>().join("\n").into_bytes();
        let mut f = vec![
            (GNOME, format!("{}\n{}", if couper { "cut" } else { "copy" }, u.join("\n")).into_bytes()),
            (URIS, u.iter().flat_map(|u| [u.as_str(), "\r\n"]).collect::<String>().into_bytes()),
            (KDE, if couper { b"1".to_vec() } else { b"0".to_vec() }),
        ];
        f.extend(TEXTES.map(|t| (t, noms.clone())));
        let n = annoncer(f)?;
        NOTRE.with(|x| *x.borrow_mut() = n);
        Ok(())
    }
    /// Des fichiers coupés viennent d'être déplacés : plus rien à coller, ici ni ailleurs.
    pub fn vider() {
        // Contenu d'une autre appli : il faut le remplacer pour pouvoir l'effacer.
        if !notre() { presse().set_text(""); }
        presse().clear();
    }
    /// Mot de passe : signalé comme secret, et effacé après le délai s'il est encore là.
    pub fn secret(texte: String, secondes: u32) -> Result<(), String> {
        let mut f: Vec<(&'static str, Vec<u8>)> = TEXTES.map(|t| (t, texte.clone().into_bytes())).into();
        f.push((SECRET, b"secret".to_vec()));
        let n = annoncer(f)?;
        glib::timeout_add_seconds_local_once(secondes, move || if n.upgrade().is_some() { presse().clear(); });
        Ok(())
    }

    fn texte_de(s: &SelectionData) -> String { String::from_utf8_lossy(&s.data()).into_owned() }
    /// Envoie le contenu à l'interface, sauf s'il a encore changé. Jamais aux pages du Navigateur.
    fn dire(app: &AppHandle, tour: u64, p: Presse) { if TOUR.load(Ordering::SeqCst) == tour { let _ = app.emit_to("main", "lumen:presse", p); } }

    fn dire_fichiers(app: AppHandle, tour: u64, uris: Vec<String>, couper: bool) {
        // La liste des disques lance une commande : hors du fil de l'interface.
        std::thread::spawn(move || {
            let mut racines = crate::drives_cmd::mounted();
            racines.extend(crate::partages_cmd::liste(None).into_iter().filter_map(|d| Some((d.seg?, PathBuf::from(d.mount?)))));
            if let Ok(h) = app.path().home_dir() { racines.push((String::new(), h)); }
            let n = uris.len();
            let chemins: Vec<String> = uris.iter().take(FICHIERS_MAX).filter_map(|u| glib::filename_from_uri(u).ok()).filter_map(|(p, _)| vers_lumen(&racines, &p)).collect();
            let ailleurs = n - chemins.len();
            dire(&app, tour, Presse::Fichiers { chemins, couper, ailleurs });
        });
    }

    fn lire(app: AppHandle) {
        let tour = TOUR.fetch_add(1, Ordering::SeqCst) + 1;
        // Fichiers de Lumen : l'interface les connaît déjà.
        if notre() { return; }
        let prive = crate::web_cmd::prive_devant(&app);
        presse().request_contents(&gdk::Atom::intern("TARGETS"), move |c, s| {
            let l: Vec<String> = s.targets().unwrap_or_default().iter().map(|a| a.name().to_string()).collect();
            let a = |n: &str| l.iter().any(|x| x == n);
            if a(SECRET) || prive { return dire(&app, tour, Presse::Autre); }
            if a(GNOME) || a(URIS) {
                let gnome = a(GNOME);
                let kde = a(KDE);
                return c.request_contents(&gdk::Atom::intern(if gnome { GNOME } else { URIS }), move |c, s| {
                    let t = texte_de(s);
                    if let Some((u, couper)) = if gnome { copies(&t) } else { None } { return dire_fichiers(app, tour, u, couper); }
                    match adresses(&t) {
                        Some(u) if kde => c.request_contents(&gdk::Atom::intern(KDE), move |_, s| dire_fichiers(app, tour, u, s.data().first() == Some(&b'1'))),
                        Some(u) => dire_fichiers(app, tour, u, false),
                        None => texte(c, app, tour),
                    }
                });
            }
            if l.iter().any(|x| TEXTES.contains(&x.as_str()) || x == "STRING") { texte(c, app, tour) } else { dire(&app, tour, Presse::Autre) }
        });
    }
    fn texte(c: &Clipboard, app: AppHandle, tour: u64) {
        c.request_text(move |_, t| dire(&app, tour, match t { Some(t) if t.len() <= TEXTE_MAX && !t.trim().is_empty() => Presse::Texte { texte: t.into() }, _ => Presse::Autre }));
    }

    pub fn suivre(app: AppHandle) {
        // L'interface rechargée redemande le contenu, sans deuxième écoute.
        if !SUIVI.swap(true, Ordering::SeqCst) { let a = app.clone(); presse().connect_owner_change(move |_, _| lire(a.clone())); }
        lire(app);
    }
}

/// Exécute `f` dans le fil de l'interface (GTK) et attend sa réponse.
#[cfg(target_os = "linux")]
async fn gtk_fil(app: &tauri::AppHandle, f: impl FnOnce() -> Result<(), String> + Send + 'static) -> Result<(), String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || { let _ = tx.send(f()); }).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(std::time::Duration::from_secs(5))).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())?
}

/// Annonce des fichiers copiés (ou coupés) dans Lumen aux autres applis.
#[tauri::command]
pub async fn presse_fichiers(app: tauri::AppHandle, chemins: Vec<String>, couper: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        use tauri::Manager;
        if chemins.is_empty() || chemins.len() > FICHIERS_MAX { return Err("trop d’éléments".into()); }
        let home = app.path().home_dir().map_err(|e| e.to_string())?;
        let l = tauri::async_runtime::spawn_blocking(move || reels(&home, &chemins, crate::drives_cmd::root_of)).await.map_err(|e| e.to_string())??;
        gtk_fil(&app, move || x::fichiers(&l, couper)).await
    }
    #[cfg(not(target_os = "linux"))]
    { let _ = (app, chemins, couper, FICHIERS_MAX); Err("disponible sous Linux".into()) }
}

/// Les fichiers coupés ont été déplacés : ils ne sont plus à coller.
#[tauri::command]
pub async fn presse_vider(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    return gtk_fil(&app, || { x::vider(); Ok(()) }).await;
    #[cfg(not(target_os = "linux"))]
    { let _ = app; Err("disponible sous Linux".into()) }
}

/// Copie un mot de passe, sans qu'il entre dans un historique ; il est effacé après `secondes`.
#[tauri::command]
pub async fn presse_secret(app: tauri::AppHandle, texte: String, secondes: u32) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    return gtk_fil(&app, move || x::secret(texte, secondes)).await;
    #[cfg(not(target_os = "linux"))]
    { let _ = (app, texte, secondes); Err("disponible sous Linux".into()) }
}

/// Suit le presse-papiers de l'ordinateur. Session Lumen OS seulement : ailleurs, il appartient à un autre bureau.
#[tauri::command]
pub async fn presse_suivre(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if std::env::var("LUMEN_SESSION").is_ok_and(|v| v == "1") {
        let a = app.clone();
        return gtk_fil(&app, move || { x::suivre(a); Ok(()) }).await;
    }
    let _ = (app, TEXTE_MAX);
    Err("disponible dans la session Lumen OS".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn listes_de_fichiers() {
        assert_eq!(copies("cut\nfile:///home/a/b%20c\nfile:///home/a/d"), Some((vec!["file:///home/a/b%20c".into(), "file:///home/a/d".into()], true)));
        assert_eq!(copies("copy\nfile:///a\0").unwrap(), (vec!["file:///a".to_string()], false));
        assert!(copies("bonjour\nfile:///a").is_none() && copies("copy").is_none());
        assert_eq!(adresses("# note\r\nfile:///a\r\nfile:///b\r\n").unwrap().len(), 2);
        // Lien copié dans une page web : du texte, pas un fichier.
        assert!(adresses("https://exemple.fr/\r\n").is_none() && adresses("").is_none());
    }

    #[test]
    fn chemins_accessibles_seulement() {
        let d = tempfile::tempdir().unwrap();
        let (home, cle) = (d.path().join("moi"), d.path().join("CLE"));
        fs::create_dir_all(home.join("Documents")).unwrap();
        fs::create_dir_all(home.join(".ssh")).unwrap();
        fs::create_dir_all(&cle).unwrap();
        for f in [home.join("Documents/a b.txt"), home.join(".ssh/id"), home.join(".cache"), cle.join("x"), d.path().join("dehors")] { fs::write(f, "x").unwrap(); }
        let r = [("disque:CLE".to_string(), cle.clone()), (String::new(), home.clone())];
        assert_eq!(vers_lumen(&r, &home.join("Documents/a b.txt")).as_deref(), Some("Documents/a b.txt"));
        assert_eq!(vers_lumen(&r, &cle.join("x")).as_deref(), Some("disque:CLE/x"));
        for p in [home.join(".ssh/id"), home.join(".cache"), home.join("absent"), d.path().join("dehors"), home.join("Documents/../../dehors"), PathBuf::from("/")] { assert_eq!(vers_lumen(&r, &p), None, "{p:?}"); }

        let appels = std::cell::Cell::new(0);
        let disque = |s: &str| { appels.set(appels.get() + 1); if s == "disque:CLE" { Ok(cle.clone()) } else { Err("disque débranché".to_string()) } };
        let v = reels(&home, &["Documents/a b.txt".into(), "disque:CLE/x".into(), "disque:CLE/x".into()], disque).unwrap();
        assert!(v.len() == 3 && v[0].ends_with("moi/Documents/a b.txt") && v[1].ends_with("CLE/x"));
        assert_eq!(appels.get(), 1);
        for c in [".ssh/id", "../dehors", "/etc/passwd", "disque:CLE", "disque:AUTRE/x"] { assert!(reels(&home, &[c.into()], disque).is_err(), "{c}"); }
    }
}
