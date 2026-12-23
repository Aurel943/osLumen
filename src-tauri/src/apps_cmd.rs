//! Lanceur : liste les applications installées sur l'ordinateur et les démarre.
//! L'interface ne reçoit que des numéros : elle ne peut lancer que ce qui a été trouvé ici.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;

#[derive(Clone)]
struct Found {
    name: String,
    /// Linux : ligne de commande déjà découpée. macOS et Windows : chemin à ouvrir.
    run: Vec<String>,
}

#[derive(Default)]
pub struct AppsState(Mutex<Vec<Found>>);

#[derive(Serialize)]
pub struct InstalledApp {
    pub id: usize,
    pub name: String,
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

/// Lit la section [Desktop Entry] : nom (en français si fourni) et commande, ou None si l'entrée ne doit pas apparaître.
pub fn parse_desktop(text: &str) -> Option<(String, Vec<String>)> {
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
            "NoDisplay" | "Hidden" | "Terminal" if v.eq_ignore_ascii_case("true") => return None,
            _ => {}
        }
    }
    let run = split_exec(&exec?);
    if !app || run.is_empty() { return None; }
    // TryExec : l'entrée disparaît quand le programme indiqué n'est plus installé.
    if let Some(t) = try_exec { if !program_exists(&t) { return None; } }
    Some((name_fr.or(name)?, run))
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
        if !seen.insert(full) { continue; }
        if let Some((name, run)) = std::fs::read_to_string(&p).ok().as_deref().and_then(parse_desktop) {
            // Les programmes .exe ajoutent souvent un raccourci de désinstallation : il reste dans Paramètres.
            let low = name.to_lowercase();
            if !id.is_empty() && (low.contains("uninstall") || low.contains("désinstaller")) { continue; }
            out.push(Found { name, run });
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
                out.push(Found { name, run: vec![p.to_string_lossy().into_owned()] });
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
    v.dedup_by(|a, b| a.name.eq_ignore_ascii_case(&b.name));
    v
}

#[tauri::command]
pub fn list_apps(state: tauri::State<AppsState>) -> Vec<InstalledApp> {
    let found = scan();
    let list = found.iter().enumerate().map(|(id, f)| InstalledApp { id, name: f.name.clone() }).collect();
    *state.0.lock().unwrap_or_else(|e| e.into_inner()) = found;
    list
}

#[tauri::command]
pub fn launch_app(state: tauri::State<AppsState>, id: usize) -> Result<(), String> {
    let f = state.0.lock().unwrap_or_else(|e| e.into_inner()).get(id).cloned().ok_or("application introuvable")?;
    let mut cmd = if cfg!(target_os = "macos") {
        let mut c = Command::new("open");
        c.arg(&f.run[0]);
        c
    } else if cfg!(windows) {
        let mut c = Command::new("explorer");
        c.arg(&f.run[0]);
        c
    } else {
        let mut c = Command::new(&f.run[0]);
        c.args(&f.run[1..]);
        c
    };
    if let Some(h) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) { cmd.current_dir(h); }
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    cmd.spawn().map(|_| ()).map_err(|e| format!("impossible de lancer {} : {e}", f.name))
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let (name, run) = parse_desktop(t).unwrap();
        assert_eq!(name, "Notepad++");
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
    }

    #[test]
    fn desktop_entries() {
        let t = "[Desktop Entry]\nType=Application\nName=Text Editor\nName[fr]=Éditeur de texte\nExec=gedit %U\n[Desktop Action new]\nName=New\nExec=gedit --new\n";
        assert_eq!(parse_desktop(t), Some(("Éditeur de texte".into(), vec!["gedit".into()])));
        assert_eq!(parse_desktop("[Desktop Entry]\nType=Application\nName=X\nExec=x\nNoDisplay=true\n"), None);
        assert_eq!(parse_desktop("[Desktop Entry]\nType=Link\nName=X\nExec=x\n"), None);
        assert_eq!(parse_desktop("[Desktop Entry]\nType=Application\nName=T\nExec=htop\nTerminal=true\n"), None);
        assert_eq!(parse_desktop("[Desktop Entry]\nType=Application\nName=I\nExec=i\nTryExec=programme-absent-xyz\n"), None);
        // `sh` n'existe que sur Linux et macOS, là où les raccourcis .desktop servent.
        #[cfg(unix)]
        assert!(parse_desktop("[Desktop Entry]\nType=Application\nName=S\nExec=sh\nTryExec=sh\n").is_some());
    }
}
