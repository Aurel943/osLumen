//! Programmes .exe et .msi : lancés tels quels sous Windows, avec la couche de compatibilité Wine ailleurs.
//! Sur processeur ARM, Wine et le traducteur de code Intel s'ajoutent à la demande (`pkexec lumen-exe`, 3 Go).
//! L'interface ne passe qu'un chemin du dossier personnel ou d'un disque externe, vérifié par `files_cmd::resolve`.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::Manager;

const HELPER: &str = "/usr/libexec/lumen-os/lumen-exe";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExeSupport {
    /// Les programmes .exe peuvent être lancés ici.
    pub available: bool,
    /// Système qui les exécute lui-même (pas de couche de compatibilité).
    pub native: bool,
    /// Premier lancement : l'environnement des programmes .exe reste à préparer.
    pub first_run: bool,
    /// Leur code Intel est traduit pour ce processeur (ARM) : ils marchent, plus lentement.
    pub translated: bool,
    /// La prise en charge peut être ajoutée ici (`exe_support_set`).
    pub installable: bool,
    /// Pourquoi ils ne peuvent pas être lancés, quand `available` est faux.
    pub reason: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind { Exe, Msi }

/// Type de programme d'après l'extension, ou None si ce n'en est pas un.
pub fn kind_of(name: &str) -> Option<Kind> {
    let ext = Path::new(name).extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() { "exe" => Some(Kind::Exe), "msi" => Some(Kind::Msi), _ => None }
}

/// Programme trouvé dans le PATH.
pub(crate) fn which(prog: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|d| d.join(prog)).find(|p| p.is_file())
}

/// Dossier de l'environnement Wine (WINEPREFIX, ~/.wine par défaut).
fn prefix(home: &Path) -> PathBuf {
    std::env::var_os("WINEPREFIX").map(PathBuf::from).unwrap_or_else(|| home.join(".wine"))
}

/// Message quand la couche de compatibilité manque, selon le système et le processeur.
pub fn missing_reason(os: &str, arch: &str) -> String {
    match (os, arch) {
        ("macos", _) => "Les programmes .exe ne sont pas pris en charge sur Mac pour l’instant.".into(),
        (_, "aarch64" | "arm") => "Sur ce processeur ARM, les programmes .exe s’ajoutent seulement une fois Lumen OS installé, pas en mode essai.".into(),
        _ => "La couche de compatibilité n’est pas installée. Dans le Terminal : sudo apt install wine".into(),
    }
}

pub fn support_for(home: &Path) -> ExeSupport {
    if cfg!(windows) {
        return ExeSupport { available: true, native: true, first_run: false, translated: false, installable: false, reason: None };
    }
    let wine = which("wine").is_some();
    let arm = cfg!(all(target_os = "linux", target_arch = "aarch64"));
    ExeSupport {
        available: wine,
        native: false,
        first_run: wine && !prefix(home).join("system.reg").exists(),
        translated: arm,
        installable: arm && !wine && Path::new(HELPER).exists() && !Path::new("/run/live/medium").is_dir(),
        reason: (!wine).then(|| missing_reason(std::env::consts::OS, std::env::consts::ARCH)),
    }
}

/// Lance la commande sans attendre, sans fenêtre de console, et récupère le processus quand il se termine.
pub(crate) fn spawn(mut c: Command) -> Result<(), String> {
    c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let mut child = c.spawn().map_err(|e| format!("lancement impossible ({e})"))?;
    std::thread::spawn(move || { let _ = child.wait(); });
    Ok(())
}

/// Commande Wine : messages de débogage coupés.
fn wine(args: &[&str]) -> Command {
    let mut c = Command::new("wine");
    c.args(args).env("WINEDEBUG", "-all");
    c
}

/// Réglages donnés à Wine avant le premier programme : une police à la place de celles que beaucoup d'applis modernes
/// (Electron) demandent par leur nom, sans quoi leurs textes restent invisibles, et la taille d'affichage de Lumen.
fn reglages(ppp: u32) -> String {
    let polices: String = ["Segoe UI", "Segoe UI Light", "Segoe UI Semibold", "Segoe WPC", "Tahoma"].iter().map(|p| format!("\"{p}\"=\"Liberation Sans\"\r\n")).collect();
    format!("REGEDIT4\r\n\r\n[HKEY_CURRENT_USER\\Software\\Wine\\Fonts\\Replacements]\r\n{polices}\r\n[HKEY_CURRENT_USER\\Control Panel\\Desktop]\r\n\"LogPixels\"=dword:{ppp:08x}\r\n")
}

/// Taille des textes de la session (« Xft.dpi: 192 »), 96 par défaut.
fn ppp(xresources: &str) -> u32 {
    xresources.lines().find_map(|l| l.strip_prefix("Xft.dpi:")?.trim().parse().ok()).filter(|v| (48..=480).contains(v)).unwrap_or(96)
}

/// Une seule fois par compte ; crée aussi l'environnement Wine s'il manque.
fn preparer(home: &Path) {
    let marque = prefix(home).join("lumen-polices");
    if marque.exists() { return; }
    let x = std::env::var_os("LUMEN_DOSSIER").and_then(|d| std::fs::read_to_string(Path::new(&d).join("xresources")).ok()).unwrap_or_default();
    let f = std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from).unwrap_or_else(std::env::temp_dir).join(format!("lumen-exe-{}.reg", std::process::id()));
    if std::fs::write(&f, reglages(ppp(&x))).is_err() { return; }
    if crate::ctl_cmd::run_for("wine", &["regedit", "/S", &f.to_string_lossy()], 600).is_ok_and(|o| o.status.success()) { let _ = std::fs::write(&marque, "1"); }
    let _ = std::fs::remove_file(&f);
}

/// Arguments de Wine pour lancer ce programme.
pub fn wine_args(kind: Kind, path: &str) -> Vec<String> {
    match kind {
        Kind::Exe => vec!["start".into(), "/unix".into(), path.into()],
        Kind::Msi => vec!["msiexec".into(), "/i".into(), path.into()],
    }
}

#[tauri::command]
pub fn exe_support(app: tauri::AppHandle) -> Result<ExeSupport, String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    Ok(support_for(&home))
}

/// Lance (ou installe) un programme .exe / .msi du dossier personnel.
#[tauri::command]
pub async fn exe_run(app: tauri::AppHandle, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || run(app, path)).await.map_err(|e| e.to_string())?
}

fn run(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let target = crate::files_cmd::resolve(&app, &path)?;
    let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let kind = kind_of(&name).ok_or("ce fichier n’est pas un programme .exe ou .msi")?;
    let t = target.to_string_lossy().into_owned();
    let dir = target.parent().map(Path::to_path_buf).unwrap_or_else(|| home.clone());
    let mut c = if cfg!(windows) {
        // Explorer passe par le shell : la demande d'autorisation administrateur des installateurs s'affiche.
        let _ = kind;
        let mut c = Command::new("explorer");
        c.arg(&t);
        c
    } else {
        let s = support_for(&home);
        if !s.available { return Err(s.reason.unwrap_or_default()); }
        // Vérifié par l'antivirus ; immédiat s'il l'a déjà été à son arrivée.
        crate::av_cmd::gate(&app, &target)?;
        preparer(&home);
        let a = wine_args(kind, &t);
        wine(&a.iter().map(String::as_str).collect::<Vec<_>>())
    };
    c.current_dir(dir);
    spawn(c)
}

/// Ajoute ou retire la prise en charge des programmes .exe sur processeur ARM. Mot de passe demandé, plusieurs minutes.
#[tauri::command]
pub async fn exe_support_set(on: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let o = crate::ctl_cmd::run_for("pkexec", &[HELPER, if on { "installer" } else { "retirer" }], 3600)?;
        match o.status.code() {
            Some(0) => Ok(()),
            Some(126) | Some(127) => Err("mot de passe refusé ou demande annulée".to_string()),
            _ => Err(String::from_utf8_lossy(&o.stderr).lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("erreur inconnue").trim().to_string()),
        }
    }).await.map_err(|e| e.to_string())?
}

/// Outils de la couche de compatibilité : « uninstaller » (désinstaller un programme) ou « winecfg » (réglages).
#[tauri::command]
pub fn exe_tool(app: tauri::AppHandle, tool: String) -> Result<(), String> {
    if cfg!(windows) { return Err("inutile sur ce système : les programmes s’y gèrent directement".into()); }
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let s = support_for(&home);
    if !s.available { return Err(s.reason.unwrap_or_default()); }
    let arg = match tool.as_str() { "uninstaller" => "uninstaller", "winecfg" => "winecfg", _ => return Err("outil inconnu".into()) };
    let mut c = wine(&[arg]);
    c.current_dir(&home);
    spawn(c)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kinds() {
        assert_eq!(kind_of("Setup.EXE"), Some(Kind::Exe));
        assert_eq!(kind_of("outil.msi"), Some(Kind::Msi));
        assert_eq!(kind_of("notes.txt"), None);
        assert_eq!(kind_of("exe"), None);
    }

    /// Une appli fermée ne reste pas dans la liste des processus jusqu'à la fin de la session.
    #[cfg(target_os = "linux")]
    #[test]
    fn un_programme_fini_disparait() {
        // Le programme note son numéro, puis se termine.
        let d = tempfile::tempdir().unwrap(); let f = d.path().join("numero");
        let mut c = Command::new("sh"); c.args(["-c", "echo $$ > \"$0.tmp\"; mv \"$0.tmp\" \"$0\""]).arg(&f);
        spawn(c).unwrap();
        let attendre = |ok: &dyn Fn() -> bool| (0..100).any(|_| ok() || { std::thread::sleep(std::time::Duration::from_millis(100)); false });
        assert!(attendre(&|| f.exists()), "programme pas lancé");
        let p = std::path::PathBuf::from("/proc").join(std::fs::read_to_string(&f).unwrap().trim());
        // Si personne n'attendait sa fin, il y resterait (état « Z »).
        assert!(attendre(&|| !p.exists()), "programme fini encore dans la liste");
    }

    #[test]
    fn wine_arguments() {
        assert_eq!(wine_args(Kind::Exe, "/home/a/b c.exe"), vec!["start", "/unix", "/home/a/b c.exe"]);
        assert_eq!(wine_args(Kind::Msi, "/home/a/x.msi"), vec!["msiexec", "/i", "/home/a/x.msi"]);
    }

    #[test]
    fn reglages_de_depart() {
        assert_eq!(ppp("Xft.dpi: 192\nXcursor.size: 48\n"), 192);
        assert_eq!((ppp(""), ppp("Xft.dpi: x"), ppp("Xft.dpi: 9999")), (96, 96, 96));
        let r = reglages(192);
        assert!(r.starts_with("REGEDIT4\r\n") && r.contains("\"Segoe UI\"=\"Liberation Sans\"\r\n") && r.contains("\"LogPixels\"=dword:000000c0"));
        assert!(r.contains(r"[HKEY_CURRENT_USER\Software\Wine\Fonts\Replacements]"));
    }

    #[test]
    fn reasons() {
        assert!(missing_reason("linux", "aarch64").contains("ARM"));
        assert!(missing_reason("linux", "x86_64").contains("sudo apt install wine"));
        assert!(missing_reason("macos", "aarch64").contains("Mac"));
    }
}
