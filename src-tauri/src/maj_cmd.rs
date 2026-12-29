//! Mises à jour : nouvelle version de Lumen OS (versions publiées sur GitHub) et paquets du système (apt).
//! Sur Linux, l'installation passe par un petit programme lancé avec pkexec : une seule demande de mot de passe,
//! avec le message en français de /usr/share/polkit-1/actions/org.lumenos.maj.policy.
//! Sur Windows, macOS et en AppImage, Lumen OS se remplace lui-même (module de mise à jour de Tauri) :
//! la nouvelle version est téléchargée depuis la dernière version publiée, sa signature vérifiée, puis installée.

use crate::ctl_cmd::{ok_for, run_for};
use crate::exe_cmd::which;
use serde::Serialize;
use std::path::{Path, PathBuf};

pub const REPO: &str = "Aurel943/osLumen";
const HELPER: &str = "/usr/libexec/lumen-os/lumen-maj";

/// Numéro de version publié (« build-15 » sur GitHub), fixé à la compilation par la CI. None : version de développement.
pub fn build_number() -> Option<u32> { option_env!("LUMEN_BUILD").and_then(|b| b.parse().ok()) }

/// Télécharge une adresse avec curl (présent sur Linux, macOS et Windows 10 et plus) ; corps JSON facultatif (POST).
pub(crate) fn fetch(url: &str, json: Option<&str>, secs: u64) -> Result<String, String> {
    let max = secs.to_string();
    let mut args = vec!["-fsSL", "--max-time", max.as_str(), "-H", "User-Agent: lumen-os", "-H", "Accept: application/json"];
    if let Some(body) = json { args.extend(["-X", "POST", "-H", "Content-Type: application/json", "--data-binary", body]); }
    args.push(url);
    ok_for("curl", &args, secs + 5).map_err(|_| "pas de connexion Internet, ou le serveur ne répond pas".to_string())
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Asset { pub url: String, pub sha256: Option<String>, /** Adresse de la signature (« ….deb.sig »). */ pub sig: Option<String> }

/// Dernière version publiée : numéro, page, et paquet .deb pour ce processeur (avec son empreinte SHA-256 et sa signature).
pub fn parse_release(json: &str, arch: &str) -> Option<(u32, String, Option<Asset>)> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let n = v["tag_name"].as_str()?.strip_prefix("build-")?.parse().ok()?;
    let page = v["html_url"].as_str().unwrap_or_default().to_string();
    let want = format!("lumen-os_{arch}.deb");
    let sig = v["assets"].as_array()?.iter().find(|a| a["name"].as_str() == Some(format!("{want}.sig").as_str()))
        .and_then(|a| a["browser_download_url"].as_str()).map(str::to_string);
    let deb = v["assets"].as_array()?.iter().find(|a| a["name"].as_str() == Some(want.as_str())).and_then(|a| {
        Some(Asset {
            url: a["browser_download_url"].as_str()?.to_string(),
            sha256: a["digest"].as_str().and_then(|d| d.strip_prefix("sha256:")).map(str::to_string),
            sig,
        })
    });
    Some((n, page, deb))
}

/// Paquets à mettre à jour, d'après « apt list --upgradable » (listes rafraîchies chaque jour par le système).
pub fn parse_apt_upgradable(s: &str) -> Vec<String> {
    s.lines().filter(|l| l.contains("[upgradable from")).filter_map(|l| l.split('/').next()).map(str::to_string).collect()
}

fn deb_arch() -> &'static str { if cfg!(target_arch = "aarch64") { "arm64" } else { "amd64" } }

/// Lumen OS installé par le paquet .deb (et non lancé depuis un dossier de développement).
fn installed_by_deb() -> bool { cfg!(target_os = "linux") && Path::new("/var/lib/dpkg/info/lumen-os.list").exists() }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Updates {
    /// Version installée (None : version de développement).
    pub build: Option<u32>,
    /// Dernière version publiée (None : vérification impossible).
    pub latest: Option<u32>,
    pub page: String,
    /// Lumen OS peut se mettre à jour lui-même (paquet .deb sur Linux) ; sinon, lien de téléchargement.
    pub self_update: bool,
    /// Nouvelle version installable par le module de mise à jour (Windows, macOS, AppImage).
    pub app_update: bool,
    /// Paquets du système à mettre à jour (None : pas géré ici, par exemple sur Windows ou macOS).
    pub system: Option<Vec<String>>,
    pub error: Option<String>,
}

fn check() -> Updates {
    let (latest, page, error) = match fetch(&format!("https://api.github.com/repos/{REPO}/releases/latest"), None, 20) {
        Ok(j) => match parse_release(&j, deb_arch()) { Some((n, p, _)) => (Some(n), p, None), None => (None, String::new(), Some("réponse inattendue du serveur des versions".into())) },
        Err(e) => (None, String::new(), Some(e)),
    };
    let system = (cfg!(target_os = "linux") && which("apt").is_some())
        .then(|| run_for("apt", &["list", "--upgradable"], 30).ok().map(|o| parse_apt_upgradable(&String::from_utf8_lossy(&o.stdout))).unwrap_or_default());
    Updates { build: build_number(), latest, page, self_update: installed_by_deb() && Path::new(HELPER).exists() && which("pkexec").is_some(), app_update: false, system, error }
}

/// Lumen OS peut se remplacer lui-même : installateur Windows, appli macOS ou AppImage (pas le paquet .deb, mis à jour par apt).
fn app_updatable() -> bool {
    cfg!(any(target_os = "windows", target_os = "macos"))
        || (cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_some() && !installed_by_deb())
}

#[tauri::command]
pub async fn updates_check(app: tauri::AppHandle) -> Result<Updates, String> {
    use tauri_plugin_updater::UpdaterExt;
    let mut u = tauri::async_runtime::spawn_blocking(check).await.map_err(|e| e.to_string())?;
    if !u.self_update && app_updatable() {
        if let Ok(Some(_)) = async { app.updater()?.check().await }.await {
            u.app_update = true;
            u.self_update = true;
        }
    }
    Ok(u)
}

/// Télécharge, vérifie (signature) et installe la nouvelle version, puis relance Lumen OS.
/// Sous Windows, l'installateur ferme Lumen OS et le rouvre lui-même.
async fn app_update(app: &tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;
    let up = app.updater().map_err(|e| e.to_string())?.check().await
        .map_err(|_| "pas de connexion Internet, ou le serveur des versions ne répond pas".to_string())?
        .ok_or("Lumen OS est déjà à jour")?;
    up.download_and_install(|_, _| {}, || {}).await
        .map_err(|e| format!("installation de la nouvelle version impossible ({e})"))?;
    app.restart()
}

/// Empreinte SHA-256 d'un fichier (sha256sum sur Linux).
pub(crate) fn sha256(p: &Path) -> Result<String, String> {
    let out = ok_for("sha256sum", &[&p.to_string_lossy()], 120)?;
    out.split_whitespace().next().map(str::to_string).ok_or_else(|| "empreinte illisible".into())
}

/// Texte minisign rangé en base64 par l'outil de signature de Tauri.
fn minisign_text(b64: &str) -> Option<String> {
    use base64::Engine;
    String::from_utf8(base64::engine::general_purpose::STANDARD.decode(b64.trim()).ok()?).ok()
}

/// Vérifie que le fichier a été signé avec la clé de Lumen OS, pour cette version précise : un paquet plus ancien,
/// même signé, est refusé.
pub fn check_signature(data: &[u8], sig: &str, pubkey: &str, build: u32) -> Result<(), String> {
    let ko = || "la signature du paquet n’est pas celle de Lumen OS : installation annulée".to_string();
    let key = minisign_text(pubkey).and_then(|t| minisign_verify::PublicKey::decode(&t).ok()).ok_or("clé de vérification illisible")?;
    let sig = minisign_text(sig).and_then(|t| minisign_verify::Signature::decode(&t).ok()).ok_or_else(ko)?;
    key.verify(data, &sig, false).map_err(|_| ko())?;
    // Le commentaire est couvert par la signature.
    let want = format!("version:1.1.{build}");
    if sig.trusted_comment().split_whitespace().any(|w| w == want) { Ok(()) } else { Err(ko()) }
}

/// Clé publique de tauri.conf.json, la même que pour Windows, macOS et l'AppImage.
fn pubkey(app: &tauri::AppHandle) -> Option<String> {
    app.config().plugins.0.get("updater")?["pubkey"].as_str().map(str::to_string)
}

/// Clé publique fixée à la compilation : la vérification faite en administrateur ne lit rien que la personne puisse changer.
fn cle_livree() -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).ok()?;
    v["plugins"]["updater"]["pubkey"].as_str().map(str::to_string)
}

/// Numéro d'un paquet d'après sa version (« 1.1.90 »).
fn numero(version: &str) -> Option<u32> { version.strip_prefix("1.1.")?.parse().ok() }

fn verifier(paquet: &[u8], sig: &str, version: &str, cle: &str, actuel: Option<u32>) -> Result<(), String> {
    let n = numero(version).ok_or("version du paquet non reconnue")?;
    if actuel.is_some_and(|a| n <= a) { return Err("ce paquet n’est pas plus récent que la version installée".into()); }
    check_signature(paquet, sig, cle, n)
}

/// « lumen-os --verifier-paquet PAQUET SIGNATURE VERSION », lancé par lumen-maj avec les droits d'administrateur sur sa
/// propre copie : seul un paquet signé par Lumen OS et plus récent s'installe, quel que soit le programme qui le demande.
pub fn client() -> Option<i32> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if a.first().map(String::as_str) != Some("--verifier-paquet") { return None; }
    let r = match a.as_slice() {
        [_, p, sig, version] => std::fs::read(p).map_err(|e| e.to_string())
            .and_then(|d| verifier(&d, sig, version, &cle_livree().ok_or("clé de vérification absente")?, build_number())),
        _ => Err("usage : lumen-os --verifier-paquet PAQUET SIGNATURE VERSION".into()),
    };
    Some(match r { Ok(()) => 0, Err(e) => { eprintln!("{e}"); 2 } })
}

/// Télécharge la nouvelle version de Lumen OS et vérifie qu'elle vient bien de Lumen OS et n'a pas été modifiée.
fn download_lumen(dir: &Path, pubkey: &str) -> Result<(PathBuf, String), String> {
    let j = fetch(&format!("https://api.github.com/repos/{REPO}/releases/latest"), None, 20)?;
    let (n, _, asset) = parse_release(&j, deb_arch()).ok_or("réponse inattendue du serveur des versions")?;
    if build_number().is_some_and(|b| b >= n) { return Err("Lumen OS est déjà à jour".into()); }
    let a = asset.ok_or("aucun paquet pour ce processeur dans la dernière version")?;
    let want = a.sha256.ok_or("empreinte du paquet absente : téléchargement refusé")?;
    let sig = a.sig.ok_or("signature du paquet absente : téléchargement refusé")?;
    let sig = ok_for("curl", &["-fsSL", "--retry", "3", "--max-time", "60", &sig], 200).map_err(|_| "téléchargement de la signature impossible".to_string())?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let p = dir.join(format!("lumen-os_{}_build{n}.deb", deb_arch()));
    ok_for("curl", &["-fsSL", "--retry", "3", "--max-time", "900", "-o", &p.to_string_lossy(), &a.url], 920)
        .map_err(|_| "téléchargement de la nouvelle version impossible".to_string())?;
    if !sha256(&p)?.eq_ignore_ascii_case(&want) {
        let _ = std::fs::remove_file(&p);
        return Err("le fichier téléchargé est abîmé ou modifié : installation annulée".into());
    }
    if let Err(e) = std::fs::read(&p).map_err(|e| e.to_string()).and_then(|d| check_signature(&d, &sig, pubkey, n)) {
        let _ = std::fs::remove_file(&p);
        return Err(e);
    }
    Ok((p, sig.trim().to_string()))
}

/// Installe les mises à jour du système, et la nouvelle version de Lumen OS si `lumen`. Demande le mot de passe une fois.
#[tauri::command]
pub async fn updates_install(app: tauri::AppHandle, lumen: bool) -> Result<(), String> {
    use tauri::Manager;
    if lumen && app_updatable() && !Path::new(HELPER).exists() { return app_update(&app).await; }
    if !cfg!(target_os = "linux") || !Path::new(HELPER).exists() { return Err("les mises à jour se font dans les réglages de l’ordinateur".into()); }
    let key = pubkey(&app).ok_or("clé de vérification absente")?;
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let deb = if lumen { Some(download_lumen(&cache.join("maj"), &key)?) } else { None };
        let mut args = vec![HELPER.to_string(), "installer".into()];
        // Empreinte et signature sont revérifiées par lumen-maj sur sa propre copie : personne n'a pu échanger le paquet
        // entre-temps, et aucun autre programme ne peut lui faire installer le sien.
        if let Some((d, sig)) = &deb { args.extend([d.to_string_lossy().into_owned(), sha256(d)?, sig.clone()]); }
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        let o = run_for("pkexec", &refs, 3600)?;
        if let Some((d, _)) = &deb { let _ = std::fs::remove_file(d); }
        // Applis de la Boutique installées pour l'utilisateur : sans mot de passe.
        if which("flatpak").is_some() { let _ = run_for("flatpak", &["update", "--user", "-y", "--noninteractive"], 1800); }
        match o.status.code() {
            Some(0) => Ok(()),
            Some(126) | Some(127) => Err("mot de passe refusé ou demande annulée".into()),
            _ => {
                let err = String::from_utf8_lossy(&o.stderr);
                let last = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("erreur inconnue").trim().to_string();
                Err(format!("échec de la mise à jour ({last})"))
            }
        }
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lit_la_derniere_version() {
        let j = r#"{"tag_name":"build-15","html_url":"https://x/build-15","assets":[
            {"name":"lumen-os_arm64.deb","browser_download_url":"https://x/a.deb","digest":"sha256:aa"},
            {"name":"lumen-os_amd64.deb.sig","browser_download_url":"https://x/b.deb.sig"},
            {"name":"lumen-os_amd64.deb","browser_download_url":"https://x/b.deb","digest":"sha256:bb"}]}"#;
        assert_eq!(parse_release(j, "amd64"), Some((15, "https://x/build-15".into(), Some(Asset { url: "https://x/b.deb".into(), sha256: Some("bb".into()), sig: Some("https://x/b.deb.sig".into()) }))));
        assert_eq!(parse_release(r#"{"tag_name":"v2","assets":[]}"#, "amd64"), None);
        assert_eq!(parse_release(r#"{"tag_name":"build-3","assets":[]}"#, "amd64").unwrap().2, None);
    }

    #[test]
    fn signature_du_paquet() {
        // Clé d'essai, sans rapport avec celle des versions publiées.
        const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IERBRDcxM0I1RDA1RDIzM0UKUldRK0kxM1F0UlBYMnVDcGlRY3F3SGVXMHl6QTgvdEN6OGtOSkUybDJXcmdGUW5HYW9GbTRkdmsK";
        const SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRK0kxM1F0UlBYMm9DWEdhWkNTR2Q1b1VSNVRXLzUvdjQ1SjBRWFRlbjhEK0Vkc1hDdEs2cnpESmNuZTl3M1JRcm5GcVV3ZXU1RFVXcGhVWlFHT0FqM3pNVzBkV2hGVmdNPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3OTM1NTk4CWZpbGU6ZXNzYWkuZGViCXZlcnNpb246MS4xLjYwCmdCRmwya2hQdEs4QUttQXBLUGdpcjcwOW9aR2NRenN3TnhTbUZSY3RwNDFQWUorT3c2MlJYMlQ1cUdCcVozallIazRHd1RURnZHOTcrMUxEbkV2RUFBPT0K";
        let deb = b"paquet de test\n";
        assert_eq!(check_signature(deb, SIG, KEY, 60), Ok(()));
        assert!(check_signature(b"paquet modifie\n", SIG, KEY, 60).is_err());
        assert!(check_signature(deb, SIG, KEY, 61).is_err());
        assert!(check_signature(deb, "", KEY, 60).is_err());
        assert!(check_signature(deb, SIG, &cle_livree().unwrap(), 60).is_err_and(|e| e.contains("signature")));
        // Ce que lumen-maj demande en administrateur.
        assert_eq!(verifier(deb, SIG, "1.1.60", KEY, Some(59)), Ok(()));
        assert_eq!(verifier(deb, SIG, "1.1.60", KEY, None), Ok(()));
        assert!(verifier(deb, SIG, "1.1.60", KEY, Some(60)).is_err_and(|e| e.contains("récent")), "jamais de retour à une version plus ancienne");
        assert!(verifier(deb, SIG, "1.1.61", KEY, Some(59)).is_err(), "version changée dans le paquet");
        assert!(verifier(b"autre", SIG, "1.1.60", KEY, Some(59)).is_err() && verifier(deb, "", "1.1.60", KEY, Some(59)).is_err());
        for v in ["", "2.0.60", "1.1.60-1", "1.1."] { assert!(verifier(deb, SIG, v, KEY, None).is_err(), "{v}"); }
    }

    #[test]
    fn lit_les_paquets_a_mettre_a_jour() {
        let s = "Listing... Done\nfirefox-esr/stable-security 128.6.0esr-1~deb13u1 amd64 [upgradable from: 128.5.0esr-1]\nlibc6/stable 2.41-12 amd64 [upgradable from: 2.41-11]\n";
        assert_eq!(parse_apt_upgradable(s), vec!["firefox-esr", "libc6"]);
        assert!(parse_apt_upgradable("Listing... Done\n").is_empty());
    }
}
