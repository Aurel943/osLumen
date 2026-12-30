//! Programmes .exe et .msi : lancés tels quels sous Windows, avec la couche de compatibilité Wine ailleurs.
//! L'interface ne passe qu'un chemin du dossier personnel ou d'un disque externe, vérifié par `files_cmd::resolve`.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::Manager;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExeSupport {
    /// Les programmes .exe peuvent être lancés ici.
    pub available: bool,
    /// Système qui les exécute lui-même (pas de couche de compatibilité).
    pub native: bool,
    /// Premier lancement : l'environnement des programmes .exe reste à préparer.
    pub first_run: bool,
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
        (_, "aarch64" | "arm") => "Les programmes .exe demandent un processeur Intel ou AMD : cette machine a un processeur ARM.".into(),
        _ => "La couche de compatibilité n’est pas installée. Dans le Terminal : sudo apt install wine".into(),
    }
}

pub fn support_for(home: &Path) -> ExeSupport {
    if cfg!(windows) {
        return ExeSupport { available: true, native: true, first_run: false, reason: None };
    }
    let wine = which("wine").is_some();
    ExeSupport {
        available: wine,
        native: false,
        first_run: wine && !prefix(home).join("system.reg").exists(),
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
        let a = wine_args(kind, &t);
        wine(&a.iter().map(String::as_str).collect::<Vec<_>>())
    };
    c.current_dir(dir);
    spawn(c)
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
        let marque = format!("lumen-essai-{}", std::process::id());
        let mut c = Command::new("sh"); c.args(["-c", "sleep 0.2; :", &marque]);
        spawn(c).unwrap();
        // Enfants de ce programme : ceux qui tournent, et ceux que personne n'a attendus (« Z »).
        let enfants = || std::fs::read_dir("/proc").unwrap().flatten().filter_map(|e| std::fs::read_to_string(e.path().join("stat")).ok())
            .filter(|s| s.contains("(sh)") && s.rsplit(") ").next().and_then(|r| r.split(' ').nth(1)) == Some(&std::process::id().to_string())).count();
        assert!(enfants() >= 1);
        for _ in 0..50 { if enfants() == 0 { return; } std::thread::sleep(std::time::Duration::from_millis(100)); }
        panic!("programme fini encore dans la liste");
    }

    #[test]
    fn wine_arguments() {
        assert_eq!(wine_args(Kind::Exe, "/home/a/b c.exe"), vec!["start", "/unix", "/home/a/b c.exe"]);
        assert_eq!(wine_args(Kind::Msi, "/home/a/x.msi"), vec!["msiexec", "/i", "/home/a/x.msi"]);
    }

    #[test]
    fn reasons() {
        assert!(missing_reason("linux", "aarch64").contains("ARM"));
        assert!(missing_reason("linux", "x86_64").contains("sudo apt install wine"));
        assert!(missing_reason("macos", "aarch64").contains("Mac"));
    }
}
