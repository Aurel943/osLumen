//! Navigateurs de l'ordinateur bâtis sur Chromium (Chrome, Chromium, Brave, Edge). D'origine, ils dessinent eux-mêmes
//! leur barre de titre et ses boutons. Leur réglage « Utiliser la barre de titre et les bordures du système » est
//! allumé ici avant leur ouverture : ils prennent alors les boutons de Lumen, comme les autres applis.
//!
//! Seulement si la personne n'y a jamais touché : un choix fait dans le navigateur est écrit dans son fichier, et gardé.
//! Rien hors de la session.

use serde_json::{json, Value};
use std::path::{Path, PathBuf};

/// Programmes, identifiant dans la Boutique (Flatpak), et dossier de réglages.
const CONNUS: [(&[&str], &str, &str); 4] = [
    (&["google-chrome", "google-chrome-stable", "chrome"], "com.google.Chrome", "google-chrome"),
    (&["chromium", "chromium-browser"], "org.chromium.Chromium", "chromium"),
    (&["brave-browser", "brave-browser-stable", "brave"], "com.brave.Browser", "BraveSoftware/Brave-Browser"),
    (&["microsoft-edge", "microsoft-edge-stable"], "com.microsoft.Edge", "microsoft-edge"),
];

/// Dossier de réglages du navigateur que cette commande ouvre ; None si ce n'en est pas un, ou s'il en a un à lui.
fn dossier(run: &[String], maison: &Path, config: &Path) -> Option<PathBuf> {
    if run.iter().any(|a| a.starts_with("--user-data-dir")) { return None; }
    if let Some((_, id, d)) = CONNUS.iter().find(|(_, id, _)| run.iter().any(|a| a == id)) { return Some(maison.join(".var/app").join(id).join("config").join(d)); }
    let p = crate::apps_cmd::programme(run);
    CONNUS.iter().find(|(noms, _, _)| noms.contains(&p.as_str())).map(|(_, _, d)| config.join(d))
}

/// Réglages avec la barre de titre du système ; None s'il n'y a rien à changer, ou si le fichier n'est pas compris.
fn avec_barre(texte: Option<&str>) -> Option<String> {
    let mut v: Value = match texte { Some(t) => serde_json::from_str(t).ok()?, None => json!({}) };
    let b = v.as_object_mut()?.entry("browser").or_insert_with(|| json!({})).as_object_mut()?;
    if b.contains_key("custom_chrome_frame") { return None; }
    b.insert("custom_chrome_frame".into(), false.into());
    serde_json::to_string(&v).ok()
}

/// Prépare les profils de ce dossier. Navigateur ouvert (ou mal fermé) : on n'y touche pas, il réécrirait son fichier.
fn preparer_dossier(d: &Path) {
    static V: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _v = V.lock().unwrap_or_else(|e| e.into_inner());
    if d.join("SingletonLock").symlink_metadata().is_ok() { return; }
    let mut profils = vec![d.join("Default")];
    profils.extend(std::fs::read_dir(d).into_iter().flatten().flatten().filter(|e| e.file_name().to_string_lossy().starts_with("Profile ")).map(|e| e.path()));
    for p in profils {
        let f = p.join("Preferences");
        let texte = match std::fs::read_to_string(&f) {
            Ok(t) => Some(t),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(_) => continue,
        };
        if let Some(t) = avec_barre(texte.as_deref()) { let _ = ecrire(&f, &t); }
    }
}

/// D'un seul coup, lisible par la personne seulement, comme le fait le navigateur.
fn ecrire(f: &Path, t: &str) -> std::io::Result<()> {
    use std::io::Write;
    let mut dossiers = std::fs::DirBuilder::new();
    let mut o = std::fs::OpenOptions::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
        dossiers.mode(0o700);
        o.mode(0o600);
    }
    if let Some(d) = f.parent() { dossiers.recursive(true).create(d)?; }
    let tmp = f.with_extension("lumen");
    let r = o.write(true).create(true).truncate(true).open(&tmp).and_then(|mut s| s.write_all(t.as_bytes())).and_then(|_| std::fs::rename(&tmp, f));
    if r.is_err() { let _ = std::fs::remove_file(&tmp); }
    r
}

fn lieux() -> Option<(PathBuf, PathBuf)> {
    if !crate::lock_cmd::in_session() { return None; }
    let maison = PathBuf::from(std::env::var_os("HOME")?);
    let config = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| maison.join(".config"));
    Some((maison, config))
}

/// Avant de lancer une appli : si c'est un de ces navigateurs, le préparer.
pub fn preparer(run: &[String]) {
    if let Some(d) = lieux().and_then(|(m, c)| dossier(run, &m, &c)) { preparer_dossier(&d); }
}

/// Au début de la session : ceux qui ont déjà servi, car une autre appli peut les ouvrir sans passer par Lumen (un lien…).
pub fn preparer_tous() {
    let Some((m, c)) = lieux() else { return };
    for (_, id, d) in CONNUS {
        for d in [c.join(d), m.join(".var/app").join(id).join("config").join(d)] { if d.is_dir() { preparer_dossier(&d); } }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trouve_le_dossier_du_navigateur() {
        let d = |s: &str| dossier(&crate::apps_cmd::split_exec(s), Path::new("/h"), Path::new("/h/.config")).map(|p| p.to_string_lossy().into_owned());
        assert_eq!(d("/usr/bin/google-chrome-stable %U").as_deref(), Some("/h/.config/google-chrome"));
        assert_eq!(d("/opt/google/chrome/google-chrome --profile-directory=Default --app-id=abc").as_deref(), Some("/h/.config/google-chrome"));
        assert_eq!(d("env A=1 chromium %U").as_deref(), Some("/h/.config/chromium"));
        assert_eq!(d("/usr/bin/flatpak run --branch=stable --command=/app/bin/chrome com.google.Chrome @@u %U @@").as_deref(), Some("/h/.var/app/com.google.Chrome/config/google-chrome"));
        assert_eq!(d("flatpak run com.brave.Browser").as_deref(), Some("/h/.var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser"));
        assert_eq!(d("chromium --user-data-dir=/x"), None);
        assert_eq!(d("firefox"), None);
    }

    #[test]
    fn garde_les_reglages_et_le_choix_de_la_personne() {
        let lu = |t: Option<&str>| avec_barre(t).map(|s| serde_json::from_str::<Value>(&s).unwrap());
        assert_eq!(lu(None), Some(json!({"browser": {"custom_chrome_frame": false}})));
        assert_eq!(lu(Some(r#"{"a":[1,"é"],"browser":{"x":true}}"#)), Some(json!({"a": [1, "é"], "browser": {"x": true, "custom_chrome_frame": false}})));
        for t in [r#"{"browser":{"custom_chrome_frame":true}}"#, r#"{"browser":{"custom_chrome_frame":false}}"#, "abîmé", "[]", r#"{"browser":3}"#] { assert_eq!(lu(Some(t)), None, "{t}"); }
    }

    #[test]
    fn prepare_chaque_profil_sauf_navigateur_ouvert() {
        let d = std::env::temp_dir().join(format!("lumen-navigateurs-{}", std::process::id()));
        std::fs::create_dir_all(d.join("Profile 1")).unwrap();
        std::fs::write(d.join("Profile 1/Preferences"), r#"{"a":1}"#).unwrap();
        std::fs::write(d.join("SingletonLock"), "").unwrap();
        preparer_dossier(&d);
        assert!(!d.join("Default").exists());
        std::fs::remove_file(d.join("SingletonLock")).unwrap();
        preparer_dossier(&d);
        for p in ["Default", "Profile 1"] {
            assert!(std::fs::read_to_string(d.join(p).join("Preferences")).unwrap().contains(r#""custom_chrome_frame":false"#));
            assert_eq!(std::fs::read_dir(d.join(p)).unwrap().count(), 1);
        }
        std::fs::remove_dir_all(&d).ok();
    }
}
