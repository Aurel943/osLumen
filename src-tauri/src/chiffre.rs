//! Sauvegardes chiffrées (.lumensav) : l'archive .zip habituelle, chiffrée au fil de l'eau par un mot de passe.
//!
//! - Clé : Argon2id (64 Mo, 3 tours) ; chaque fichier a la sienne, dérivée par HKDF d'un identifiant au hasard.
//! - Contenu : tranches de 64 Kio en AES-256-GCM. Le numéro de la tranche et la marque « dernière » entrent dans le
//!   calcul : une archive coupée, modifiée ou réordonnée est refusée.
//! - Lecture à n'importe quel endroit, sans tout déchiffrer : l'archive reste rapide à parcourir.
//!
//! La clé (pas le mot de passe) est gardée dans le dossier de l'appli, lisible par le compte seul, pour les
//! sauvegardes automatiques ; les fichiers qu'elle protège sont déjà lisibles sur cet ordinateur. Sur un autre
//! ordinateur, ou après une réinstallation, le mot de passe est demandé.

use argon2::{Algorithm, Argon2, Params, Version};
use base64::prelude::{Engine, BASE64_STANDARD as B64};
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};
use ring::hkdf;
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use std::io::{Error, ErrorKind, Read, Result as Io, Seek, SeekFrom, Write};
use std::path::Path;

pub const EXT: &str = "lumensav";
const MAGIE: &[u8; 8] = b"LUMENSAV";
const ENTETE: usize = 52;
const TRANCHE: usize = 64 * 1024;
const SCEAU: usize = 16;
/// Mémoire (Kio) et tours d'Argon2id.
const M: u32 = 64 * 1024;
const T: u32 = 3;

/// Clé dérivée du mot de passe, avec de quoi la retrouver.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct Cle { m: u32, t: u32, sel: String, cle: String }

fn hasard<const N: usize>() -> Result<[u8; N], String> {
    let mut b = [0; N];
    SystemRandom::new().fill(&mut b).map_err(|_| "pas de hasard disponible")?;
    Ok(b)
}
fn deriver(mdp: &str, sel: &[u8], m: u32, t: u32) -> Result<Cle, String> {
    // Les paramètres viennent du fichier : une archive piégée ne doit pas réclamer 4 To de mémoire.
    if !(8..=1 << 20).contains(&m) || !(1..=20).contains(&t) { return Err("sauvegarde illisible".into()); }
    let mut k = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, Params::new(m, t, 1, Some(32)).map_err(|e| e.to_string())?)
        .hash_password_into(mdp.as_bytes(), sel, &mut k).map_err(|e| e.to_string())?;
    Ok(Cle { m, t, sel: B64.encode(sel), cle: B64.encode(k) })
}
pub fn nouvelle(mdp: &str) -> Result<Cle, String> { deriver(mdp, &hasard::<16>()?, M, T) }

impl Cle {
    fn octets(&self) -> Result<(Vec<u8>, Vec<u8>), String> {
        let d = |s: &str| B64.decode(s).map_err(|_| "clé de sauvegarde abîmée".to_string());
        let (s, k) = (d(&self.sel)?, d(&self.cle)?);
        if s.len() != 16 || k.len() != 32 { return Err("clé de sauvegarde abîmée".into()); }
        Ok((s, k))
    }
}

/// Clé propre à un fichier : dépend de tout son en-tête.
fn du_fichier(k: &[u8], entete: &[u8]) -> LessSafeKey {
    let prk = hkdf::Salt::new(hkdf::HKDF_SHA256, &entete[36..52]).extract(k);
    let info = [entete];
    let okm = prk.expand(&info, &AES_256_GCM).expect("longueur de clé fixe");
    LessSafeKey::new(UnboundKey::from(okm))
}
fn nonce(i: u64, dernier: bool) -> Nonce {
    let mut n = [0u8; 12];
    n[..8].copy_from_slice(&i.to_le_bytes());
    n[8] = dernier as u8;
    Nonce::assume_unique_for_key(n)
}

/// Écrit en chiffrant ; `finir` ferme le fichier avec la tranche marquée « dernière ».
pub struct Ecrivain<W: Write> { w: W, cle: LessSafeKey, tampon: Vec<u8>, i: u64 }

impl<W: Write> Ecrivain<W> {
    pub fn nouveau(mut w: W, c: &Cle) -> Result<Self, String> {
        let (sel, k) = c.octets()?;
        let mut e = Vec::with_capacity(ENTETE);
        e.extend(MAGIE); e.extend([1, 0, 0, 0]); e.extend(c.m.to_le_bytes()); e.extend(c.t.to_le_bytes()); e.extend(&sel); e.extend(hasard::<16>()?);
        w.write_all(&e).map_err(|e| crate::files_cmd::io_text(&e))?;
        Ok(Ecrivain { w, cle: du_fichier(&k, &e), tampon: Vec::with_capacity(TRANCHE + SCEAU), i: 0 })
    }
    fn tranche(&mut self, dernier: bool) -> Io<()> {
        self.cle.seal_in_place_append_tag(nonce(self.i, dernier), Aad::empty(), &mut self.tampon).map_err(|_| Error::other("chiffrement impossible"))?;
        self.w.write_all(&self.tampon)?;
        self.tampon.clear();
        self.i += 1;
        Ok(())
    }
    pub fn finir(mut self) -> Io<W> { self.tranche(true)?; self.w.flush()?; Ok(self.w) }
}
impl<W: Write> Write for Ecrivain<W> {
    fn write(&mut self, b: &[u8]) -> Io<usize> {
        // Une tranche pleine attend la suite : on ne sait qu'alors qu'elle n'est pas la dernière.
        if self.tampon.len() == TRANCHE { self.tranche(false)?; }
        let n = b.len().min(TRANCHE - self.tampon.len());
        self.tampon.extend_from_slice(&b[..n]);
        Ok(n)
    }
    fn flush(&mut self) -> Io<()> { Ok(()) }
}

/// Lit une sauvegarde chiffrée comme si elle ne l'était pas.
pub struct Lecteur<R: Read + Seek> { r: R, cle: LessSafeKey, n: u64, taille: u64, pos: u64, cache: Option<(u64, Vec<u8>)> }

#[derive(Debug, PartialEq)]
pub enum Refus { /** Autre mot de passe. */ MotDePasse, Autre(String) }

/// Paramètres de clé d'un fichier chiffré ; None si ce n'en est pas un.
pub fn entete<R: Read + Seek>(r: &mut R) -> Io<Option<Vec<u8>>> {
    r.seek(SeekFrom::Start(0))?;
    let mut e = vec![0u8; ENTETE];
    match r.read_exact(&mut e) { Err(x) if x.kind() == ErrorKind::UnexpectedEof => return Ok(None), x => x? }
    Ok((e.starts_with(MAGIE)).then_some(e))
}

impl<R: Read + Seek> Lecteur<R> {
    /// `connue` : clé gardée sur cet ordinateur, essayée d'abord ; `mdp` : mot de passe tapé.
    pub fn ouvrir(mut r: R, connue: Option<&Cle>, mdp: Option<&str>) -> Result<Self, Refus> {
        let io = |e: Error| Refus::Autre(crate::files_cmd::io_text(&e));
        let e = entete(&mut r).map_err(io)?.ok_or(Refus::Autre("sauvegarde illisible".into()))?;
        if e[8] != 1 { return Err(Refus::Autre("cette sauvegarde vient d’une version plus récente de Lumen OS".into())); }
        let u = |i: usize| u32::from_le_bytes([e[i], e[i + 1], e[i + 2], e[i + 3]]);
        let corps = r.seek(SeekFrom::End(0)).map_err(io)? - ENTETE as u64;
        let c = (TRANCHE + SCEAU) as u64;
        let n = corps.div_ceil(c);
        if n == 0 || corps - (n - 1) * c < SCEAU as u64 { return Err(Refus::Autre("sauvegarde incomplète".into())); }
        let sel = B64.encode(&e[20..36]);
        let mut cles = Vec::new();
        if let Some(k) = connue.filter(|k| k.sel == sel && k.m == u(12) && k.t == u(16)) { cles.push(k.clone()); }
        if let Some(m) = mdp { cles.push(deriver(m, &e[20..36], u(12), u(16)).map_err(Refus::Autre)?); }
        for k in cles {
            let (_, k) = k.octets().map_err(Refus::Autre)?;
            let mut l = Lecteur { r, cle: du_fichier(&k, &e), n, taille: corps - n * SCEAU as u64, pos: 0, cache: None };
            // La première tranche dit si le mot de passe est bon, la dernière si le fichier est entier.
            if l.charger(0).is_ok() {
                return l.charger(n - 1).map(|_| l).map_err(|_| Refus::Autre("sauvegarde incomplète ou abîmée".into()));
            }
            r = l.r;
        }
        Err(Refus::MotDePasse)
    }
    fn charger(&mut self, i: u64) -> Io<()> {
        if self.cache.as_ref().is_some_and(|c| c.0 == i) { return Ok(()); }
        let c = TRANCHE + SCEAU;
        self.r.seek(SeekFrom::Start(ENTETE as u64 + i * c as u64))?;
        let mut b = Vec::with_capacity(c);
        self.r.by_ref().take(c as u64).read_to_end(&mut b)?;
        let k = self.cle.open_in_place(nonce(i, i + 1 == self.n), Aad::empty(), &mut b).map_err(|_| Error::new(ErrorKind::InvalidData, "sauvegarde abîmée"))?.len();
        b.truncate(k);
        self.cache = Some((i, b));
        Ok(())
    }
}
impl<R: Read + Seek> Read for Lecteur<R> {
    fn read(&mut self, out: &mut [u8]) -> Io<usize> {
        if self.pos >= self.taille || out.is_empty() { return Ok(0); }
        self.charger(self.pos / TRANCHE as u64)?;
        let (_, b) = self.cache.as_ref().expect("tranche chargée");
        let o = (self.pos % TRANCHE as u64) as usize;
        let n = out.len().min(b.len().saturating_sub(o));
        out[..n].copy_from_slice(&b[o..o + n]);
        self.pos += n as u64;
        Ok(n)
    }
}
impl<R: Read + Seek> Seek for Lecteur<R> {
    fn seek(&mut self, s: SeekFrom) -> Io<u64> {
        let p = match s { SeekFrom::Start(p) => p as i128, SeekFrom::End(d) => self.taille as i128 + d as i128, SeekFrom::Current(d) => self.pos as i128 + d as i128 };
        if !(0..=u64::MAX as i128).contains(&p) { return Err(Error::new(ErrorKind::InvalidInput, "position refusée")); }
        self.pos = p as u64;
        Ok(self.pos)
    }
}

/// Clé gardée sur cet ordinateur, si les sauvegardes sont chiffrées.
pub fn lire(p: &Path) -> Option<Cle> { serde_json::from_slice(&std::fs::read(p).ok()?).ok() }
pub fn garder(p: &Path, c: &Cle) -> Result<(), String> {
    let e = |e: Error| crate::files_cmd::io_text(&e);
    if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(e)?; }
    let tmp = p.with_extension("tmp");
    let _ = std::fs::remove_file(&tmp);
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    { use std::os::unix::fs::OpenOptionsExt; o.mode(0o600); }
    o.open(&tmp).and_then(|mut f| { f.write_all(&serde_json::to_vec(c)?)?; f.sync_all() }).map_err(e)?;
    std::fs::rename(&tmp, p).map_err(e)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn cle(m: &str) -> Cle { deriver(m, b"0123456789abcdef", 8, 1).unwrap() }
    fn chiffrer(d: &[u8], c: &Cle) -> Vec<u8> { let mut e = Ecrivain::nouveau(Vec::new(), c).unwrap(); e.write_all(d).unwrap(); e.finir().unwrap() }

    #[test]
    fn aller_retour_et_lecture_au_milieu() {
        let c = cle("secret");
        for n in [1, TRANCHE - 1, TRANCHE, TRANCHE + 1, 3 * TRANCHE + 77] {
            let d: Vec<u8> = (0..n).map(|i| (i * 7 % 251) as u8).collect();
            let x = chiffrer(&d, &c);
            let mut l = Lecteur::ouvrir(Cursor::new(&x), Some(&c), None).unwrap_or_else(|e| panic!("{n} {e:?}"));
            let mut v = Vec::new();
            l.read_to_end(&mut v).unwrap();
            assert_eq!(v, d);
            let p = n as u64 / 2;
            l.seek(SeekFrom::Start(p)).unwrap();
            v.clear(); l.read_to_end(&mut v).unwrap();
            assert_eq!(v, &d[p as usize..]);
        }
        // Deux fois le même contenu : deux fichiers différents.
        assert_ne!(chiffrer(b"a", &c), chiffrer(b"a", &c));
    }

    #[test]
    fn refuse_mauvais_mot_de_passe_et_fichier_modifie() {
        let c = cle("secret");
        let x = chiffrer(&vec![9; 2 * TRANCHE + 5], &c);
        let refus = |x: &[u8], k: Option<&Cle>, m: Option<&str>| Lecteur::ouvrir(Cursor::new(x.to_vec()), k, m).err();
        assert_eq!(refus(&x, None, Some("secret")), None);
        assert_eq!(refus(&x, None, Some("Secret")), Some(Refus::MotDePasse));
        assert_eq!(refus(&x, None, None), Some(Refus::MotDePasse));
        // Coupée à la fin d'une tranche : la dernière n'a pas la marque.
        assert!(matches!(refus(&x[..ENTETE + 2 * (TRANCHE + SCEAU)], Some(&c), None), Some(Refus::Autre(_))));
        let mut y = x.clone();
        y[ENTETE + TRANCHE + SCEAU + 10] ^= 1;
        let mut l = Lecteur::ouvrir(Cursor::new(&y), Some(&c), None).ok().unwrap();
        assert!(l.read_to_end(&mut Vec::new()).is_err());
        let mut z = x.clone();
        z[40] ^= 1;
        assert_eq!(refus(&z, Some(&c), None), Some(Refus::MotDePasse));
    }
}
