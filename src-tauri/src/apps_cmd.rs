//! Lanceur : liste les applications installées sur l'ordinateur et les démarre.
//! L'interface ne donne que la clé d'une appli (nom de son fichier .desktop) : elle ne peut lancer que ce qui a
//! été trouvé ici. Cette clé ne change pas d'une fois à l'autre : c'est elle que gardent la barre et le bureau.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

#[derive(Clone)]
struct Found {
    /// Linux : nom du fichier .desktop, sans l'extension. macOS et Windows : chemin.
    cle: String,
    name: String,
    /// Linux : ligne de commande déjà découpée. macOS et Windows : chemin à ouvrir.
    run: Vec<String>,
    /// Icône : nom dans le thème, ou chemin.
    icon: String,
    /// Nom que l'appli dit donner à ses fenêtres (StartupWMClass).
    wm: String,
    /// Une autre appli du même nom est déjà dans la liste.
    double: bool,
    /// Fichier .desktop.
    fichier: PathBuf,
}

#[derive(Default)]
pub struct AppsState(Mutex<Vec<Found>>);

#[derive(Serialize)]
pub struct InstalledApp {
    pub cle: String,
    pub name: String,
    /// StartupWMClass, ou vide.
    pub wm: String,
    /// Programme lancé, sans son chemin : sert à reconnaître ses fenêtres quand `wm` manque.
    pub prog: String,
    /// Porte le même nom qu'une autre : absente du menu, mais reste utilisable si elle est épinglée.
    pub double: bool,
    /// Peut s'ouvrir en fenêtre protégée.
    pub protegeable: bool,
}

/// Découpe la ligne Exec d'un fichier .desktop et retire les codes de champ (%f, %U…).
pub fn split_exec(exec: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let (mut quoted, mut any) = (false, false);
    let mut chars = exec.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => { quoted = !quoted; any = true; }
            // Échappement « \x » dans et hors des guillemets (les raccourcis des programmes .exe en ont).
            '\\' => { if let Some(n) = chars.next() { cur.push(n); any = true; } }
            c if c.is_whitespace() && !quoted => {
                if any || !cur.is_empty() { out.push(std::mem::take(&mut cur)); }
                any = false;
            }
            '%' => match chars.next() {
                Some('%') => cur.push('%'),
                Some(_) | None => {}
            },
            c => cur.push(c),
        }
    }
    if any || !cur.is_empty() { out.push(cur); }
    out.into_iter().filter(|s| !s.is_empty()).collect()
}

/// Programme présent : chemin absolu existant, ou nom trouvé dans le PATH.
fn program_exists(p: &str) -> bool {
    let path = Path::new(p);
    if path.is_absolute() { return path.is_file(); }
    std::env::var_os("PATH").is_some_and(|v| std::env::split_paths(&v).any(|d| d.join(p).is_file()))
}

/// Échappements des valeurs d'un fichier .desktop : \s, \n, \t, \r et \\.
pub fn unescape_value(v: &str) -> String {
    let mut out = String::with_capacity(v.len());
    let mut it = v.chars();
    while let Some(c) = it.next() {
        if c != '\\' { out.push(c); continue; }
        match it.next() {
            Some('s') => out.push(' '),
            Some('n') => out.push('\n'),
            Some('t') => out.push('\t'),
            Some('r') => out.push('\r'),
            Some('\\') => out.push('\\'),
            Some(o) => { out.push('\\'); out.push(o); }
            None => out.push('\\'),
        }
    }
    out
}

/// Ce que dit un fichier .desktop.
#[derive(Debug, PartialEq, Default)]
pub struct Entree {
    pub name: String,
    pub run: Vec<String>,
    pub icon: String,
    pub wm: String,
}

/// Nom du programme lancé, sans chemin ni extension .exe / .lnk. Les lanceurs (env, wine, flatpak…) sont passés :
/// seul compte le programme qui ouvre la fenêtre. Vide si on ne sait pas.
pub fn programme(run: &[String]) -> String {
    let base = |s: &str| {
        let s = s.rsplit(['/', '\\']).next().unwrap_or(s).to_lowercase();
        s.strip_suffix(".exe").or_else(|| s.strip_suffix(".lnk")).unwrap_or(&s).to_string()
    };
    let mut it = run.iter().skip_while(|a| *a == "env" || a.ends_with("/env") || (a.contains('=') && !a.starts_with('-') && !a.starts_with('/')));
    let Some(p) = it.next().map(|p| base(p)) else { return String::new() };
    match p.as_str() {
        "flatpak" => run.iter().find_map(|a| a.strip_prefix("--command=")).map(base).unwrap_or_default(),
        "wine" | "wine64" | "wine-stable" => it.filter(|a| !a.starts_with('/') || a.to_lowercase().ends_with(".lnk") || a.to_lowercase().ends_with(".exe"))
            .map(|a| base(a)).filter(|a| a != "start").last().unwrap_or_default(),
        "sh" | "bash" | "python" | "python3" | "perl" | "java" | "snap" | "gapplication" | "xdg-open" | "pkexec" | "sudo" | "apprun" => String::new(),
        _ => p,
    }
}

/// Lit la section [Desktop Entry] : nom (en français si fourni), commande, icône ; None si l'entrée ne doit pas apparaître.
pub fn parse_desktop(text: &str) -> Option<Entree> {
    let (mut icon, mut wm) = (String::new(), String::new());
    let (mut in_entry, mut name, mut name_fr, mut exec, mut try_exec) = (false, None, None, None, None);
    let mut app = false;
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('[') { in_entry = line == "[Desktop Entry]"; continue; }
        if !in_entry { continue; }
        let Some((k, v)) = line.split_once('=') else { continue };
        let (k, v) = (k.trim(), v.trim());
        match k {
            "Type" => app = v == "Application",
            "Name" => name = Some(v.to_string()),
            "Name[fr]" | "Name[fr_FR]" => name_fr = Some(v.to_string()),
            "Exec" => exec = Some(unescape_value(v)),
            "TryExec" => try_exec = Some(unescape_value(v)),
            "Icon" => icon = unescape_value(v),
            "StartupWMClass" => wm = unescape_value(v),
            "NoDisplay" | "Hidden" | "Terminal" if v.eq_ignore_ascii_case("true") => return None,
            _ => {}
        }
    }
    let run = split_exec(&exec?);
    if !app || run.is_empty() { return None; }
    // TryExec : l'entrée disparaît quand le programme indiqué n'est plus installé.
    if let Some(t) = try_exec { if !program_exists(&t) { return None; } }
    Some(Entree { name: name_fr.or(name)?, run, icon, wm })
}

pub(crate) fn linux_dirs() -> Vec<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let mut v = Vec::new();
    match std::env::var_os("XDG_DATA_HOME") {
        Some(d) => v.push(PathBuf::from(d).join("applications")),
        None => if let Some(h) = &home { v.push(h.join(".local/share/applications")); },
    }
    if let Some(h) = &home { v.push(h.join(".local/share/flatpak/exports/share/applications")); }
    let sys = std::env::var("XDG_DATA_DIRS").unwrap_or_else(|_| "/usr/local/share:/usr/share".into());
    v.extend(sys.split(':').filter(|s| !s.is_empty()).map(|d| Path::new(d).join("applications")));
    v.push("/var/lib/flatpak/exports/share/applications".into());
    v.push("/var/lib/snapd/desktop/applications".into());
    v
}

/// Parcourt un dossier d'applications et ses sous-dossiers (les programmes .exe installés rangent
/// leurs raccourcis dans applications/wine/Programs/…). L'identifiant d'un raccourci est son chemin
/// relatif, « / » remplacé par « - », comme le prévoit la norme freedesktop.
fn scan_dir(dir: &Path, id: &str, depth: u32, seen: &mut std::collections::HashSet<String>, out: &mut Vec<Found>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') { continue; }
        let full = if id.is_empty() { name.clone() } else { format!("{id}-{name}") };
        if p.is_dir() {
            if depth > 0 { scan_dir(&p, &full, depth - 1, seen, out); }
            continue;
        }
        if p.extension().and_then(|x| x.to_str()) != Some("desktop") { continue; }
        // Le même identifiant dans un dossier plus prioritaire masque les suivants.
        if !seen.insert(full.clone()) { continue; }
        if let Some(Entree { name, run, icon, wm }) = std::fs::read_to_string(&p).ok().as_deref().and_then(parse_desktop) {
            // Les programmes .exe ajoutent souvent un raccourci de désinstallation : il reste dans Paramètres.
            let low = name.to_lowercase();
            if !id.is_empty() && (low.contains("uninstall") || low.contains("désinstaller")) { continue; }
            out.push(Found { cle: full.trim_end_matches(".desktop").to_string(), name, run, icon, wm, double: false, fichier: p.clone() });
        }
    }
}

fn scan_linux() -> Vec<Found> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for d in linux_dirs() { scan_dir(&d, "", 4, &mut seen, &mut out); }
    out
}

fn scan_bundles(dirs: &[PathBuf], ext: &str, depth: u32, out: &mut Vec<Found>) {
    for d in dirs {
        let Ok(rd) = std::fs::read_dir(d) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            let name = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            if name.starts_with('.') { continue; }
            if p.extension().and_then(|x| x.to_str()).is_some_and(|x| x.eq_ignore_ascii_case(ext)) {
                let low = name.to_lowercase();
                if low.contains("uninstall") || low.contains("désinstaller") { continue; }
                let c = p.to_string_lossy().into_owned();
                out.push(Found { cle: c.clone(), name, run: vec![c], icon: String::new(), wm: String::new(), double: false, fichier: p.clone() });
            } else if depth > 0 && p.is_dir() {
                scan_bundles(&[p], ext, depth - 1, out);
            }
        }
    }
}

fn scan() -> Vec<Found> {
    let mut v = if cfg!(target_os = "macos") {
        let mut v = Vec::new();
        let mut dirs: Vec<PathBuf> = vec!["/Applications".into(), "/System/Applications".into()];
        if let Some(h) = std::env::var_os("HOME") { dirs.push(Path::new(&h).join("Applications")); }
        scan_bundles(&dirs, "app", 1, &mut v);
        v
    } else if cfg!(windows) {
        let mut v = Vec::new();
        let dirs: Vec<PathBuf> = ["ProgramData", "APPDATA"]
            .iter()
            .filter_map(|k| std::env::var_os(k))
            .map(|b| Path::new(&b).join("Microsoft").join("Windows").join("Start Menu").join("Programs"))
            .collect();
        scan_bundles(&dirs, "lnk", 3, &mut v);
        v
    } else {
        scan_linux()
    };
    v.sort_by_key(|f| f.name.to_lowercase());
    for i in 1..v.len() { v[i].double = v[i].name.to_lowercase() == v[i - 1].name.to_lowercase(); }
    v
}

// ---------------------------------------------------------------- icônes

/// Au-delà, l'image est refusée : elle voyage en texte jusqu'à l'interface.
const ICONE_MAX: u64 = 400_000;

/// Dossiers où les applis rangent leurs icônes.
pub(crate) fn dossiers_icones() -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = linux_dirs().iter().filter_map(|d| d.parent().map(|p| p.join("icons"))).collect();
    if let Some(h) = std::env::var_os("HOME") { v.push(Path::new(&h).join(".icons")); }
    v
}

/// Note d'un dossier de taille (« 48x48 », « 128 », « scalable ») : la plus petite est la meilleure. On vise 96 points,
/// nets aussi sur le bureau en grandes icônes. None : dossier sans intérêt (icônes d'une seule couleur, écrans doublés).
fn note_taille(d: &str) -> Option<u32> {
    if d == "scalable" { return Some(40); }
    let n: u32 = d.split('x').next()?.parse().ok()?;
    if d.contains('@') || n < 16 { return None; }
    Some(if n >= 96 { (n - 96) / 4 } else { 50 + (96 - n) * 4 })
}

/// Cherche une icône par son nom dans les thèmes : hicolor d'abord, où chaque appli dépose la sienne.
fn chercher_icone(bases: &[PathBuf], nom: &str) -> Option<PathBuf> {
    let mut mieux: Option<(u32, PathBuf)> = None;
    for theme in ["hicolor", "Adwaita", "gnome", "Papirus", "breeze"] {
        for b in bases {
            let Ok(rd) = std::fs::read_dir(b.join(theme)) else { continue };
            for e in rd.flatten() {
                let Some(note) = e.file_name().to_str().and_then(note_taille) else { continue };
                if mieux.as_ref().is_some_and(|m| m.0 <= note) { continue; }
                for sous in ["apps", "legacy"] {
                    for ext in ["png", "svg"] {
                        let f = e.path().join(sous).join(format!("{nom}.{ext}"));
                        if f.is_file() && mieux.as_ref().is_none_or(|m| m.0 > note) { mieux = Some((note, f)); }
                    }
                }
            }
        }
        if mieux.is_some() { break; }
    }
    mieux.map(|m| m.1).or_else(|| bases.iter().filter_map(|b| b.parent()).flat_map(|p| [p.join("pixmaps"), p.join("icons")])
        .flat_map(|d| [d.join(format!("{nom}.png")), d.join(format!("{nom}.svg"))]).find(|f| f.is_file()))
}

/// Fichier de l'icône d'une appli : chemin complet, ou nom à chercher dans les thèmes.
pub(crate) fn fichier_icone(bases: &[PathBuf], icon: &str) -> Option<PathBuf> {
    if icon.is_empty() { return None; }
    if icon.starts_with('/') { return Some(PathBuf::from(icon)); }
    if icon.contains('/') { return None; }
    let nom = [".png", ".svg", ".xpm"].iter().find_map(|x| icon.strip_suffix(x)).unwrap_or(icon);
    chercher_icone(bases, nom)
}

/// Image prête pour l'interface. Le contenu décide du type, pas l'extension ; tout autre format est refusé.
pub(crate) fn image_url(f: &Path) -> Option<String> {
    use base64::Engine;
    let m = std::fs::metadata(f).ok()?;
    if !m.is_file() || m.len() > ICONE_MAX { return None; }
    let d = std::fs::read(f).ok()?;
    let debut = String::from_utf8_lossy(&d[..d.len().min(1024)]).into_owned();
    let mime = if d.starts_with(b"\x89PNG") { "image/png" } else if d.starts_with(&[0xff, 0xd8, 0xff]) { "image/jpeg" } else if debut.contains("<svg") { "image/svg+xml" } else { return None };
    Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&d)))
}

/// Icône désignée par son nom dans les thèmes. Jamais un chemin : ce nom vient d'une autre appli.
pub(crate) fn icone_nommee(nom: &str) -> Option<String> {
    if nom.contains('/') { return None; }
    image_url(&fichier_icone(&dossiers_icones(), nom)?)
}

/// Icônes des applis demandées ; celles qu'on ne trouve pas sont absentes de la réponse.
#[tauri::command(async)]
pub fn app_icons(state: tauri::State<AppsState>, cles: Vec<String>) -> std::collections::HashMap<String, String> {
    let l: Vec<(String, String)> = trouvees(&state).into_iter().filter(|f| cles.contains(&f.cle)).map(|f| (f.cle, f.icon)).collect();
    let bases = dossiers_icones();
    l.into_iter().filter_map(|(c, i)| Some((c, image_url(&fichier_icone(&bases, &i)?)?))).collect()
}

/// Applis déjà trouvées ; les cherche si l'interface ne l'a pas encore demandé.
fn trouvees(state: &AppsState) -> Vec<Found> {
    let l = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if !l.is_empty() { return l; }
    let l = scan();
    *state.0.lock().unwrap_or_else(|e| e.into_inner()) = l.clone();
    l
}

#[tauri::command(async)]
pub fn list_apps(state: tauri::State<AppsState>) -> Vec<InstalledApp> {
    let found = scan();
    let list = found.iter().map(|f| InstalledApp { cle: f.cle.clone(), name: f.name.clone(), wm: f.wm.clone(), prog: programme(&f.run), double: f.double, protegeable: cfg!(target_os = "linux") && crate::protege::possible(&f.run) }).collect();
    *state.0.lock().unwrap_or_else(|e| e.into_inner()) = found;
    list
}

/// Nom et icône d'une appli, sans la liste de l'interface (surveillance d'une fenêtre protégée).
pub(crate) fn nom_et_icone(cle: &str) -> Option<(String, String)> { scan().into_iter().find(|f| f.cle == cle).map(|f| (f.name, f.icon)) }
/// L'appli peut-elle s'ouvrir en fenêtre protégée ?
pub(crate) fn protegeable(state: &AppsState, cle: &str) -> bool { trouvees(state).iter().any(|f| f.cle == cle && crate::protege::possible(&f.run)) }

/// Nom et fichier de lancement d'une appli de la liste.
pub(crate) fn fichier(state: &AppsState, cle: &str) -> Option<(String, PathBuf)> { trouvees(state).into_iter().find(|f| f.cle == cle).map(|f| (f.name, f.fichier)) }

#[tauri::command]
pub fn launch_app(state: tauri::State<AppsState>, cle: String) -> Result<(), String> {
    // Installée à l'instant : la liste est relue avant de dire qu'elle n'existe pas.
    let f = trouvees(&state).into_iter().chain(std::iter::once_with(scan).flatten()).find(|f| f.cle == cle).ok_or("application introuvable")?;
    let cmd = if cfg!(target_os = "macos") {
        let mut c = Command::new("open");
        c.arg(&f.run[0]);
        c
    } else if cfg!(windows) {
        let mut c = Command::new("explorer");
        c.arg(&f.run[0]);
        c
    } else {
        crate::confid::commande(&f.cle, &f.run)
    };
    demarrer(cmd).map_err(|e| format!("{} : {e}", f.name))
}

/// Lance un programme dans le dossier personnel, sans l'attendre ; fini, il ne reste pas dans la liste des processus.
fn demarrer(mut cmd: Command) -> Result<(), String> {
    if let Some(h) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) { cmd.current_dir(h); }
    crate::exe_cmd::spawn(cmd)
}

// ---------------------------------------------------------------- Démarrage de la session

/// Appli qui a demandé elle-même à s'ouvrir avec la session (Discord, Steam… : un fichier dans ~/.config/autostart).
#[derive(Serialize, Debug, PartialEq)]
pub struct Auto { pub cle: String, pub name: String }

/// Contenu d'un de ces fichiers : nom et commande ; None s'il est coupé, réservé à un autre bureau, ou si c'est Lumen lui-même.
fn lire_auto(texte: &str) -> Option<(String, Vec<String>)> {
    let val = |k: &str| texte.lines().take_while(|l| !l.starts_with('[') || l.trim() == "[Desktop Entry]").find_map(|l| l.trim().strip_prefix(k)?.trim_start().strip_prefix('=').map(|v| v.trim().to_string()));
    let bureau = |v: Option<String>| v.is_some_and(|v| v.split(';').any(|b| b.eq_ignore_ascii_case("lumen")));
    if val("OnlyShowIn").is_some() && !bureau(val("OnlyShowIn")) || bureau(val("NotShowIn")) { return None; }
    if val("X-GNOME-Autostart-enabled").is_some_and(|v| v == "false") { return None; }
    // Un programme sans fenêtre (NoDisplay) peut quand même s'ouvrir avec la session.
    let e = parse_desktop(&texte.lines().filter(|l| !l.trim_start().starts_with("NoDisplay")).collect::<Vec<_>>().join("\n"))?;
    if programme(&e.run) == "lumen-os" { return None; }
    Some((e.name, e.run))
}

fn autos() -> Vec<(Auto, Vec<String>)> {
    if !crate::lock_cmd::in_session() { return vec![]; }
    let base = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")));
    let mut v: Vec<_> = base.and_then(|b| std::fs::read_dir(b.join("autostart")).ok()).into_iter().flatten().flatten().filter_map(|e| {
        let cle = e.file_name().to_str()?.strip_suffix(".desktop")?.to_string();
        let (name, run) = lire_auto(&std::fs::read_to_string(e.path()).ok()?)?;
        Some((Auto { cle, name }, run))
    }).collect();
    v.sort_by_key(|a| a.0.name.to_lowercase());
    v
}

#[tauri::command(async)]
pub fn autostart_liste() -> Vec<Auto> { autos().into_iter().map(|a| a.0).collect() }

/// Ouvre ces applis, sauf celles que la personne a coupées. Renvoie faux si la session avait déjà commencé (page
/// rechargée, bureau relancé après un arrêt) : rien ne doit alors s'ouvrir une deuxième fois.
#[tauri::command(async)]
pub fn autostart_lancer(sauf: Vec<String>) -> bool {
    static FAIT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if FAIT.swap(true, std::sync::atomic::Ordering::SeqCst) || std::env::var("LUMEN_REPRISE").is_ok_and(|v| v == "1") { return false; }
    for (a, run) in autos().into_iter().filter(|(a, _)| !sauf.contains(&a.cle)) {
        if let Err(e) = demarrer(crate::confid::commande(&a.cle, &run)) { eprintln!("démarrage de {} : {e}", a.name); }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn applis_du_demarrage() {
        let f = |plus: &str| format!("[Desktop Entry]\nType=Application\nName=Discord\nExec=/usr/bin/discord --start-minimized\n{plus}\n[Desktop Action x]\nNotShowIn=Lumen;\n");
        assert_eq!(lire_auto(&f("")).unwrap().1, ["/usr/bin/discord", "--start-minimized"]);
        assert!(lire_auto(&f("NoDisplay=true")).is_some());
        assert!(lire_auto(&f("OnlyShowIn=Lumen;GNOME;")).is_some());
        for coupe in ["Hidden=true", "OnlyShowIn=GNOME;", "NotShowIn=Lumen;", "X-GNOME-Autostart-enabled=false"] { assert!(lire_auto(&f(coupe)).is_none(), "{coupe}"); }
        assert!(lire_auto("[Desktop Entry]\nType=Application\nName=Lumen OS\nExec=/usr/bin/lumen-os --shell\n").is_none());
    }

    #[test]
    fn exec_field_codes_and_quotes() {
        assert_eq!(split_exec("firefox %u"), vec!["firefox"]);
        assert_eq!(split_exec(r#""/opt/My App/run" --x %F"#), vec!["/opt/My App/run", "--x"]);
        assert_eq!(split_exec("echo 100%%"), vec!["echo", "100%"]);
        assert!(split_exec("%U").is_empty());
        assert_eq!(split_exec(r"a\ b c"), vec!["a b", "c"]);
    }

    #[test]
    fn exe_program_shortcut() {
        // Raccourci tel que l'écrit la couche de compatibilité pour un programme .exe installé.
        let t = r#"[Desktop Entry]
Name=Notepad++
Exec=env WINEPREFIX="/home/u/.wine" wine C:\\\\windows\\\\command\\\\start.exe /Unix /home/u/.wine/dosdevices/c:/users/Public/Start\\ Menu/Programs/Notepad++.lnk
Type=Application
"#;
        let Entree { name, run, .. } = parse_desktop(t).unwrap();
        assert_eq!(name, "Notepad++");
        assert_eq!(programme(&run), "notepad++");
        assert_eq!(run, vec!["env", "WINEPREFIX=/home/u/.wine", "wine", r"C:\windows\command\start.exe", "/Unix",
            "/home/u/.wine/dosdevices/c:/users/Public/Start Menu/Programs/Notepad++.lnk"]);
    }

    #[test]
    fn nested_shortcuts_are_found() {
        let root = std::env::temp_dir().join(format!("lumen-apps-{}", std::process::id()));
        let sub = root.join("wine").join("Programs").join("Outil");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(sub.join("Outil.desktop"), "[Desktop Entry]\nType=Application\nName=Outil\nExec=wine outil.lnk\n").unwrap();
        std::fs::write(sub.join("Uninstall Outil.desktop"), "[Desktop Entry]\nType=Application\nName=Uninstall Outil\nExec=wine u.lnk\n").unwrap();
        let (mut seen, mut out) = (std::collections::HashSet::new(), Vec::new());
        scan_dir(&root, "", 4, &mut seen, &mut out);
        std::fs::remove_dir_all(&root).ok();
        assert_eq!(out.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), vec!["Outil"]);
        assert_eq!(out[0].cle, "wine-Programs-Outil-Outil");
    }

    #[test]
    fn program_behind_launchers() {
        let p = |s: &str| programme(&split_exec(s));
        assert_eq!(p("/usr/lib/firefox-esr/firefox-esr %u"), "firefox-esr");
        assert_eq!(p("env GDK_BACKEND=x11 /opt/X/Outil --a"), "outil");
        assert_eq!(p("/usr/bin/flatpak run --branch=stable --command=gimp-3.0 org.gimp.GIMP @@u %U @@"), "gimp-3.0");
        assert_eq!(p("flatpak run org.x.Y"), "");
        assert_eq!(p("python3 /usr/share/x/x.py"), "");
        assert_eq!(p(""), "");
    }

    #[test]
    fn icons_are_found_and_checked() {
        let root = std::env::temp_dir().join(format!("lumen-icones-{}", std::process::id()));
        let base = root.join("share").join("icons");
        let poser = |p: &str, c: &[u8]| { let f = root.join("share").join(p); std::fs::create_dir_all(f.parent().unwrap()).unwrap(); std::fs::write(f, c).unwrap(); };
        poser("icons/hicolor/16x16/apps/outil.png", b"\x89PNG petite");
        poser("icons/hicolor/128x128/apps/outil.png", b"\x89PNG grande");
        poser("icons/hicolor/symbolic/apps/outil.svg", b"<svg/>");
        poser("icons/hicolor/scalable/apps/dessin.svg", b"<?xml version=\"1.0\"?><svg/>");
        poser("pixmaps/vieux.png", b"\x89PNG");
        poser("pixmaps/faux.png", b"secret");
        let b = [base.clone()];
        let f = |i: &str| fichier_icone(&b, i);
        assert!(f("outil").unwrap().ends_with("128x128/apps/outil.png"));
        assert!(f("outil.png").unwrap().ends_with("128x128/apps/outil.png"));
        assert!(image_url(&f("dessin").unwrap()).unwrap().starts_with("data:image/svg+xml;base64,"));
        assert!(image_url(&f("vieux").unwrap()).unwrap().starts_with("data:image/png;base64,"));
        // Un fichier qui n'est pas une image n'est jamais lu par l'interface.
        assert_eq!(image_url(&f("faux").unwrap()), None);
        assert_eq!(f("../pixmaps/vieux"), None);
        assert_eq!(f("absente"), None);
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn desktop_entries() {
        let t = "[Desktop Entry]\nType=Application\nName=Text Editor\nName[fr]=Éditeur de texte\nExec=gedit %U\nIcon=org.gnome.gedit\nStartupWMClass=Gedit\n[Desktop Action new]\nName=New\nExec=gedit --new\nIcon=autre\n";
        assert_eq!(parse_desktop(t), Some(Entree { name: "Éditeur de texte".into(), run: vec!["gedit".into()], icon: "org.gnome.gedit".into(), wm: "Gedit".into() }));
        assert_eq!(parse_desktop("[Desktop Entry]\nType=Application\nName=X\nExec=x\nNoDisplay=true\n"), None);
        assert_eq!(parse_desktop("[Desktop Entry]\nType=Link\nName=X\nExec=x\n"), None);
        assert_eq!(parse_desktop("[Desktop Entry]\nType=Application\nName=T\nExec=htop\nTerminal=true\n"), None);
        assert_eq!(parse_desktop("[Desktop Entry]\nType=Application\nName=I\nExec=i\nTryExec=programme-absent-xyz\n"), None);
        // `sh` n'existe que sur Linux et macOS, là où les raccourcis .desktop servent.
        #[cfg(unix)]
        assert!(parse_desktop("[Desktop Entry]\nType=Application\nName=S\nExec=sh\nTryExec=sh\n").is_some());
    }
}
