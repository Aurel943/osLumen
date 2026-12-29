//! Écritures sûres : un fichier n'est jamais vidé avant que son nouveau contenu soit entier sur le disque.
//!
//! - `ecrire` : à côté, sous un nom provisoire, puis à la place de l'ancien d'un seul coup. Disque plein, coupure de
//!   courant ou plantage : l'ancien contenu reste intact.
//! - `lire_json` : les fichiers où Lumen range ses propres données. Le dernier état lisible est gardé à côté (`.secours`) ;
//!   un fichier abîmé est mis de côté (`.abime`) au lieu d'être remplacé par un fichier vide.

use serde::{de::DeserializeOwned, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Seek, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime};

static NUMERO: AtomicU32 = AtomicU32::new(0);
const DEBUT: &str = ".lumen-";

/// Début d'un nom, sans dépasser `max` octets ni couper une lettre (un nom de fichier est limité en octets, pas en lettres).
pub fn tronquer(s: &str, max: usize) -> &str {
    let mut n = max.min(s.len());
    while !s.is_char_boundary(n) { n -= 1; }
    &s[..n]
}
/// Nom provisoire caché, à côté de `p` ; jamais deux fois le même.
pub fn provisoire(p: &Path) -> PathBuf {
    let nom = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    p.with_file_name(format!("{DEBUT}{}-{}-{}", std::process::id(), NUMERO.fetch_add(1, Ordering::Relaxed), tronquer(&nom, 100)))
}
/// Reste d'une écriture ou d'une copie interrompue ? Rend le numéro du programme qui l'avait commencée.
fn auteur(nom: &str) -> Option<u32> { nom.strip_prefix(DEBUT)?.split_once('-')?.0.parse().ok() }
/// Retire d'un dossier les fichiers provisoires qu'un arrêt brutal y a laissés, jamais ceux d'une opération en cours.
pub fn nettoyer(dir: &Path) {
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        let nom = e.file_name(); let nom = nom.to_string_lossy();
        let vieux = |h: u64| e.metadata().and_then(|m| m.modified()).is_ok_and(|t| SystemTime::now().duration_since(t).is_ok_and(|d| d > Duration::from_secs(h * 3600)));
        let reste = match auteur(&nom) {
            Some(n) => n != std::process::id() && (!Path::new(&format!("/proc/{n}")).exists() || vieux(24)),
            None => (nom.starts_with(".telephone-") && nom.ends_with(".part") || nom.starts_with(".Sauvegarde") && nom.ends_with(".partiel")) && vieux(1),
        };
        if !reste { continue; }
        let p = e.path();
        let _ = if e.file_type().is_ok_and(|t| t.is_dir()) { fs::remove_dir_all(p) } else { fs::remove_file(p) };
    }
}

fn droits(f: &File, mode: Option<u32>) -> io::Result<()> {
    #[cfg(unix)]
    if let Some(m) = mode { use std::os::unix::fs::PermissionsExt; f.set_permissions(fs::Permissions::from_mode(m))?; }
    let _ = (f, mode);
    Ok(())
}
/// Le renommage lui-même est écrit sur le disque (au mieux : tous les systèmes de fichiers ne le permettent pas).
pub fn sync_dossier(p: &Path) { if let Some(d) = p.parent() { if let Ok(d) = File::open(d) { let _ = d.sync_all(); } } }

/// Dossier d'arrivée d'une copie, ouvert avant elle : `vider` attend que tout ce que son disque a reçu soit vraiment écrit,
/// et dit si une écriture a raté depuis l'ouverture. Sans ça, « terminé » voudrait seulement dire « en mémoire ».
pub struct Disque(File);
impl Disque {
    pub fn ouvrir(dir: &Path) -> io::Result<Disque> { File::open(dir).map(Disque) }
    pub fn vider(&self) -> io::Result<()> {
        #[cfg(target_os = "linux")]
        // SAFETY : descripteur ouvert, à nous.
        if unsafe { libc::syncfs(std::os::fd::AsRawFd::as_raw_fd(&self.0)) } != 0 {
            let e = io::Error::last_os_error();
            // Certains disques en réseau ne connaissent pas cet ordre.
            if !matches!(e.raw_os_error(), Some(libc::ENOSYS | libc::EINVAL | libc::EOPNOTSUPP)) { return Err(e); }
        }
        #[cfg(not(target_os = "linux"))]
        let _ = self.0.sync_all();
        Ok(())
    }
}

/// Écriture directe, pour un appareil qui n'accepte rien d'autre (téléphone).
pub fn d_un_bloc(p: &Path, b: &[u8]) -> io::Result<()> {
    let mut f = OpenOptions::new().write(true).create(true).truncate(true).open(p)?;
    f.write_all(b)?; f.sync_all()
}
/// Change un fichier sans pouvoir passer par un nom provisoire. La place est retenue avant de toucher au contenu, et
/// l'ancien est remis si l'écriture échoue quand même. Seule une coupure de courant à cet instant peut l'abîmer.
fn sur_place(p: &Path, b: &[u8]) -> io::Result<()> {
    let ancien = fs::read(p)?;
    let mut f = OpenOptions::new().write(true).open(p)?;
    let remettre = |f: &mut File, avec: bool| { let _ = f.rewind().and_then(|()| if avec { f.write_all(&ancien) } else { Ok(()) }).and_then(|()| f.set_len(ancien.len() as u64)).and_then(|()| f.sync_all()); };
    #[cfg(target_os = "linux")]
    // SAFETY : descripteur ouvert, à nous. Un disque qui ne sait pas retenir de la place est essayé quand même.
    if !b.is_empty() && unsafe { libc::fallocate(std::os::fd::AsRawFd::as_raw_fd(&f), 0, 0, b.len() as libc::off_t) } != 0 {
        let e = io::Error::last_os_error();
        if matches!(e.raw_os_error(), Some(libc::ENOSPC | libc::EDQUOT | libc::EFBIG)) { remettre(&mut f, false); return Err(e); }
    }
    let r = f.write_all(b).and_then(|()| f.set_len(b.len() as u64)).and_then(|()| f.sync_all());
    if r.is_err() { remettre(&mut f, true); }
    r
}
/// Remplace le contenu de `p` (ou le crée) d'un seul coup. `mode` : droits d'un nouveau fichier ; ceux d'un fichier
/// existant sont conservés. Un lien symbolique reste un lien : c'est le fichier qu'il montre qui change.
pub fn ecrire(p: &Path, b: &[u8], mode: Option<u32>) -> io::Result<()> {
    let p = if p.is_symlink() { &p.canonicalize()? } else { p };
    let avant = fs::metadata(p).ok();
    if let Some(m) = &avant {
        if m.is_dir() { return Err(io::Error::from(io::ErrorKind::IsADirectory)); }
        // Protégé en écriture : le renommage passerait outre.
        OpenOptions::new().write(true).open(p)?;
        // Fichier à plusieurs noms (liens durs) : tous doivent changer ensemble.
        #[cfg(unix)]
        if std::os::unix::fs::MetadataExt::nlink(m) > 1 { return sur_place(p, b); }
    }
    let tmp = provisoire(p);
    let mut f = match OpenOptions::new().write(true).create_new(true).open(&tmp) {
        Ok(f) => f,
        // Dossier protégé, ou appareil sans nom provisoire (téléphone) : il ne reste que l'écriture directe.
        Err(e) if avant.is_some() && !matches!(e.kind(), io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded | io::ErrorKind::NotFound) => return sur_place(p, b),
        Err(e) => return Err(e),
    };
    #[cfg(unix)]
    let mode = avant.as_ref().map(|m| std::os::unix::fs::PermissionsExt::mode(&m.permissions()) & 0o7777).or(mode);
    let r = f.write_all(b).and_then(|()| { let _ = droits(&f, mode); f.sync_all() });
    drop(f);
    if let Err(e) = r.and_then(|()| fs::rename(&tmp, p)) { let _ = fs::remove_file(&tmp); return Err(e); }
    sync_dossier(p);
    Ok(())
}

fn voisin(p: &Path, fin: &str) -> PathBuf { let mut n = p.as_os_str().to_owned(); n.push(fin); n.into() }

/// Données de Lumen, lisibles par la personne seulement.
pub fn ecrire_json<T: Serialize + ?Sized>(p: &Path, v: &T) -> Result<(), String> {
    if let Some(d) = p.parent() { fs::create_dir_all(d).map_err(|e| e.to_string())?; }
    ecrire(p, &serde_json::to_vec(v).map_err(|e| e.to_string())?, Some(0o600)).map_err(|e| crate::files_cmd::io_text(&e))
}
/// Ce que donne la lecture d'un fichier de données.
#[derive(Debug, PartialEq)]
pub enum Lu<T> { /** Aucun fichier : première utilisation. */ Rien, Bon(T), /** Abîmé : le dernier état lisible, s'il y en a un. */ Abime(Option<T>), /** Présent, mais que le disque ne donne pas. */ Illisible(String) }
/// Lit un fichier de données. Un fichier abîmé est mis de côté, jamais effacé ; un fichier sain est copié en secours.
pub fn lire_json<T: DeserializeOwned>(p: &Path) -> Lu<T> {
    let b = match fs::read(p) { Ok(b) => b, Err(e) if e.kind() == io::ErrorKind::NotFound => return Lu::Rien, Err(e) => return Lu::Illisible(e.to_string()) };
    let secours = voisin(p, ".secours");
    if let Ok(v) = serde_json::from_slice(&b) {
        if fs::read(&secours).ok().as_deref() != Some(&b[..]) { let _ = ecrire(&secours, &b, Some(0o600)); }
        return Lu::Bon(v);
    }
    let _ = fs::rename(p, voisin(p, ".abime"));
    let v = fs::read(&secours).ok().and_then(|b| serde_json::from_slice(&b).ok().map(|v| (v, b)));
    Lu::Abime(v.map(|(v, b)| { let _ = ecrire(p, &b, Some(0o600)); v }))
}
/// Comme `lire_json`, quand seul le contenu compte.
pub fn lire_ou_defaut<T: DeserializeOwned + Default>(p: &Path) -> T { match lire_json(p) { Lu::Bon(v) | Lu::Abime(Some(v)) => v, _ => T::default() } }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remplace_sans_jamais_vider() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("lettre.txt");
        ecrire(&p, b"un", None).unwrap();
        ecrire(&p, b"deux", None).unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"deux");
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1);
        assert!(ecrire(d.path(), b"x", None).is_err());
        assert!(ecrire(&d.path().join("absent/x"), b"x", None).is_err());
    }

    /// Disque plein imité par la taille maximale d'un fichier, dans un programme à part (la limite vaut pour tout le programme).
    #[cfg(target_os = "linux")]
    #[test]
    fn disque_plein_l_ancien_reste() {
        if let Ok(p) = std::env::var("LUMEN_ESSAI_PLEIN") {
            // SAFETY : appels simples, dans un programme d'essai.
            unsafe { libc::signal(libc::SIGXFSZ, libc::SIG_IGN); let l = libc::rlimit { rlim_cur: 1000, rlim_max: 1000 }; libc::setrlimit(libc::RLIMIT_FSIZE, &l); }
            for f in [p, std::env::var("LUMEN_ESSAI_DUR").unwrap()] { assert!(ecrire(Path::new(&f), &[b'x'; 5000], None).is_err()); }
            return;
        }
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("lettre.txt");
        fs::write(&p, "précieux").unwrap();
        // Fichier à deux noms : il est écrit sur place, et l'ancien contenu doit rester aussi.
        let dur = d.path().join("dur.txt");
        fs::write(&dur, "double").unwrap(); fs::hard_link(&dur, d.path().join("autre.txt")).unwrap();
        let s = std::process::Command::new(std::env::current_exe().unwrap()).args(["disque_plein_l_ancien_reste", "--test-threads=1"]).env("LUMEN_ESSAI_PLEIN", &p).env("LUMEN_ESSAI_DUR", &dur).stdout(std::process::Stdio::null()).status().unwrap();
        assert!(s.success());
        assert_eq!(fs::read_to_string(&p).unwrap(), "précieux");
        assert_eq!(fs::read_to_string(d.path().join("autre.txt")).unwrap(), "double");
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 3);
    }

    #[cfg(unix)]
    #[test]
    fn droits_et_liens_gardes() {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        let d = tempfile::tempdir().unwrap();
        let (p, l, dur) = (d.path().join("outil.sh"), d.path().join("lien"), d.path().join("dur"));
        fs::write(&p, "a").unwrap(); fs::set_permissions(&p, fs::Permissions::from_mode(0o750)).unwrap();
        std::os::unix::fs::symlink(&p, &l).unwrap();
        ecrire(&l, b"b", None).unwrap();
        assert!(l.is_symlink() && fs::read(&p).unwrap() == b"b");
        assert_eq!(p.metadata().unwrap().mode() & 0o777, 0o750);
        fs::hard_link(&p, &dur).unwrap();
        ecrire(&p, b"c", None).unwrap();
        assert_eq!(fs::read(&dur).unwrap(), b"c");
        // SAFETY : geteuid n'échoue jamais. L'administrateur écrit partout : rien à vérifier avec lui.
        if unsafe { libc::geteuid() } != 0 {
            fs::remove_file(&dur).unwrap(); fs::set_permissions(&p, fs::Permissions::from_mode(0o444)).unwrap();
            assert!(ecrire(&p, b"d", None).is_err() && fs::read(&p).unwrap() == b"c");
        }
    }

    #[test]
    fn un_fichier_abime_n_est_jamais_perdu() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("x.json");
        assert_eq!(lire_json::<Vec<u8>>(&p), Lu::Rien);
        ecrire_json(&p, &[1u8, 2]).unwrap();
        assert_eq!(lire_json::<Vec<u8>>(&p), Lu::Bon(vec![1, 2]));
        fs::write(&p, "[1, 2, 3").unwrap();
        assert_eq!(lire_json::<Vec<u8>>(&p), Lu::Abime(Some(vec![1, 2])));
        assert_eq!(fs::read_to_string(d.path().join("x.json.abime")).unwrap(), "[1, 2, 3");
        assert_eq!(lire_ou_defaut::<Vec<u8>>(&p), vec![1, 2]);
        fs::write(&p, "").unwrap(); fs::remove_file(d.path().join("x.json.secours")).unwrap();
        assert_eq!(lire_json::<Vec<u8>>(&p), Lu::Abime(None));
    }

    #[test]
    fn noms_longs_et_restes() {
        assert_eq!(tronquer("éé", 3), "é");
        assert!(provisoire(Path::new(&format!("/a/{}", "😀".repeat(60)))).file_name().unwrap().len() < 200);
        let d = tempfile::tempdir().unwrap();
        let (mort, vif) = (d.path().join(".lumen-999999999-0-x"), provisoire(&d.path().join("y")));
        fs::create_dir_all(mort.join("z")).unwrap(); fs::write(&vif, "").unwrap(); fs::write(d.path().join(".lumen-notes"), "").unwrap();
        nettoyer(d.path());
        assert!(!mort.exists() && vif.exists() && d.path().join(".lumen-notes").exists());
    }
}
