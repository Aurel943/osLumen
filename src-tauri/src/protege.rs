//! Fenêtre protégée (session Lumen OS) : une appli installée s'ouvre dans un petit écran à elle, avec un dossier personnel
//! à elle. Elle ne voit ni le clavier, ni l'écran, ni les fichiers du reste de l'ordinateur.
//!
//! - L'écran : labwc, affiché comme une fenêtre ordinaire. L'appli s'y ouvre agrandie ; ses autres fenêtres y flottent.
//! - Le reste : bwrap. Système en lecture seule, dossier personnel remplacé, processus et messages de la session cachés.
//! - Ce qui passe : le son, la carte graphique, Internet et la caméra (sauf coupés dans Confidentialité), les notifications,
//!   « Téléchargements/NOM DE L'APPLI », les dossiers permis, et le fichier que la personne ouvre avec elle.
//! - Copier-coller : le presse-papiers n'entre qu'au moment où la personne colle dans cette fenêtre (Ctrl + V), et ce que
//!   l'appli copie n'en sort que si sa fenêtre est devant.
//!
//! « lumen-os --protegee DEMANDE » surveille une appli, dans un programme à part : elle survit à un arrêt du bureau.
//! Sans tout ce qu'il faut pour protéger, l'appli ne s'ouvre pas : jamais sans protection à l'insu de la personne.

use serde::{Deserialize, Serialize};
use std::path::{Component, Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Demande {
    /// Nom fixe de l'appli : son fichier .desktop.
    pub cle: String,
    /// Dossier de Lumen où sont gardées les affaires de l'appli.
    pub base: PathBuf,
    pub dossiers: Vec<PathBuf>,
    pub internet: bool,
    pub camera: bool,
    pub run: Vec<String>,
}

/// Programmes sans lesquels rien n'est protégé.
const OUTILS: [&str; 7] = ["labwc", "Xwayland", "bwrap", "dbus-daemon", "wl-copy", "xclip", "wlr-randr"];
pub fn manque() -> Vec<&'static str> { OUTILS.into_iter().filter(|o| crate::exe_cmd::which(o).is_none()).collect() }

/// Nom de dossier sans surprise.
pub fn propre(s: &str) -> String {
    let s: String = s.chars().map(|c| if c.is_alphanumeric() || " ._-()".contains(c) { c } else { '_' }).take(80).collect();
    let s = s.trim().trim_start_matches('.').trim();
    if s.is_empty() { "appli".into() } else { s.into() }
}
/// Un programme Windows ou de la Boutique ne passe pas par ici.
pub fn possible(run: &[String]) -> bool {
    let base = |s: &str| s.rsplit('/').next().unwrap_or(s).to_string();
    let prog = run.iter().filter(|a| !a.contains('=')).map(|a| base(a)).find(|a| a != "env");
    prog.is_some_and(|b| !matches!(b.as_str(), "flatpak" | "snap" | "lumen-os" | "pkexec" | "sudo") && !b.starts_with("wine"))
}
pub fn commande(d: &Demande) -> Option<Vec<String>> {
    let moi = std::env::current_exe().ok()?;
    Some(vec![moi.to_string_lossy().into_owned(), "--protegee".into(), serde_json::to_string(d).ok()?])
}

fn citer(s: &str) -> String { format!("'{}'", s.replace('\'', r"'\''")) }
/// Chemin d'un argument : « /… », « file:///… » ou « NOM=/… ».
fn chemin(a: &str) -> Option<PathBuf> {
    let p = if let Some(u) = a.strip_prefix("file://") { PathBuf::from(crate::defaut_cmd::decoder(u)) } else if a.starts_with('/') { PathBuf::from(a) } else { return None };
    (p.components().count() > 2 && !p.components().any(|c| c == Component::ParentDir)).then_some(p)
}
/// Le système, déjà visible en lecture seule.
fn systeme(p: &Path) -> bool { ["/usr", "/etc", "/opt", "/bin", "/lib", "/lib64", "/sbin", "/proc", "/sys", "/dev", "/run/user"].iter().any(|d| p.starts_with(d)) && !p.starts_with("/run/media") }

/// Ce que la commande demande de voir : dossier de l'appli (lecture seule), puis fichiers donnés par la personne.
pub fn cites(run: &[String], home: &Path) -> (Vec<PathBuf>, Vec<PathBuf>) {
    let (mut prog, mut fichiers, mut trouve) = (vec![], vec![], false);
    for a in run {
        if !trouve {
            if a == "env" || a.ends_with("/env") { continue; }
            if let Some((n, v)) = a.split_once('=').filter(|(n, _)| !n.starts_with('-') && !n.contains('/')) {
                if n == "APPDIR" { prog.extend(chemin(v).filter(|p| !systeme(p) && home.starts_with(p).eq(&false))); }
                continue;
            }
            trouve = true;
            if let Some(p) = chemin(a).filter(|p| !systeme(p)) {
                // Programme rangé dans le dossier personnel : ses voisins lui servent, mais jamais tout ce dossier.
                let d = p.parent().map(Path::to_path_buf).unwrap_or_default();
                let large = home.starts_with(&d) || d.parent() == Some(home);
                prog.push(if large { p } else { d });
            }
            continue;
        }
        if let Some(p) = chemin(a).filter(|p| !systeme(p) && !home.starts_with(p)) { fichiers.push(p); }
    }
    prog.dedup();
    (prog, fichiers)
}

/// Lieux propres à une ouverture.
pub struct Lieux { pub home: PathBuf, pub maison: PathBuf, pub tmp: PathBuf, pub recus: PathBuf, pub telechargements: PathBuf, pub session: PathBuf, pub dedans: PathBuf, pub uid: u32 }

/// Arguments de bwrap, sauf l'affichage, connu seulement une fois l'écran ouvert.
pub fn enfermer(d: &Demande, l: &Lieux, env: &[(String, String)], cameras: &[String], liens: &[(String, String)]) -> Vec<String> {
    let mut v: Vec<String> = ["bwrap", "--die-with-parent", "--new-session", "--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup-try"].map(String::from).into();
    let t = |p: &Path| p.to_string_lossy().into_owned();
    let mut lie = |m: &str, a: &str, b: &str| v.extend([m.into(), a.into(), b.into()]);
    lie("--ro-bind", "/usr", "/usr");
    for (cible, nom) in liens { lie("--symlink", cible, nom); }
    lie("--ro-bind", "/etc", "/etc");
    for p in ["/opt", "/sys", "/var/cache/fontconfig", "/var/lib/dbus/machine-id", "/run/systemd/resolve", "/run/NetworkManager/resolv.conf", "/run/resolvconf"] { lie("--ro-bind-try", p, p); }
    lie("--bind", &t(&l.tmp), "/tmp");
    // Dossier personnel de l'appli, puis ce que la personne lui permet, à la même adresse que d'habitude.
    lie("--bind", &t(&l.maison), &t(&l.home));
    for p in [".local/share/fonts", ".local/share/themes", ".local/share/icons", ".config/fontconfig", ".config/user-dirs.dirs", ".config/user-dirs.locale"] { let p = t(&l.home.join(p)); lie("--ro-bind-try", &p, &p); }
    lie("--bind-try", &t(&l.recus), &t(&l.telechargements));
    let (prog, fichiers) = cites(&d.run, &l.home);
    for p in &d.dossiers { if !l.home.starts_with(p) { lie("--bind-try", &t(p), &t(p)); } }
    for p in &prog { lie("--ro-bind-try", &t(p), &t(p)); }
    for p in &fichiers { lie("--bind-try", &t(p), &t(p)); }
    let ici = format!("/run/user/{}", l.uid);
    lie("--perms", "0700", "--dir"); v.push(ici.clone());
    let mut lie = |m: &str, a: &str, b: &str| v.extend([m.into(), a.into(), b.into()]);
    lie("--bind", &t(&l.dedans.join("wayland-0")), &format!("{ici}/wayland-0"));
    lie("--bind-try", &t(&l.dedans.join("bus")), &format!("{ici}/bus"));
    lie("--ro-bind-try", &t(&l.session.join("pulse/native")), &format!("{ici}/pulse/native"));
    v.extend(["--proc", "/proc", "--dev", "/dev"].map(String::from));
    let mut lie = |m: &str, a: &str, b: &str| v.extend([m.into(), a.into(), b.into()]);
    for p in ["/dev/dri", "/dev/nvidia0", "/dev/nvidiactl", "/dev/nvidia-modeset", "/dev/nvidia-uvm"] { lie("--dev-bind-try", p, p); }
    if d.camera { for c in cameras { lie("--dev-bind-try", c, c); } }
    if !d.internet { v.push("--unshare-net".into()); }
    v.push("--clearenv".into());
    let mut lie = |m: &str, a: &str, b: &str| v.extend([m.into(), a.into(), b.into()]);
    for (n, x) in env { lie("--setenv", n, x); }
    lie("--setenv", "HOME", &t(&l.home));
    lie("--setenv", "XDG_RUNTIME_DIR", &ici);
    lie("--setenv", "DBUS_SESSION_BUS_ADDRESS", &format!("unix:path={ici}/bus"));
    lie("--setenv", "WAYLAND_DISPLAY", "wayland-0");
    lie("--setenv", crate::confid::MARQUE, &d.cle);
    lie("--chdir", &t(&l.home), "--"); v.pop();
    v
}
/// Script lancé par l'écran à part : il ajoute l'affichage X11 de cet écran, et note comment l'appli s'est terminée.
pub fn script(bwrap: &[String], run: &[String], fin: &Path) -> String {
    let c = |v: &[String]| v.iter().map(|a| citer(a)).collect::<Vec<_>>().join(" ");
    format!("#!/bin/sh\nn=\"${{DISPLAY#:}}\"; n=\"${{n%%.*}}\"\n{} --ro-bind \"/tmp/.X11-unix/X$n\" \"/tmp/.X11-unix/X$n\" --setenv DISPLAY \":$n\" -- {}\necho $? > {}\n", c(bwrap), c(run), citer(&fin.to_string_lossy()))
}
/// Une fenêtre seule remplit l'écran à part (`wl::remplir`), sans deuxième barre de titre ; les suivantes en gardent une, pour
/// passer de l'une à l'autre.
pub const RC: &str = r#"<?xml version="1.0"?>
<labwc_config><core><decoration>server</decoration></core>
<windowRules><windowRule identifier="*" matchOnce="true" serverDecoration="no"/><windowRule identifier="*" type="normal" matchOnce="true" serverDecoration="no"/></windowRules>
<keyboard><keybind key="W-F35"><action name="None"/></keybind></keyboard>
<mouse><doubleClickTime>400</doubleClickTime>
<context name="Client"><mousebind button="Left" action="Press"><action name="Focus"/><action name="Raise"/></mousebind><mousebind button="Right" action="Press"><action name="Focus"/><action name="Raise"/></mousebind></context>
<context name="Titlebar"><mousebind button="Left" action="Press"><action name="Focus"/><action name="Raise"/></mousebind></context>
<context name="Title"><mousebind button="Left" action="Drag"><action name="Move"/></mousebind><mousebind button="Left" action="DoubleClick"><action name="ToggleMaximize"/></mousebind></context>
<context name="Frame"><mousebind button="Left" action="Drag"><action name="Resize"/></mousebind></context>
<context name="Iconify"><mousebind button="Left" action="Click"><action name="Lower"/></mousebind></context>
<context name="Maximize"><mousebind button="Left" action="Click"><action name="ToggleMaximize"/></mousebind></context>
<context name="Close"><mousebind button="Left" action="Click"><action name="Close"/></mousebind></context></mouse></labwc_config>
"#;

/// Messagerie D-Bus de l'appli : aucun service à lancer, donc rien qui sorte de la protection.
pub fn messagerie(prise: &Path) -> String {
    let p = prise.to_string_lossy().replace('&', "&amp;").replace('<', "&lt;");
    format!("<!DOCTYPE busconfig PUBLIC \"-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN\" \"http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd\">\n<busconfig><type>session</type><listen>unix:path={p}</listen><auth>EXTERNAL</auth><policy context=\"default\"><allow send_destination=\"*\" eavesdrop=\"true\"/><allow eavesdrop=\"true\"/><allow own=\"*\"/><allow user=\"*\"/></policy></busconfig>\n")
}

/// Clavier choisi dans Lumen (« setxkbmap -query »), pour l'écran à part.
pub fn clavier(q: &str) -> Vec<(String, String)> {
    q.lines().filter_map(|l| { let (n, v) = l.split_once(':')?; let n = match n.trim() { "rules" => "RULES", "model" => "MODEL", "layout" => "LAYOUT", "variant" => "VARIANT", "options" => "OPTIONS", _ => return None }; Some((format!("XKB_DEFAULT_{n}"), v.trim().to_string())) }).collect()
}
/// Valeur d'un réglage de xsettingsd.
fn reglage(t: &str, nom: &str) -> Option<String> { t.lines().find_map(|l| l.strip_prefix(nom)?.strip_prefix(' ').map(|v| v.trim().trim_matches('"').to_string())) }

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Forme { Png, Texte }
/// Ce qu'on fait passer d'un presse-papiers à l'autre ; rien pour des fichiers ou un secret copié par l'appli.
pub fn forme(types: &str, sortie: bool) -> Option<Forme> {
    let a = |n: &str| types.lines().any(|l| l.trim() == n);
    if sortie && a("x-kde-passwordManagerHint") || a("x-special/gnome-copied-files") || a("text/uri-list") { return None; }
    if ["UTF8_STRING", "text/plain;charset=utf-8", "text/plain", "STRING"].iter().any(|n| a(n)) { return Some(Forme::Texte); }
    a("image/png").then_some(Forme::Png)
}

/// « lumen-os --protegee DEMANDE » et « lumen-os --fermer-protegee FENETRE » ; None si ce n'est pas ce qui est demandé.
pub fn client() -> Option<i32> {
    let a: Vec<String> = std::env::args().skip(1).take(2).collect();
    #[cfg(target_os = "linux")]
    match a.first().map(String::as_str) {
        Some("--protegee") => {
            let Some(d) = a.get(1).and_then(|j| serde_json::from_str::<Demande>(j).ok()) else { return Some(64) };
            return Some(match x::surveiller(&d) { Ok(()) => 0, Err(e) => { x::dire(&d, &e); 1 } });
        }
        Some("--fermer-protegee") => return Some(a.get(1).and_then(|w| w.parse().ok()).map_or(64, |w: u32| i32::from(x::demander_fermeture(w).is_err()))),
        _ => {}
    }
    let _ = a;
    None
}

#[cfg(target_os = "linux")]
pub mod x {
    use super::*;
    use std::collections::HashMap;
    use std::io::{Read, Write};
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    use std::os::unix::process::CommandExt;
    use std::process::{Child, Command, Stdio};
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::SeqCst};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};
    use x11rb::connection::Connection;
    use x11rb::protocol::res::{self, ConnectionExt as _};
    use x11rb::protocol::xproto::*;
    use x11rb::protocol::Event;
    use x11rb::rust_connection::RustConnection;
    use x11rb::wrapper::ConnectionExt as _;

    type R<T> = Result<T, String>;
    fn e(x: impl std::fmt::Display) -> String { x.to_string() }
    const FERMER: &[u8] = b"_LUMEN_FERMER";
    const MAX: usize = 8 << 20;

    /// Demande à la surveillance de fermer l'appli proprement, comme si l'on cliquait sur sa propre croix.
    pub fn envoyer_fermeture(c: &RustConnection, w: Window) -> R<()> {
        let t = c.intern_atom(false, FERMER).map_err(e)?.reply().map_err(e)?.atom;
        c.send_event(false, w, EventMask::STRUCTURE_NOTIFY, ClientMessageEvent::new(32, w, t, [0u32; 5])).map_err(e)?.check().map_err(e)
    }
    pub fn demander_fermeture(w: Window) -> R<()> { envoyer_fermeture(&x11rb::connect(None).map_err(e)?.0, w) }
    /// Fenêtre protégée ? Sa croix ne doit jamais couper l'écran à part, qui emporterait l'appli et son travail.
    pub fn est_protegee(c: &RustConnection, w: Window) -> bool {
        c.get_property(false, w, AtomEnum::WM_CLASS, AtomEnum::STRING, 0, 64).ok().and_then(|r| r.reply().ok()).is_some_and(|r| r.value.starts_with(b"lumen-protege\0"))
    }

    pub fn dire(d: &Demande, texte: &str) {
        eprintln!("fenêtre protégée, {} : {texte}", d.cle);
        let _ = crate::ctl_cmd::run_for("gdbus", &["call", "--session", "--dest", "org.freedesktop.Notifications", "--object-path", "/org/freedesktop/Notifications", "--method", "org.freedesktop.Notifications.Notify", "Lumen OS", "0", "", "Fenêtre protégée", texte, "[]", "{}", "8000"], 5);
    }

    /// Un programme du même compte entre-t-il sur l'affichage principal sans la clé de la session ? L'appli protégée garde
    /// Internet, et avec lui l'entrée « abstraite » du serveur X, qu'aucun dossier ne cache : seule la clé la ferme.
    fn sans_cle(n: &str) -> bool {
        use std::os::linux::net::SocketAddrExt;
        let essai = || -> std::io::Result<bool> {
            let mut s = std::os::unix::net::UnixStream::connect_addr(&std::os::unix::net::SocketAddr::from_abstract_name(format!("/tmp/.X11-unix/X{n}"))?)?;
            s.set_read_timeout(Some(Duration::from_secs(3)))?;
            let [a, b] = 11u16.to_ne_bytes();
            s.write_all(&[if cfg!(target_endian = "big") { b'B' } else { b'l' }, 0, a, b, 0, 0, 0, 0, 0, 0, 0, 0])?;
            let mut r = [0u8; 1];
            s.read_exact(&mut r)?;
            Ok(r[0] == 1)
        };
        essai().unwrap_or(false)
    }
    fn fermer_la_porte() -> R<()> {
        let n = std::env::var("DISPLAY").ok().and_then(|d| d.rsplit(':').next().map(|s| s.split('.').next().unwrap_or("0").to_string())).ok_or("aucun affichage")?;
        if !sans_cle(&n) { return Ok(()); }
        let _ = crate::ctl_cmd::run_for("xhost", &[&format!("-si:localuser:{}", std::env::var("USER").unwrap_or_default())], 4);
        if sans_cle(&n) { Err("Cette session laisse les applis lire l’écran sans clé : la protection serait fausse, l’appli n’a pas été ouverte.".into()) } else { Ok(()) }
    }

    /// Programme qui s'arrête avec la surveillance.
    fn lie(c: &mut Command) -> &mut Command {
        // SAFETY : prctl est permis entre fork et exec.
        unsafe { c.pre_exec(|| { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM); Ok(()) }) }
    }
    fn dossier(p: &Path) -> R<()> {
        std::fs::DirBuilder::new().recursive(true).mode(0o700).create(p).map_err(|x| format!("{} : {x}", p.display()))?;
        std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o700)).map_err(e)
    }
    /// Lit ce que donne un programme, sans l'attendre plus que `ms` : le clavier est peut-être retenu pendant ce temps.
    fn lire(mut c: Command, ms: u64) -> Option<Vec<u8>> {
        let mut f = c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
        let s = f.stdout.take()?;
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || { let mut b = vec![]; let _ = s.take(MAX as u64 + 1).read_to_end(&mut b); let _ = tx.send(b); });
        let r = rx.recv_timeout(Duration::from_millis(ms)).ok();
        let _ = f.kill(); let _ = f.wait();
        r.filter(|b| !b.is_empty() && b.len() <= MAX)
    }
    fn donner(mut c: Command, b: &[u8]) {
        let Ok(mut f) = c.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() else { return };
        if let Some(mut i) = f.stdin.take() { let _ = i.write_all(b); }
        std::thread::spawn(move || { let _ = f.wait(); });
    }

    struct Presse { rt: PathBuf, dernier: Mutex<Vec<u8>> }
    impl Presse {
        fn wl(&self, p: &str) -> Command { let mut c = Command::new(p); c.env("XDG_RUNTIME_DIR", &self.rt).env("WAYLAND_DISPLAY", "wayland-0").env_remove("DISPLAY"); c }
        fn xc(a: &[&str]) -> Command { let mut c = Command::new("xclip"); c.args(["-selection", "clipboard"]).args(a); c }
        /// La personne colle dans l'appli : elle reçoit le presse-papiers, à cet instant seulement.
        fn entrer(&self) {
            let Some(t) = lire(Self::xc(&["-o", "-t", "TARGETS"]), 400) else { return };
            let Some(f) = forme(&String::from_utf8_lossy(&t), false) else { return };
            let Some(b) = lire(Self::xc(&["-o", "-t", if f == Forme::Png { "image/png" } else { "UTF8_STRING" }]), 700) else { return };
            { let mut d = self.dernier.lock().unwrap(); if *d == b { return; } *d = b.clone(); }
            let mut c = self.wl("wl-copy"); c.args(["-t", if f == Forme::Png { "image/png" } else { "text/plain;charset=utf-8" }]);
            // wl-copy rend la main quand le contenu est en place.
            if let Ok(mut p) = c.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() {
                if let Some(mut i) = p.stdin.take() { let _ = i.write_all(&b); }
                let fin = Instant::now() + Duration::from_millis(500);
                while Instant::now() < fin && !matches!(p.try_wait(), Ok(Some(_))) { std::thread::sleep(Duration::from_millis(5)); }
                std::thread::spawn(move || { let _ = p.wait(); });
            }
        }
        /// L'appli vient de copier.
        fn sortir(&self) {
            let mut l = self.wl("wl-paste"); l.arg("-l");
            let Some(f) = lire(l, 1000).and_then(|t| forme(&String::from_utf8_lossy(&t), true)) else { return };
            let mut c = self.wl("wl-paste"); c.args(["-n", "-t", if f == Forme::Png { "image/png" } else { "text" }]);
            let Some(b) = lire(c, 2000) else { return };
            { let mut d = self.dernier.lock().unwrap(); if *d == b { return; } *d = b.clone(); }
            donner(Self::xc(if f == Forme::Png { &["-i", "-t", "image/png"] } else { &["-i"] }), &b);
        }
    }

    // ------------------------------------------------------------ Notifications et veille, seuls messages transmis

    mod relais {
        use super::*;
        use zbus::zvariant::{OwnedValue, Value};
        struct Notifs { vers: zbus::Connection, nom: String }
        #[zbus::interface(name = "org.freedesktop.Notifications")]
        impl Notifs {
            /// Toujours au nom de l'appli : elle ne peut pas se faire passer pour une autre, ni pour Lumen OS.
            #[allow(clippy::too_many_arguments)]
            async fn notify(&self, _app_name: String, replaces_id: u32, _app_icon: String, summary: String, body: String, _actions: Vec<String>, _hints: HashMap<String, OwnedValue>, expire_timeout: i32) -> u32 {
                let vide: HashMap<String, Value<'_>> = HashMap::new();
                self.vers.call_method(Some("org.freedesktop.Notifications"), "/org/freedesktop/Notifications", Some("org.freedesktop.Notifications"), "Notify", &(&self.nom, replaces_id, "", summary, body, Vec::<String>::new(), vide, expire_timeout)).await.ok().and_then(|m| m.body().deserialize().ok()).unwrap_or(0)
            }
            fn get_capabilities(&self) -> Vec<String> { vec!["body".into()] }
            fn get_server_information(&self) -> (String, String, String, String) { ("Lumen OS".into(), "Lumen OS".into(), env!("CARGO_PKG_VERSION").into(), "1.2".into()) }
            async fn close_notification(&self, _id: u32) {}
        }
        /// Vidéo en cours : pas de verrouillage automatique.
        struct Veille(zbus::Connection, String);
        const VEILLE: &str = "org.freedesktop.ScreenSaver";
        #[zbus::interface(name = "org.freedesktop.ScreenSaver")]
        impl Veille {
            async fn inhibit(&self, _app: String, raison: String) -> u32 { self.0.call_method(Some(VEILLE), "/org/freedesktop/ScreenSaver", Some(VEILLE), "Inhibit", &(&self.1, raison)).await.ok().and_then(|m| m.body().deserialize().ok()).unwrap_or(0) }
            async fn un_inhibit(&self, cookie: u32) { let _ = self.0.call_method(Some(VEILLE), "/org/freedesktop/ScreenSaver", Some(VEILLE), "UnInhibit", &(cookie,)).await; }
            fn get_active(&self) -> bool { false }
        }
        pub async fn tenir(prise: &Path, nom: String) -> zbus::Result<()> {
            for _ in 0..100 { if prise.exists() { break; } std::thread::sleep(Duration::from_millis(20)); }
            let vers = zbus::Connection::session().await?;
            let _c = zbus::connection::Builder::address(format!("unix:path={}", prise.display()).as_str())?.name("org.freedesktop.Notifications")?.name(VEILLE)?
                .serve_at("/org/freedesktop/Notifications", Notifs { vers: vers.clone(), nom: nom.clone() })?
                .serve_at("/org/freedesktop/ScreenSaver", Veille(vers.clone(), nom.clone()))?.serve_at("/ScreenSaver", Veille(vers, nom))?.build().await?;
            std::future::pending::<()>().await;
            Ok(())
        }
    }

    // ------------------------------------------------------------ Fenêtres de l'appli, vues par son écran à part

    mod wl {
        use super::*;
        use wayland_client::{event_created_child, protocol::{wl_registry, wl_seat::WlSeat}, Dispatch, Proxy, QueueHandle};
        use wayland_protocols_wlr::foreign_toplevel::v1::client::{zwlr_foreign_toplevel_handle_v1::{self as h, ZwlrForeignToplevelHandleV1 as Top}, zwlr_foreign_toplevel_manager_v1::{self as m, ZwlrForeignToplevelManagerV1 as Man}};

        #[derive(Clone, Default)]
        pub struct Une { remplie: bool, grande: bool, pub titre: String, pub reduite: bool, pub active: bool }
        #[derive(Default)]
        pub struct Etat { pub l: Vec<(Option<Top>, Une)>, seat: Option<WlSeat>, change: bool }
        pub type Partage = Arc<Mutex<Etat>>;
        struct File(Partage);
        impl Dispatch<wl_registry::WlRegistry, ()> for File {
            fn event(s: &mut Self, r: &wl_registry::WlRegistry, ev: wl_registry::Event, _: &(), _: &wayland_client::Connection, q: &QueueHandle<Self>) {
                if let wl_registry::Event::Global { name, interface, version } = ev {
                    if interface == Man::interface().name { r.bind::<Man, _, _>(name, version.min(3), q, ()); }
                    if interface == WlSeat::interface().name { s.0.lock().unwrap().seat = Some(r.bind(name, 1, q, ())); }
                }
            }
        }
        impl Dispatch<WlSeat, ()> for File { fn event(_: &mut Self, _: &WlSeat, _: wayland_client::protocol::wl_seat::Event, _: &(), _: &wayland_client::Connection, _: &QueueHandle<Self>) {} }
        impl Dispatch<Man, ()> for File {
            fn event(s: &mut Self, _: &Man, ev: m::Event, _: &(), _: &wayland_client::Connection, _: &QueueHandle<Self>) { if let m::Event::Toplevel { toplevel } = ev { s.0.lock().unwrap().l.push((Some(toplevel), Une::default())); } }
            event_created_child!(File, Man, [m::EVT_TOPLEVEL_OPCODE => (Top, ())]);
        }
        impl Dispatch<Top, ()> for File {
            fn event(s: &mut Self, t: &Top, ev: h::Event, _: &(), _: &wayland_client::Connection, _: &QueueHandle<Self>) {
                let mut g = s.0.lock().unwrap();
                let Some(i) = g.l.iter().position(|x| x.0.as_ref() == Some(t)) else { return };
                match ev {
                    h::Event::Title { title } => g.l[i].1.titre = title,
                    h::Event::State { state } => {
                        let v: Vec<u32> = state.chunks_exact(4).map(|c| u32::from_ne_bytes([c[0], c[1], c[2], c[3]])).collect();
                        g.l[i].1.grande = v.contains(&(h::State::Maximized as u32)); g.l[i].1.reduite = v.contains(&(h::State::Minimized as u32)); g.l[i].1.active = v.contains(&(h::State::Activated as u32));
                    }
                    h::Event::Closed => { t.destroy(); g.l.remove(i); g.change = true; }
                    h::Event::Done => g.change = true,
                    _ => {}
                }
            }
        }
        /// Suit les fenêtres dans un fil à part ; `quand` est appelée à chaque changement.
        pub fn suivre(prise: &Path, p: Partage, quand: impl Fn(&[Une]) + Send + 'static) -> R<wayland_client::Connection> {
            let s = std::os::unix::net::UnixStream::connect(prise).map_err(e)?;
            let c = wayland_client::Connection::from_socket(s).map_err(e)?;
            let c2 = c.clone();
            let mut q = c.new_event_queue::<File>();
            c.display().get_registry(&q.handle(), ());
            std::thread::spawn(move || {
                let mut f = File(p);
                while q.blocking_dispatch(&mut f).is_ok() {
                    remplir(&f.0);
                    let l: Option<Vec<Une>> = { let mut g = f.0.lock().unwrap(); std::mem::take(&mut g.change).then(|| g.l.iter().map(|x| x.1.clone()).collect()) };
                    let _ = c2.flush();
                    if let Some(l) = l { quand(&l); }
                }
            });
            Ok(c)
        }
        /// Demande à chaque fenêtre de se fermer ; faux s'il n'y en a aucune.
        pub fn fermer(p: &Partage) -> bool { let g = p.lock().unwrap(); for t in g.l.iter().filter_map(|x| x.0.as_ref()) { t.close(); } !g.l.is_empty() }
        /// Seule, une fenêtre prend toute la place ; une fois seulement, pour laisser la personne en décider ensuite. Un écran
        /// d'accueil compris : quand il laisse la place à la vraie fenêtre, celle-ci est seule à son tour.
        pub fn remplir(p: &Partage) {
            let mut g = p.lock().unwrap();
            match g.l.as_mut_slice() {
                [(Some(t), u)] => if !u.remplie { u.remplie = true; t.set_maximized(); },
                // Une autre fenêtre, ouverte en grand, cacherait la première sans moyen d'y revenir.
                l => for (t, u) in l { if u.grande && !u.remplie { u.remplie = true; if let Some(t) = t { t.unset_maximized(); } } },
            }
        }
        /// Fait revenir les fenêtres que l'appli a réduites chez elle, où rien ne les montrerait plus.
        pub fn relever(p: &Partage) {
            let g = p.lock().unwrap();
            for t in g.l.iter().filter(|x| x.1.reduite).filter_map(|x| x.0.as_ref()) { t.unset_minimized(); if let Some(s) = &g.seat { t.activate(s); } }
        }
    }

    // ------------------------------------------------------------ Fenêtre sur l'affichage principal

    struct Bureau { c: RustConnection, root: Window, a: HashMap<&'static str, u32> }
    impl Bureau {
        fn ouvrir() -> R<Self> {
            let (c, n) = x11rb::connect(None).map_err(e)?;
            let root = c.setup().roots[n].root;
            let mut a = HashMap::new();
            for n in ["_NET_CLIENT_LIST", "_NET_ACTIVE_WINDOW", "_NET_WM_NAME", "UTF8_STRING", "_NET_WM_PID", "_NET_WM_ICON", "WM_CHANGE_STATE", "_LUMEN_FERMER"] { a.insert(n, c.intern_atom(false, n.as_bytes()).map_err(e)?.reply().map_err(e)?.atom); }
            Ok(Self { c, root, a })
        }
        fn liste(&self, p: &str) -> Vec<u32> { self.c.get_property(false, self.root, self.a[p], AtomEnum::WINDOW, 0, 4096).ok().and_then(|r| r.reply().ok()).and_then(|r| r.value32().map(|v| v.collect())).unwrap_or_default() }
        fn active(&self) -> u32 { self.liste("_NET_ACTIVE_WINDOW").first().copied().unwrap_or(0) }
        /// Programme à qui appartient une fenêtre, d'après le serveur X lui-même.
        fn pid(&self, w: Window) -> Option<u32> {
            let s = res::ClientIdSpec { client: w, mask: res::ClientIdMask::LOCAL_CLIENT_PID };
            self.c.res_query_client_ids(&[s]).ok()?.reply().ok()?.ids.first()?.value.first().copied()
        }
        fn titre(&self, w: Window, t: &str) { let _ = self.c.change_property8(PropMode::REPLACE, w, self.a["_NET_WM_NAME"], self.a["UTF8_STRING"], t.as_bytes()); let _ = self.c.flush(); }
        fn dire(&self, w: Window, quoi: &str, d: [u32; 5]) { let _ = self.c.send_event(false, self.root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, ClientMessageEvent::new(32, w, self.a[quoi], d)); let _ = self.c.flush(); }
        /// Attend que le serveur ait tout reçu : à faire avant de s'arrêter.
        fn attendre(&self) { let _ = self.c.sync(); }
        /// Le gestionnaire de fenêtres ne lit le nom du programme qu'à l'apparition : la fenêtre est retirée puis remise.
        fn nommer(&self, w: Window, cle: &str, titre: &str, icone: &[u32]) -> R<()> {
            self.c.unmap_window(w).map_err(e)?;
            self.c.send_event(false, self.root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, UnmapNotifyEvent { response_type: UNMAP_NOTIFY_EVENT, sequence: 0, event: self.root, window: w, from_configure: false }).map_err(e)?;
            self.c.flush().map_err(e)?;
            let fin = Instant::now() + Duration::from_secs(2);
            while Instant::now() < fin && self.liste("_NET_CLIENT_LIST").contains(&w) { std::thread::sleep(Duration::from_millis(15)); }
            self.c.change_property8(PropMode::REPLACE, w, AtomEnum::WM_CLASS, AtomEnum::STRING, format!("lumen-protege\0{cle}\0").as_bytes()).map_err(e)?;
            self.c.change_property32(PropMode::REPLACE, w, self.a["_NET_WM_PID"], AtomEnum::CARDINAL, &[std::process::id()]).map_err(e)?;
            if !icone.is_empty() { self.c.change_property32(PropMode::REPLACE, w, self.a["_NET_WM_ICON"], AtomEnum::CARDINAL, icone).map_err(e)?; }
            self.titre(w, titre);
            self.c.change_window_attributes(w, &ChangeWindowAttributesAux::new().event_mask(EventMask::STRUCTURE_NOTIFY | EventMask::FOCUS_CHANGE)).map_err(e)?;
            self.c.map_window(w).map_err(e)?.check().map_err(e)
        }
        /// Réserve les touches « coller » dans cette fenêtre : chacune attend que le presse-papiers soit passé, puis suit son chemin.
        fn touches(&self, w: Window) -> R<()> {
            let s = self.c.setup();
            let m = self.c.get_keyboard_mapping(s.min_keycode, s.max_keycode - s.min_keycode + 1).map_err(e)?.reply().map_err(e)?;
            self.c.ungrab_key(0u8, w, ModMask::ANY).map_err(e)?;
            for (i, k) in m.keysyms.chunks(m.keysyms_per_keycode.max(1) as usize).enumerate() {
                let code = s.min_keycode + i as u8;
                let l: &[ModMask] = if k.first() == Some(&0x76) { &[ModMask::CONTROL, ModMask::from(5u16)] } else if k.first() == Some(&0xff63) { &[ModMask::SHIFT] } else { continue };
                for v in l { for verr in [0u16, 2, 16, 18] { self.c.grab_key(true, w, ModMask::from(u16::from(*v) | verr), code, GrabMode::ASYNC, GrabMode::SYNC).map_err(e)?.check().map_err(e)?; } }
            }
            Ok(())
        }
    }

    /// Icône de l'appli, pour la barre de titre : largeur, hauteur, puis pixels ARVB.
    fn icone(nom: &str) -> Vec<u32> {
        let Some(p) = crate::apps_cmd::fichier_icone(&crate::apps_cmd::dossiers_icones(), nom).and_then(|f| gtk::gdk_pixbuf::Pixbuf::from_file_at_size(f, 48, 48).ok()) else { return vec![] };
        let (w, h, r, n) = (p.width() as usize, p.height() as usize, p.rowstride() as usize, p.n_channels() as usize);
        let o = p.read_pixel_bytes();
        let mut v = vec![w as u32, h as u32];
        for y in 0..h { for x in 0..w { let q = &o[y * r + x * n..]; v.push((if n == 4 { q[3] as u32 } else { 255 }) << 24 | (q[0] as u32) << 16 | (q[1] as u32) << 8 | q[2] as u32); } }
        v
    }

    struct Fin(PathBuf, Vec<Child>);
    impl Drop for Fin { fn drop(&mut self) { for c in &mut self.1 { let _ = c.kill(); let _ = c.wait(); } let _ = std::fs::remove_dir_all(&self.0); } }

    pub fn surveiller(d: &Demande) -> R<()> {
        let m = manque();
        if !m.is_empty() { return Err(format!("Il manque à l’ordinateur de quoi protéger cette appli ({}). Elle n’a pas été ouverte.", m.join(", "))); }
        let home = PathBuf::from(std::env::var_os("HOME").ok_or("aucun dossier personnel")?);
        let session = PathBuf::from(std::env::var_os("XDG_RUNTIME_DIR").ok_or("aucune session")?);
        // SAFETY : getuid n'échoue jamais.
        let uid = unsafe { libc::getuid() };
        let nom_dossier = propre(&d.cle);
        let (nom, ico) = crate::apps_cmd::nom_et_icone(&d.cle).unwrap_or((d.cle.clone(), String::new()));
        let base = d.base.join(&nom_dossier);
        let rt = session.join("lumen-protegees").join(&nom_dossier);
        dossier(rt.parent().unwrap_or(&rt))?;

        // Une seule surveillance par appli : un nouveau clic montre la fenêtre déjà ouverte.
        use std::os::fd::AsRawFd;
        let verrou = std::fs::File::create(rt.with_file_name(format!("{nom_dossier}.verrou"))).map_err(e)?;
        // SAFETY : descripteur ouvert ci-dessus.
        if unsafe { libc::flock(verrou.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
            let b = Bureau::ouvrir()?;
            if let Some(w) = std::fs::read_to_string(rt.join("fenetre")).ok().and_then(|s| s.trim().parse::<u32>().ok()) { b.dire(w, "_NET_ACTIVE_WINDOW", [2, 0, 0, 0, 0]); b.attendre(); }
            if cites(&d.run, &home).1.is_empty() && !d.run.iter().any(|a| a.contains("://")) { return Ok(()); }
            return Err(format!("« {nom} » est déjà ouverte : fermez-la d’abord pour lui donner un autre fichier."));
        }
        fermer_la_porte()?;

        if rt.exists() { std::fs::remove_dir_all(&rt).map_err(e)?; }
        let l = Lieux {
            maison: base.join("maison"), tmp: base.join("tmp"), uid, session: session.clone(), dedans: rt.clone(),
            telechargements: gtk::glib::user_special_dir(gtk::glib::UserDirectory::Downloads).filter(|p| *p != home && p.starts_with(&home)).unwrap_or_else(|| home.join("Téléchargements")),
            recus: PathBuf::new(), home: home.clone(),
        };
        let l = Lieux { recus: l.telechargements.join(propre(&nom)), ..l };
        if l.tmp.symlink_metadata().is_ok() { std::fs::remove_dir_all(&l.tmp).map_err(e)?; }
        for p in [&rt, &rt.join("conf"), &l.maison, &l.tmp, &l.tmp.join(".X11-unix")] { dossier(p)?; }
        let _ = std::fs::create_dir_all(&l.recus);
        let mut fin = Fin(rt.clone(), vec![]);

        // Messagerie entre programmes : la sienne, vide. Celle de la session lancerait des programmes hors de la protection.
        std::fs::write(rt.join("conf/bus.conf"), messagerie(&rt.join("bus"))).map_err(e)?;
        fin.1.push(lie(Command::new("dbus-daemon").arg(format!("--config-file={}", rt.join("conf/bus.conf").display())).args(["--nofork", "--nopidfile"]).stdin(Stdio::null())).spawn().map_err(e)?);
        {
            let (bus, n) = (rt.join("bus"), nom.clone());
            std::thread::spawn(move || tauri::async_runtime::block_on(async move { if let Err(x) = relais::tenir(&bus, n).await { eprintln!("notifications de la fenêtre protégée : {x}"); } }));
        }

        let xs = std::env::var_os("LUMEN_DOSSIER").and_then(|p| std::fs::read_to_string(Path::new(&p).join("xsettings.conf")).ok()).unwrap_or_default();
        let mut env: Vec<(String, String)> = std::env::vars().filter(|(n, _)| ["PATH", "USER", "LOGNAME", "SHELL", "TZ", "LANG", "LANGUAGE", "XDG_DATA_DIRS"].contains(&n.as_str()) || n.starts_with("LC_")).collect();
        if let Some(t) = reglage(&xs, "Net/ThemeName") { env.push(("GTK_THEME".into(), t)); }
        // Affichage direct quand l'appli le permet : net aussi quand l'affichage est agrandi.
        for (n, v) in [("ELECTRON_OZONE_PLATFORM_HINT", "auto"), ("MOZ_ENABLE_WAYLAND", "1")] { env.push((n.into(), v.into())); }
        let cams: Vec<String> = std::fs::read_dir("/dev").into_iter().flatten().flatten().filter(|x| { let n = x.file_name(); let n = n.to_string_lossy(); n.starts_with("video") || n.starts_with("media") }).map(|x| x.path().to_string_lossy().into_owned()).collect();
        let liens: Vec<(String, String)> = ["/bin", "/sbin", "/lib", "/lib64"].iter().filter_map(|p| Some((std::fs::read_link(p).ok()?.to_string_lossy().into_owned(), p.to_string()))).collect();
        let (conf, note) = (rt.join("conf"), rt.join("fin"));
        std::fs::write(conf.join("rc.xml"), RC).map_err(e)?;
        std::fs::write(conf.join("lancer.sh"), script(&enfermer(d, &l, &env, &cams, &liens), &d.run, &note)).map_err(e)?;

        let mut ecran = Command::new("labwc");
        ecran.arg("-C").arg(&conf).arg("-S").arg(format!("sh {}", citer(&conf.join("lancer.sh").to_string_lossy())))
            .env("XDG_RUNTIME_DIR", &rt).env("WLR_BACKENDS", "x11").env_remove("WAYLAND_DISPLAY").env("XCURSOR_THEME", "Adwaita").stdin(Stdio::null());
        // Sans carte graphique, comme pour l'interface de Lumen : le dessin par le processeur est plus sûr.
        if !std::fs::read_dir("/dev/dri").is_ok_and(|r| r.flatten().any(|x| x.file_name().to_string_lossy().starts_with("renderD"))) { ecran.env("WLR_RENDERER", "pixman"); }
        if let Ok(o) = crate::ctl_cmd::run_for("setxkbmap", &["-query"], 3) { for (n, v) in clavier(&String::from_utf8_lossy(&o.stdout)) { ecran.env(n, v); } }
        let b = Arc::new(Bureau::ouvrir()?);
        let t0 = Instant::now();
        fin.1.push(lie(&mut ecran).spawn().map_err(|x| format!("L’écran à part ne s’ouvre pas ({x})."))?);
        let pid = fin.1[1].id();

        let mut w = 0;
        while w == 0 {
            if fin.1[1].try_wait().map_err(e)?.is_some() || t0.elapsed() > Duration::from_secs(20) { return Err(format!("« {nom} » n’a pas pu s’ouvrir en fenêtre protégée.")); }
            std::thread::sleep(Duration::from_millis(40));
            w = b.liste("_NET_CLIENT_LIST").into_iter().find(|&w| b.pid(w) == Some(pid)).unwrap_or(0);
        }
        b.nommer(w, &d.cle, &nom, &icone(&ico))?;
        b.touches(w)?;
        std::fs::write(rt.join("fenetre"), w.to_string()).map_err(e)?;
        let zoom = reglage(&xs, "Xft/DPI").and_then(|v| v.parse::<f64>().ok()).map_or(1.0, |v| v / 98304.0);
        if zoom > 1.01 { let _ = Command::new("wlr-randr").args(["--output", "X11-1", "--scale", &format!("{zoom:.2}")]).env("XDG_RUNTIME_DIR", &rt).env("WAYLAND_DISPLAY", "wayland-0").stdout(Stdio::null()).status(); }

        // Titre de la fenêtre, et réduction demandée par le bouton de l'appli elle-même.
        let tops = wl::Partage::default();
        let (b2, n2) = (b.clone(), nom.clone());
        let titre = Mutex::new(String::new());
        let _wl = wl::suivre(&rt.join("wayland-0"), tops.clone(), move |l| {
            let t = l.iter().find(|u| u.active).or(l.first()).map(|u| u.titre.clone()).filter(|t| !t.is_empty()).unwrap_or_else(|| n2.clone());
            let mut g = titre.lock().unwrap();
            if *g != t { b2.titre(w, &t); *g = t; }
            if !l.is_empty() && l.iter().all(|u| u.reduite) { b2.dire(w, "WM_CHANGE_STATE", [3, 0, 0, 0, 0]); }
        })?;

        let presse = Arc::new(Presse { rt: rt.clone(), dernier: Mutex::new(vec![]) });
        let mut guet = presse.wl("wl-paste");
        let mut guet = lie(guet.args(["--watch", "echo", "x"]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null())).spawn().map_err(e)?;
        if let Some(mut s) = guet.stdout.take() {
            let (p, b) = (presse.clone(), b.clone());
            std::thread::spawn(move || { let mut o = [0u8; 256]; while s.read(&mut o).is_ok_and(|n| n > 0) { if b.active() == w { p.sortir(); } } });
        }
        fin.1.push(guet);

        // L'écran à part s'arrête quand l'appli se termine : la boucle ci-dessous s'en aperçoit par la disparition de sa fenêtre.
        let mort = Arc::new(AtomicBool::new(false));
        let attente = Arc::new(AtomicU32::new(0));
        while !mort.load(SeqCst) {
            let Ok(ev) = b.c.wait_for_event() else { break }; // session fermée
            match ev {
                Event::DestroyNotify(x) if x.window == w => mort.store(true, SeqCst),
                Event::KeyPress(_) => { presse.entrer(); b.c.allow_events(Allow::REPLAY_KEYBOARD, x11rb::CURRENT_TIME).map_err(e)?; b.c.flush().map_err(e)?; }
                Event::KeyRelease(_) => { b.c.allow_events(Allow::ASYNC_KEYBOARD, x11rb::CURRENT_TIME).map_err(e)?; b.c.flush().map_err(e)?; }
                Event::MappingNotify(_) => { let _ = b.touches(w); }
                Event::FocusIn(_) => { wl::relever(&tops); let _ = _wl.flush(); }
                Event::ClientMessage(x) if x.window == w && x.type_ == b.a["_LUMEN_FERMER"] => {
                    // Rien à qui le demander, ou appli qui ne répond plus après trois demandes : l'écran à part s'arrête.
                    if !wl::fermer(&tops) || attente.fetch_add(1, SeqCst) > 60 { break; }
                    let _ = _wl.flush();
                }
                _ => {}
            }
        }
        let code = std::fs::read_to_string(&note).unwrap_or_default();
        if t0.elapsed() < Duration::from_secs(8) && !["", "0"].contains(&code.trim()) { return Err(format!("« {nom} » s’est arrêtée aussitôt. Si cela se répète, coupez sa fenêtre protégée dans Confidentialité.")); }
        Ok(())
    }

    #[cfg(test)]
    pub(super) fn porte(n: &str) -> bool { sans_cle(n) }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(l: &[&str]) -> Vec<String> { l.iter().map(|x| x.to_string()).collect() }
    fn lieux() -> Lieux { Lieux { home: "/home/a".into(), maison: "/d/maison".into(), tmp: "/d/tmp".into(), recus: "/home/a/Téléchargements/Jeu".into(), telechargements: "/home/a/Téléchargements".into(), session: "/run/user/1000".into(), dedans: "/run/user/1000/lumen-protegees/jeu".into(), uid: 1000 } }

    #[test]
    fn ce_que_la_commande_montre() {
        let h = Path::new("/home/a");
        let c = |l: &[&str]| { let (p, f) = cites(&s(l), h); (p.iter().map(|x| x.display().to_string()).collect::<Vec<_>>().join(" "), f.iter().map(|x| x.display().to_string()).collect::<Vec<_>>().join(" ")) };
        assert_eq!(c(&["gimp", "/home/a/Images/a b.png", "-x", "/usr/share/z"]), (String::new(), "/home/a/Images/a b.png".into()));
        assert_eq!(c(&["env", "APPDIR=/home/a/.local/x/app", "/home/a/.local/x/app/AppRun", "file:///home/a/n%20m.txt"]), ("/home/a/.local/x/app".into(), "/home/a/n m.txt".into()));
        // Jamais le dossier personnel, ni un de ses grands dossiers, à cause d'un programme posé là.
        assert_eq!(c(&["/home/a/prog", "/home/a"]).0, "/home/a/prog"); assert_eq!(c(&["/home/a/prog", "/home/a"]).1, "");
        assert_eq!(c(&["/home/a/Documents/prog", "/home/a/../b"]), ("/home/a/Documents/prog".into(), String::new()));
        assert_eq!(c(&["env", "APPDIR=/home/a", "x"]).0, "");
        assert_eq!(c(&["x", "https://a.fr/b", "/", "/home"]).1, "");
    }
    #[test]
    fn rien_du_reste_n_est_visible() {
        let d = Demande { cle: "jeu".into(), dossiers: vec!["/home/a/Musique".into(), "/home/a".into(), "/home".into()], internet: true, camera: false, run: s(&["/opt/jeu/jeu"]), ..Default::default() };
        let v = enfermer(&d, &lieux(), &[("LANG".into(), "fr".into())], &["/dev/video0".into()], &[("usr/bin".into(), "/bin".into())]).join(" ");
        assert!(v.starts_with("bwrap ") && v.contains("--unshare-pid") && v.contains("--clearenv") && v.contains("--bind /d/maison /home/a ") && v.contains("--bind-try /home/a/Musique /home/a/Musique"));
        for x in ["--bind-try /home/a /home/a", "--bind-try /home /home", "/dev/video0", "--bind / /", "--bind-try /run/user/1000/bus", "/run/user/1000/bus /run", ".Xauthority", "pipewire-0", "--unshare-net", " /run /run"] { assert!(!v.contains(x), "{x}"); }
        // Le dossier de l'appli remplace le vrai avant que les dossiers permis n'y soient posés.
        assert!(v.find("/d/maison").unwrap() < v.find("/home/a/Musique").unwrap());
        let v = enfermer(&Demande { internet: false, camera: true, ..d }, &lieux(), &[], &["/dev/video0".into()], &[]).join(" ");
        assert!(v.contains("--unshare-net") && v.contains("--dev-bind-try /dev/video0"));
        assert_ne!(v.split(' ').next_back(), Some("--"));
    }
    #[test]
    fn messagerie_sans_service() { let c = messagerie(Path::new("/r/a&b/bus")); assert!(c.contains("unix:path=/r/a&amp;b/bus<") && !c.contains("service")); }
    #[test]
    fn script_sans_surprise() {
        let t = script(&s(&["bwrap", "a b"]), &s(&["jeu", "l'été; rm $HOME"]), Path::new("/r/fin"));
        assert!(t.contains("'bwrap' 'a b' --ro-bind") && t.contains(r"-- 'jeu' 'l'\''été; rm $HOME'") && t.contains("> '/r/fin'"));
    }
    #[test]
    fn noms_et_genres() {
        assert_eq!(propre("../../etc"), "_.._etc"); assert_eq!(propre(" .. "), "appli"); assert_eq!(propre("Jeu d'été"), "Jeu d_été");
        assert!(possible(&s(&["gimp", "wine.png"])) && possible(&s(&["env", "APPDIR=/x", "/x/AppRun"])));
        assert!(!possible(&s(&["/usr/bin/flatpak", "run", "x"])) && !possible(&s(&["env", "WINEPREFIX=/x", "wine", "a.exe"])) && !possible(&[]));
    }
    #[test]
    fn presse_papiers_et_reglages() {
        assert_eq!(forme("TARGETS\nUTF8_STRING\n", false), Some(Forme::Texte)); assert_eq!(forme("image/png", true), Some(Forme::Png));
        assert_eq!(forme("text/plain\ntext/uri-list", false), None);
        assert_eq!(forme("text/plain\nx-kde-passwordManagerHint", true), None); assert_eq!(forme("text/plain\nx-kde-passwordManagerHint", false), Some(Forme::Texte));
        assert_eq!(clavier("rules:      evdev\nlayout:     fr\nvariant:    oss\nautre: x")[1], ("XKB_DEFAULT_LAYOUT".into(), "fr".into()));
        assert_eq!(reglage("Net/ThemeName \"Lumen-x\"\nXft/DPI 196608\n", "Xft/DPI").as_deref(), Some("196608"));
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn affichage_absent_n_est_pas_ouvert() { assert!(!x::porte("9999")); }
}
