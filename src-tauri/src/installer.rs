//! Applis Linux venues d'un fichier : paquets .deb et fichiers .AppImage, installés d'un double-clic.
//! - .deb : installé pour tout l'ordinateur par apt, avec le mot de passe d'un administrateur (lumen-admin installer),
//!   qui refuse ce qui remplacerait ou retirerait une partie du système.
//! - .AppImage : pour la personne seule, sans mot de passe. Son contenu est sorti une fois pour toutes (dans un bac à sable)
//!   et rangé dans `app_local_data_dir/appimages/ID` : l'appli s'ouvre vite, sans FUSE, et s'ajoute au menu Démarrer.
//!
//! Rien du fichier n'est exécuté avant la confirmation de la personne et l'analyse de l'antivirus.

use crate::apps_cmd::{split_exec, unescape_value};
use crate::ctl_cmd::{ok_for, run_for, run_with};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Read;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use tauri::Manager;

/// Début de la clé des applis venues d'un .AppImage. Après le dernier point vient le nom que l'appli donne le plus souvent
/// à ses fenêtres : c'est ainsi que la barre les reconnaît (`trouverAppli`).
pub const PREFIXE: &str = "lumen.appimage.";

#[derive(Serialize, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Fichier {
    /// « deb » ou « appimage ».
    pub genre: &'static str,
    pub nom: String,
    pub version: String,
    /// Version déjà installée (.deb).
    pub installee: Option<String>,
    /// Comparée à celle-ci, la version du fichier est : « plus », « moins » ou « meme » ; vide si l'appli n'est pas là.
    pub ordre: &'static str,
    /// Ce même .AppImage est déjà installé : clé de son appli.
    pub cle: Option<String>,
    /// Pourquoi ce fichier ne peut pas être installé ici.
    pub refus: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct Installee {
    /// Appli à ouvrir ; absente si le paquet n'en ajoute pas au menu Démarrer.
    pub cle: Option<String>,
    pub nom: String,
    /// Elle remplace une version déjà installée.
    pub maj: bool,
}

// ---------------------------------------------------------------- Processeur

/// Explique qu'un fichier est fait pour un autre processeur ; None s'il convient. Noms de Debian.
pub fn mauvais_processeur(fichier: &str, ici: &[String]) -> Option<String> {
    if fichier == "all" || ici.iter().any(|a| a == fichier) { return None; }
    let nom = |a: &str| match a { "amd64" => "Intel ou AMD 64 bits", "i386" => "Intel ou AMD 32 bits", "arm64" => "ARM 64 bits", "armhf" | "armel" => "ARM 32 bits", _ => "d’un autre type" }.to_string();
    let moi = ici.first().map(String::as_str).unwrap_or_default();
    let mots = match moi { "arm64" => "« arm64 » ou « aarch64 »", "amd64" => "« amd64 » ou « x86_64 »", _ => moi };
    Some(format!("Ce fichier est fait pour un processeur {}, et cet ordinateur a un processeur {}. Prenez plutôt le fichier marqué {mots}, ou cherchez l’appli dans la Boutique.", nom(fichier), nom(moi)))
}

fn processeur() -> String {
    match std::env::consts::ARCH { "x86_64" => "amd64", "aarch64" => "arm64", "x86" => "i386", "arm" => "armhf", a => a }.into()
}

// ---------------------------------------------------------------- .deb

/// Champs « Nom: valeur » d'un paquet ; les lignes de suite (description longue) sont passées.
pub fn champs(s: &str) -> HashMap<String, String> {
    s.lines().filter(|l| !l.starts_with([' ', '\t'])).filter_map(|l| l.split_once(':')).map(|(k, v)| (k.trim().to_lowercase(), v.trim().to_string())).collect()
}

fn nom_de_paquet(n: &str) -> bool {
    n.len() > 1 && n.len() < 100 && n.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit()) && n.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "+.-".contains(c))
}

/// Lit la fiche d'un paquet, sans rien exécuter de ce qu'il contient.
fn fiche(p: &Path) -> Result<HashMap<String, String>, String> {
    let abime = || "Ce fichier est abîmé, ou son téléchargement n’est pas terminé.".to_string();
    let p = p.to_string_lossy();
    let mut a: Vec<&str> = if crate::av_cmd::sandbox() { vec!["bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp"] } else { vec![] };
    // Le fichier peut être dans /tmp, que le bac à sable remplace par un dossier vide.
    if !a.is_empty() && p.starts_with("/tmp/") { a.extend(["--ro-bind", &p, &p]); }
    a.extend(["dpkg-deb", "-f", &p, "Package", "Version", "Architecture"]);
    let f = champs(&ok_for(a[0], &a[1..], 30).map_err(|_| abime())?);
    if f.get("package").is_some_and(|n| nom_de_paquet(n)) && f.get("version").is_some_and(|v| !v.is_empty()) { Ok(f) } else { Err(abime()) }
}

fn lire_deb(p: &Path) -> Result<Fichier, String> {
    let f = fiche(p)?;
    let (nom, version) = (f["package"].clone(), f["version"].clone());
    let mut ici: Vec<String> = ok_for("dpkg", &["--print-architecture"], 5).unwrap_or_default().split_whitespace().map(String::from).collect();
    ici.extend(ok_for("dpkg", &["--print-foreign-architectures"], 5).unwrap_or_default().split_whitespace().map(String::from));
    let refus = if nom == "lumen-os" { Some("Lumen OS se met à jour dans Paramètres › Mises à jour, qui vérifie d’abord sa signature.".into()) }
        else if crate::retrait::vital(&nom) { Some("Ce paquet remplacerait une partie de Lumen OS : elle se met à jour dans Paramètres › Mises à jour.".into()) }
        else { mauvais_processeur(f.get("architecture").map(String::as_str).unwrap_or_default(), &ici) };
    let installee = ok_for("dpkg-query", &["-W", "-f", "${db:Status-Status} ${Version}\n", &nom], 10).ok().and_then(|s| s.lines().find_map(|l| l.strip_prefix("installed ").map(String::from)));
    let est = |op: &str, v: &str| run_for("dpkg", &["--compare-versions", &version, op, v], 5).is_ok_and(|o| o.status.success());
    let ordre = match &installee { None => "", Some(v) if est("eq", v) => "meme", Some(v) if est("lt", v) => "moins", _ => "plus" };
    Ok(Fichier { genre: "deb", nom, version, installee, ordre, cle: None, refus })
}

/// Applis qu'un paquet installé ajoute au menu Démarrer : fichier .desktop, d'après « dpkg -L ».
pub fn applis_du_paquet(liste: &str) -> Vec<PathBuf> {
    liste.lines().map(str::trim).filter(|l| l.ends_with(".desktop") && ["/usr/share/applications/", "/usr/local/share/applications/"].iter().any(|d| l.starts_with(d))).map(PathBuf::from).collect()
}

fn installer_deb(app: &tauri::AppHandle, p: &Path) -> Result<Installee, String> {
    let f = lire_deb(p)?;
    if let Some(r) = f.refus { return Err(r); }
    // Un partage réseau ou un téléphone n'est lisible que par la personne, pas par l'administrateur : copie d'abord.
    let mut copie = None;
    if p.starts_with("/run") {
        let d = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
        let c = d.join(format!("installer-{}.deb", std::process::id()));
        std::fs::copy(p, &c).map_err(|e| format!("Copie impossible : {e}"))?;
        copie = Some(Provisoire(c));
    }
    let p = copie.as_ref().map_or(p, |c| &c.0);
    // L'empreinte est prise avant l'analyse : lumen-admin n'installe que le fichier qui a été vérifié.
    let sha = crate::maj_cmd::sha256(p)?;
    crate::av_cmd::gate(app, p)?;
    crate::admin_cmd::lancer(&["installer", &p.to_string_lossy(), &sha], 3600, None)?;
    let l = applis_du_paquet(&ok_for("dpkg", &["-L", &f.nom], 10).unwrap_or_default());
    let vue = l.iter().find_map(|d| Some((d, crate::apps_cmd::parse_desktop(&std::fs::read_to_string(d).ok()?)?)));
    Ok(Installee { cle: vue.as_ref().and_then(|(d, _)| Some(d.file_stem()?.to_str()?.to_string())), nom: vue.map_or(f.nom, |(_, e)| e.name), maj: f.installee.is_some() })
}

/// Fichier ou dossier de travail, effacé quoi qu'il arrive.
struct Provisoire(PathBuf);
impl Drop for Provisoire { fn drop(&mut self) { effacer(&self.0); } }

/// Efface un fichier ou un dossier, même si des dossiers y sont protégés en écriture.
fn effacer(p: &Path) {
    if p.is_file() { let _ = std::fs::remove_file(p); return; }
    ouvrir_dossiers(p);
    let _ = std::fs::remove_dir_all(p);
}
/// Rend chaque dossier lisible et modifiable par la personne, sans suivre les liens.
fn ouvrir_dossiers(p: &Path) {
    let Ok(m) = p.symlink_metadata() else { return };
    if !m.is_dir() { return; }
    let mode = m.permissions().mode();
    if mode & 0o700 != 0o700 { let _ = std::fs::set_permissions(p, std::fs::Permissions::from_mode(mode | 0o700)); }
    for e in std::fs::read_dir(p).into_iter().flatten().flatten() { if e.file_type().is_ok_and(|t| t.is_dir()) { ouvrir_dossiers(&e.path()); } }
}

// ---------------------------------------------------------------- .AppImage

/// Processeur visé par un .AppImage, d'après son en-tête (programme ELF marqué « AI » et 2) ; Err s'il est inutilisable.
pub fn entete(b: &[u8]) -> Result<&'static str, String> {
    if b.len() < 20 || !b.starts_with(b"\x7fELF") { return Err("Ce fichier n’est pas une appli .AppImage, ou son téléchargement n’est pas terminé.".into()); }
    if &b[8..10] == b"AI" && b[10] == 1 { return Err("Cette appli .AppImage est d’un format trop ancien. Cherchez une version plus récente, ou l’appli dans la Boutique.".into()); }
    Ok(match u16::from_le_bytes([b[18], b[19]]) { 0x3e => "amd64", 0xb7 => "arm64", 0x03 => "i386", 0x28 => "armhf", _ => "autre" })
}

/// Nom lisible d'un fichier .AppImage, avant de l'avoir ouvert : « Obsidian-1.7.7-arm64.AppImage » → « Obsidian ».
pub fn nom_lisible(fichier: &str) -> String {
    let n = fichier.rsplit_once('.').map_or(fichier, |x| x.0);
    let version = |m: &str| m.trim_start_matches(['v', 'V']).starts_with(|c: char| c.is_ascii_digit());
    let mots: Vec<&str> = n.split(['-', '_', ' ']).filter(|m| !m.is_empty()).collect();
    let fin = mots.iter().skip(1).position(|m| version(m) || ["x86", "amd64", "arm64", "aarch64", "linux", "x64", "latest"].contains(&m.to_lowercase().as_str())).map_or(mots.len(), |i| i + 1);
    let r = mots[..fin].join(" ");
    if r.is_empty() { fichier.into() } else { r }
}

/// Identifiant sûr (nom de dossier et de fichier) tiré du nom du fichier .desktop de l'appli.
pub fn identifiant(s: &str) -> String {
    let t: String = s.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() || "._-".contains(c) { c } else { '-' }).take(80).collect();
    let t = t.trim_matches(['.', '-', '_']).to_string();
    if t.is_empty() { "appli".into() } else { t }
}
/// Identifiant reçu d'un nom de fichier : jamais un chemin.
fn id_sur(s: &str) -> bool { !s.is_empty() && s == identifiant(s) }

#[derive(Serialize, Deserialize, Default, Clone)]
struct Fiche { nom: String, sha256: String, taille: u64 }

fn dossier(app: &tauri::AppHandle) -> Result<PathBuf, String> { Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("appimages")) }
fn menu() -> Option<PathBuf> { crate::apps_cmd::linux_dirs().into_iter().next() }
fn fiche_de(d: &Path) -> Option<Fiche> { match crate::sur::lire_json::<Fiche>(&d.join("fiche.json")) { crate::sur::Lu::Bon(f) | crate::sur::Lu::Abime(Some(f)) => Some(f), _ => None } }

/// Ce même fichier est-il déjà installé ? L'empreinte n'est calculée que si une appli rangée a la même taille.
fn deja(base: &Path, p: &Path) -> Option<(String, String)> {
    let taille = p.metadata().ok()?.len();
    let l: Vec<(String, Fiche)> = std::fs::read_dir(base).ok()?.flatten().filter_map(|e| Some((e.file_name().into_string().ok().filter(|i| id_sur(i))?, fiche_de(&e.path())?)))
        .filter(|(i, f)| f.taille == taille && menu().is_some_and(|m| m.join(format!("{PREFIXE}{i}.desktop")).is_file())).collect();
    if l.is_empty() { return None; }
    let sha = crate::maj_cmd::sha256(p).ok()?;
    l.into_iter().find(|(_, f)| f.sha256 == sha).map(|(i, f)| (i, f.nom))
}

fn lire_appimage(base: &Path, p: &Path) -> Result<Fichier, String> {
    let mut b = [0u8; 20];
    let lu = std::fs::File::open(p).and_then(|mut f| f.read_exact(&mut b));
    let refus = match lu.map_err(|_| "Ce fichier est vide ou illisible.".to_string()).and_then(|_| entete(&b)) {
        Err(e) => Some(e),
        // Un PC 64 bits sait aussi lancer les applis 32 bits.
        Ok("i386") if processeur() == "amd64" => None,
        Ok(a) => mauvais_processeur(a, &[processeur()]),
    };
    let nom = nom_lisible(&p.file_name().unwrap_or_default().to_string_lossy());
    let d = if refus.is_none() { deja(base, p) } else { None };
    Ok(Fichier { genre: "appimage", nom: d.as_ref().map_or(nom, |d| d.1.clone()), cle: d.map(|d| format!("{PREFIXE}{}", d.0)), refus, ..Default::default() })
}

/// Valeurs de la section [Desktop Entry].
fn entree(t: &str) -> HashMap<String, String> {
    let (mut dedans, mut v) = (false, HashMap::new());
    for l in t.lines().map(str::trim) {
        if l.starts_with('[') { dedans = l == "[Desktop Entry]"; continue; }
        if let (true, Some((k, x))) = (dedans, l.split_once('=')) { v.entry(k.trim().to_string()).or_insert_with(|| x.trim().to_string()); }
    }
    v
}

/// Argument d'une ligne Exec, entre guillemets, puis échappé comme toute valeur d'un fichier .desktop.
fn citer(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() { match c { '"' | '`' | '$' | '\\' => { o.push('\\'); o.push(c); } '%' => o.push_str("%%"), c if c.is_control() => {} c => o.push(c) } }
    o.push('"');
    o.replace('\\', "\\\\")
}

/// Raccourci du menu Démarrer pour une appli sortie dans `racine`, d'après celui qu'elle contient.
pub fn raccourci(dedans: &str, racine: &Path, icone: Option<&Path>, nom: &str) -> String {
    let e = entree(dedans);
    let r = racine.to_string_lossy();
    let mut exec = format!("env {} {}", citer(&format!("APPDIR={r}")), citer(&format!("{r}/AppRun")));
    let brut = unescape_value(e.get("Exec").map(String::as_str).unwrap_or_default());
    // Ses options sont gardées, sauf celle qui couperait l'isolement des pages web, qui marche ici.
    for a in split_exec(&brut).iter().skip(1).filter(|a| *a != "--no-sandbox") { exec += " "; exec += &citer(a); }
    // Une appli qui n'annonce rien reçoit quand même le fichier qu'on lui confie.
    exec += ["%F", "%u", "%f"].iter().find(|c| brut.contains(*c)).map_or(" %U", |c| match *c { "%F" => " %F", "%u" => " %u", _ => " %f" });
    let mut o = format!("[Desktop Entry]\nType=Application\nName={nom}\nExec={exec}\nTryExec={r}/AppRun\nTerminal=false\n");
    if let Some(i) = icone { o += &format!("Icon={}\n", i.to_string_lossy()); }
    for k in ["Comment", "Comment[fr]", "GenericName", "GenericName[fr]", "Categories", "Keywords", "MimeType", "StartupWMClass", "StartupNotify"] { if let Some(v) = e.get(k).filter(|v| !v.is_empty()) { o += &format!("{k}={v}\n"); } }
    o
}

/// Élément à la racine de l'appli, liens suivis, jamais hors d'elle.
fn dedans(racine: &Path, p: PathBuf) -> Option<PathBuf> { p.canonicalize().ok().filter(|c| c.is_file() && racine.canonicalize().is_ok_and(|r| c.starts_with(r))) }

fn icone(racine: &Path, nom: &str) -> Option<PathBuf> {
    let theme = if nom.is_empty() || nom.contains('/') { None } else { crate::apps_cmd::fichier_icone(&[racine.join("usr/share/icons")], nom).and_then(|p| dedans(racine, p)) };
    let ok = |p: &PathBuf| crate::apps_cmd::image_url(p).is_some();
    theme.filter(ok).or_else(|| (!nom.contains('/')).then(|| [".svg", ".png", ""].iter().filter_map(|x| dedans(racine, racine.join(format!("{nom}{x}")))).find(ok)).flatten())
        .or_else(|| dedans(racine, racine.join(".DirIcon")).filter(ok))
}

/// Sort le contenu du fichier : c'est le début du .AppImage lui-même qui sait le faire, enfermé sans réseau et sans rien
/// pouvoir lire du dossier personnel ni écrire ailleurs que dans `la`.
fn sortir(copie: &Path, la: &Path) -> Result<(), String> {
    let (c, l) = (copie.to_string_lossy(), la.to_string_lossy());
    let home = std::env::var("HOME").unwrap_or_default();
    let mut a: Vec<&str> = vec![];
    if crate::av_cmd::sandbox() {
        a.extend(["bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp"]);
        if home.len() > 1 { a.extend(["--tmpfs", &home]); }
        a.extend(["--bind", &l, &l, "--chdir", &l, "--"]);
    } else { a.extend(["env", "-C", &l]); }
    a.extend([c.as_ref(), "--appimage-extract"]);
    let o = run_for(a[0], &a[1..], 900)?;
    if o.status.success() && la.join("squashfs-root/AppRun").symlink_metadata().is_ok() { return Ok(()); }
    eprintln!("AppImage : {}", String::from_utf8_lossy(&o.stderr).lines().last().unwrap_or_default());
    Err("Ce fichier est abîmé, ou son téléchargement n’est pas terminé.".into())
}

/// Range l'appli et l'ajoute au menu. `base` : dossier des applis ; `menu` : celui des raccourcis.
fn ranger(base: &Path, menu: &Path, p: &Path) -> Result<Installee, String> {
    static UN: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _un = UN.lock().unwrap_or_else(|e| e.into_inner());
    let err = |e: std::io::Error| format!("Installation impossible : {e}");
    std::fs::create_dir_all(base).map_err(err)?;
    // Restes d'une installation coupée (courant, arrêt).
    for e in std::fs::read_dir(base).map_err(err)?.flatten() { if e.file_name().to_string_lossy().starts_with(".en-cours") { effacer(&e.path()); } }
    let taille = p.metadata().map_err(err)?.len();
    // La copie, et son contenu une fois décompressé.
    let faut = taille.saturating_mul(5) + (50 << 20);
    if crate::versions::libre(base).is_some_and(|l| l.0 < faut) { return Err(format!("Pas assez de place : il faut environ {} Mo libres.", faut >> 20)); }
    let t = Provisoire(base.join(".en-cours"));
    std::fs::create_dir(&t.0).map_err(err)?;
    let copie = t.0.join("fichier");
    std::fs::copy(p, &copie).map_err(err)?;
    std::fs::set_permissions(&copie, std::fs::Permissions::from_mode(0o700)).map_err(err)?;
    let sha = crate::maj_cmd::sha256(&copie)?;
    sortir(&copie, &t.0)?;
    std::fs::remove_file(&copie).map_err(err)?;
    let sorti = t.0.join("squashfs-root");
    ouvrir_dossiers(&sorti);

    let desktop = std::fs::read_dir(&sorti).map_err(err)?.flatten().map(|e| e.path()).filter(|q| q.extension().is_some_and(|x| x == "desktop")).min();
    let texte = desktop.as_ref().and_then(|q| dedans(&sorti, q.clone())).and_then(|q| std::fs::read_to_string(q).ok()).unwrap_or_default();
    let e = entree(&texte);
    let nom = e.get("Name[fr]").or_else(|| e.get("Name")).filter(|n| !n.is_empty()).cloned().unwrap_or_else(|| nom_lisible(&p.file_name().unwrap_or_default().to_string_lossy()));
    let souche = identifiant(&desktop.and_then(|q| Some(q.file_stem()?.to_string_lossy().into_owned())).unwrap_or_else(|| nom.clone()));
    // La même appli est remplacée ; une autre, qui porterait le même identifiant, est rangée à côté.
    let id = (1..100).map(|n| if n == 1 { souche.clone() } else { format!("{souche}-{n}") })
        .find(|i| fiche_de(&base.join(i)).is_none_or(|f| f.nom == nom)).ok_or("Installation impossible : trop d’applis du même nom.")?;

    let neuf = t.0.join("pret");
    std::fs::create_dir(&neuf).map_err(err)?;
    std::fs::rename(&sorti, neuf.join("appli")).map_err(err)?;
    crate::sur::ecrire_json(&neuf.join("fiche.json"), &Fiche { nom: nom.clone(), sha256: sha, taille })?;
    let place = base.join(&id);
    let maj = place.exists();
    if maj { std::fs::rename(&place, t.0.join("ancien")).map_err(err)?; }
    if let Err(e) = std::fs::rename(&neuf, &place) { let _ = std::fs::rename(t.0.join("ancien"), &place); return Err(err(e)); }

    let racine = place.join("appli");
    let ico = icone(&racine, &unescape_value(e.get("Icon").map(String::as_str).unwrap_or_default()));
    std::fs::create_dir_all(menu).map_err(err)?;
    crate::sur::ecrire(&menu.join(format!("{PREFIXE}{id}.desktop")), raccourci(&texte, &racine, ico.as_deref(), &nom).as_bytes(), None).map_err(err)?;
    annoncer(menu);
    Ok(Installee { cle: Some(format!("{PREFIXE}{id}")), nom, maj })
}

/// Les autres applis apprennent quels fichiers et liens celle-ci sait ouvrir.
fn annoncer(menu: &Path) { if crate::exe_cmd::which("update-desktop-database").is_some() { let _ = run_with("update-desktop-database", &["-q", &menu.to_string_lossy()], 20, None); } }

/// Identifiant d'une appli venue d'un .AppImage, d'après son raccourci.
pub fn id_du_raccourci(f: &Path) -> Option<String> { f.file_name()?.to_str()?.strip_prefix(PREFIXE)?.strip_suffix(".desktop").filter(|i| id_sur(i)).map(String::from) }

fn oter(base: &Path, menu: &Path, id: &str) -> Result<(), String> {
    if !id_sur(id) { return Err("appli inconnue".into()); }
    std::fs::remove_file(menu.join(format!("{PREFIXE}{id}.desktop"))).map_err(|e| format!("Désinstallation impossible : {e}"))?;
    effacer(&base.join(id));
    annoncer(menu);
    Ok(())
}
/// Retire l'appli et son raccourci ; ses réglages et les documents de la personne restent.
pub fn retirer(app: &tauri::AppHandle, id: &str) -> Result<(), String> { oter(&dossier(app)?, &menu().ok_or("dossier du menu introuvable")?, id) }

// ---------------------------------------------------------------- Commandes

fn genre(p: &Path) -> Option<&'static str> {
    let e = p.extension()?.to_str()?;
    if e.eq_ignore_ascii_case("deb") { Some("deb") } else if e.eq_ignore_ascii_case("appimage") { Some("appimage") } else { None }
}

/// Ce que contient un fichier .deb ou .AppImage, et s'il peut être installé ici.
#[tauri::command]
pub async fn paquet_lire(app: tauri::AppHandle, path: String) -> Result<Fichier, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = crate::files_cmd::resolve(&app, &path)?;
        match genre(&p) {
            Some("deb") if !crate::admin_cmd::available() => Err("Les applis .deb s’installent ainsi seulement dans la session Lumen OS.".into()),
            Some("deb") => lire_deb(&p),
            Some(_) => lire_appimage(&dossier(&app)?, &p),
            None => Err("Ce fichier n’est pas une appli .deb ou .AppImage.".into()),
        }
    }).await.map_err(|e| e.to_string())?
}

/// Installe un fichier .deb (mot de passe demandé) ou .AppImage, après l'antivirus.
#[tauri::command]
pub async fn paquet_installer(app: tauri::AppHandle, path: String) -> Result<Installee, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = crate::files_cmd::resolve(&app, &path)?;
        if genre(&p) == Some("deb") {
            if !crate::admin_cmd::available() { return Err("Les applis .deb s’installent ainsi seulement dans la session Lumen OS.".into()); }
            return installer_deb(&app, &p);
        }
        if genre(&p).is_none() { return Err("Ce fichier n’est pas une appli .deb ou .AppImage.".into()); }
        let base = dossier(&app)?;
        if let Some(r) = lire_appimage(&base, &p)?.refus { return Err(r); }
        crate::av_cmd::gate(&app, &p)?;
        ranger(&base, &menu().ok_or("dossier du menu introuvable")?, &p)
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn processeurs() {
        let arm = ["arm64".to_string()];
        assert!(mauvais_processeur("arm64", &arm).is_none() && mauvais_processeur("all", &arm).is_none());
        let m = mauvais_processeur("amd64", &arm).unwrap();
        assert!(m.contains("Intel ou AMD 64 bits") && m.contains("« arm64 »") && m.contains("Boutique"), "{m}");
        assert!(mauvais_processeur("i386", &["amd64".into(), "i386".into()]).is_none());
        assert!(mauvais_processeur("arm64", &["amd64".into(), "i386".into()]).unwrap().contains("« amd64 »"));
    }

    #[test]
    fn fiche_d_un_paquet() {
        let c = champs("Package: code\nVersion: 1:2.0-3\nDescription: Éditeur\n Suite: non\n");
        assert_eq!((c["package"].as_str(), c["version"].as_str(), c.contains_key("suite")), ("code", "1:2.0-3", false));
        assert!(nom_de_paquet("libstdc++6") && !nom_de_paquet("--purge") && !nom_de_paquet("a b") && !nom_de_paquet(""));
        assert_eq!(applis_du_paquet("/.\n/usr/share/applications/code.desktop\n/opt/x/y.desktop\n/usr/bin/code\n"), [PathBuf::from("/usr/share/applications/code.desktop")]);
    }

    #[test]
    fn entete_appimage() {
        let mut b = *b"\x7fELF\x02\x01\x01\x00AI\x02\x00\x00\x00\x00\x00\x02\x00\xb7\x00";
        assert_eq!(entete(&b).unwrap(), "arm64");
        b[18] = 0x3e; assert_eq!(entete(&b).unwrap(), "amd64");
        b[10] = 1; assert!(entete(&b).unwrap_err().contains("trop ancien"));
        assert!(entete(b"<!DOCTYPE html><html><head>").is_err() && entete(b"").is_err());
    }

    #[test]
    fn noms_et_identifiants() {
        for (f, n) in [("Obsidian-1.7.7-arm64.AppImage", "Obsidian"), ("LM_Studio-0.3.AppImage", "LM Studio"), ("nvim-linux-x86_64.appimage", "nvim"), ("Ma belle appli.AppImage", "Ma belle appli"), ("krita-v5.AppImage", "krita")] { assert_eq!(nom_lisible(f), n); }
        assert_eq!(identifiant("org.kde.Krita"), "org.kde.krita");
        assert_eq!(identifiant("../../Été $x"), "t---x");
        assert_eq!(identifiant("///"), "appli");
        assert!(id_sur("obsidian") && !id_sur("../x") && !id_sur("..") && !id_sur("") && !id_sur("a/b"));
        assert_eq!(id_du_raccourci(Path::new("/h/lumen.appimage.org.kde.krita.desktop")).as_deref(), Some("org.kde.krita"));
        assert_eq!(id_du_raccourci(Path::new("/h/krita.desktop")), None);
    }

    #[test]
    fn raccourci_du_menu() {
        let r = Path::new("/home/zoé d/100% $x/appli");
        let t = raccourci("[Desktop Entry]\nName=Éditeur\nExec=AppRun --no-sandbox --mode \"a b\" %F\nMimeType=text/plain;\nStartupWMClass=editeur\nNoDisplay=true\n[Desktop Action x]\nExec=non\nComment=non\n", r, Some(Path::new("/i.png")), "Éditeur");
        // Relu comme le fait le menu Démarrer : le chemin revient intact.
        let e = crate::apps_cmd::parse_desktop(&t.replace("TryExec=", "X-Essai=")).unwrap();
        assert_eq!(e.run, ["env", "APPDIR=/home/zoé d/100% $x/appli", "/home/zoé d/100% $x/appli/AppRun", "--mode", "a b"]);
        assert_eq!((e.name.as_str(), e.icon.as_str(), e.wm.as_str()), ("Éditeur", "/i.png", "editeur"));
        assert!(t.contains("%F\n") && t.contains("MimeType=text/plain;") && !t.contains("no-sandbox") && !t.contains("Comment"), "{t}");
        assert!(crate::defaut_cmd::commande(&unescape_value(entree(&t)["Exec"].as_str()), "/x y.txt").ends_with(&["a b".into(), "/x y.txt".into()]));
        assert!(raccourci("", r, None, "X").contains("AppRun\" %U\n"));
    }

    /// Une petite appli .AppImage d'essai : un programme qui se comporte comme le vrai début de ces fichiers.
    #[test]
    fn range_remplace_et_retire() {
        let t = tempfile::tempdir().unwrap();
        let (base, menu) = (t.path().join("applis"), t.path().join("menu"));
        let faux = |nom: &str, appli: &str| {
            let f = t.path().join(nom);
            std::fs::write(&f, format!("#!/bin/sh\n[ \"$1\" = --appimage-extract ] || exit 1\nmkdir -p squashfs-root/lib\ncd squashfs-root\necho '#!/bin/sh' > AppRun; chmod 755 AppRun\nprintf '\\211PNG{nom}' > truc.png\nprintf '[Desktop Entry]\\nType=Application\\nName={appli}\\nExec=AppRun\\nIcon=truc\\n' > truc.desktop\necho x > lib/x; chmod 555 lib\n")).unwrap();
            f
        };
        let un = faux("un", "Truc");
        let i = ranger(&base, &menu, &un).unwrap();
        assert_eq!((i.cle.as_deref(), i.nom.as_str(), i.maj), (Some("lumen.appimage.truc"), "Truc", false));
        let e = crate::apps_cmd::parse_desktop(&std::fs::read_to_string(menu.join("lumen.appimage.truc.desktop")).unwrap()).unwrap();
        assert!(e.icon.ends_with("truc.png") && Path::new(e.run.last().unwrap()).is_file());
        // Une version plus récente remplace l'ancienne ; une autre appli du même identifiant est rangée à côté.
        assert!(ranger(&base, &menu, &faux("deux", "Truc")).unwrap().maj);
        assert!(std::fs::read(base.join("truc/appli/truc.png")).unwrap().ends_with(b"deux"));
        assert_eq!(ranger(&base, &menu, &faux("trois", "Autre")).unwrap().cle.as_deref(), Some("lumen.appimage.truc-2"));
        // Un fichier abîmé ne laisse rien et ne touche pas à ce qui marche.
        let casse = t.path().join("casse"); std::fs::write(&casse, "#!/bin/sh\nexit 1\n").unwrap();
        assert!(ranger(&base, &menu, &casse).is_err());
        assert_eq!(std::fs::read_dir(&base).unwrap().count(), 2);
        oter(&base, &menu, "truc").unwrap();
        assert!(!base.join("truc").exists() && !menu.join("lumen.appimage.truc.desktop").exists() && base.join("truc-2").exists());
        assert!(oter(&base, &menu, "../menu").is_err());
    }

    /// Vrai fichier : LUMEN_APPIMAGE=/chemin/X.AppImage cargo test --lib -- --ignored vraie_appimage --nocapture
    #[test]
    #[ignore]
    fn vraie_appimage() {
        let p = PathBuf::from(std::env::var("LUMEN_APPIMAGE").expect("LUMEN_APPIMAGE"));
        let t = tempfile::tempdir().unwrap();
        let (base, menu) = (t.path().join("applis"), t.path().join("menu"));
        assert_eq!(lire_appimage(&base, &p).unwrap().refus, None);
        let i = ranger(&base, &menu, &p).unwrap();
        let d = std::fs::read_to_string(menu.join(format!("{}.desktop", i.cle.unwrap()))).unwrap();
        println!("{}\n{d}", i.nom);
        assert!(entree(&d).contains_key("Icon"));
    }
}
