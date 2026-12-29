//! Mots de passe : un coffre chiffré, propre au compte (`app_data_dir/coffre.json`).
//!
//! - Une clé tirée au hasard chiffre les données (AES-256-GCM). Elle est elle-même chiffrée par une clé dérivée du
//!   mot de passe (Argon2id) : changer de mot de passe ne touche pas aux données.
//! - Dans la session Lumen OS, ce mot de passe est celui du compte : le coffre s'ouvre au déverrouillage de l'écran
//!   et se referme au verrouillage. En mode essai ou ailleurs, on choisit un mot de passe pour le coffre.
//! - Les pages web n'y ont jamais accès : le Navigateur ne remplit un champ que sur demande, et seulement sur le
//!   site exact pour lequel le mot de passe a été enregistré.

use argon2::{Algorithm, Argon2, Params, Version};
use base64::prelude::{Engine, BASE64_STANDARD as B64};
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

type Cle = [u8; 32];

#[derive(Clone, Serialize, Deserialize, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Entree { pub id: String, pub site: String, pub user: String, pub password: String, pub note: String, pub t: u64 }

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(default)]
struct Contenu {
    entrees: Vec<Entree>,
    /** Sites où l'on ne propose plus d'enregistrer. */ jamais: Vec<String>,
    /** Mots de passe des partages réseau : (serveur, utilisateur, mot de passe). */ reseau: Vec<(String, String, String)>,
}

/// Fichier du coffre : tout est en base64, rien n'est lisible sans le mot de passe.
#[derive(Clone, Serialize, Deserialize)]
struct Fichier { v: u32, /** Mémoire (Ko) et tours d'Argon2id. */ m: u32, t: u32, sel: String, cle: String, donnees: String }

struct Ouvert { cle: Cle, contenu: Contenu }

#[derive(Default)]
pub struct Coffre {
    ouvert: Option<Ouvert>,
    /// Dernier mot de passe de compte valable, quand le coffre en attend un autre (changé ailleurs) : clé dérivée prête
    /// à remplacer l'ancienne dès que le coffre est ouvert avec l'ancien mot de passe.
    remplacante: Option<(String, Cle)>,
}

const MEM: u32 = 64 * 1024;
const TOURS: u32 = 3;
const PERDU: &str = "coffre fermé : ouvrez-le d’abord";

fn hasard<const N: usize>() -> Result<[u8; N], String> {
    let mut b = [0u8; N];
    SystemRandom::new().fill(&mut b).map_err(|_| "hasard indisponible".to_string())?;
    Ok(b)
}
fn deriver(mdp: &str, sel: &[u8], m: u32, t: u32) -> Result<Cle, String> {
    // Bornes : un fichier modifié ne doit pas pouvoir demander toute la mémoire de l'ordinateur.
    if !(8 * 1024..=512 * 1024).contains(&m) || !(1..=20).contains(&t) { return Err("coffre abîmé".into()); }
    let mut k = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, Params::new(m, t, 1, Some(32)).map_err(|e| e.to_string())?)
        .hash_password_into(mdp.as_bytes(), sel, &mut k).map_err(|e| e.to_string())?;
    Ok(k)
}
fn aead(k: &Cle) -> LessSafeKey { LessSafeKey::new(UnboundKey::new(&AES_256_GCM, k).expect("clé de 32 octets")) }
fn chiffrer(k: &Cle, clair: &[u8], role: &str) -> Result<String, String> {
    let n: [u8; 12] = hasard()?;
    let mut b = clair.to_vec();
    aead(k).seal_in_place_append_tag(Nonce::assume_unique_for_key(n), Aad::from(role), &mut b).map_err(|_| "chiffrement impossible")?;
    Ok(B64.encode([&n[..], &b].concat()))
}
fn dechiffrer(k: &Cle, s: &str, role: &str) -> Option<Vec<u8>> {
    let b = B64.decode(s).ok()?;
    let n: [u8; 12] = b.get(..12)?.try_into().ok()?;
    let mut c = b[12..].to_vec();
    let l = aead(k).open_in_place(Nonce::assume_unique_for_key(n), Aad::from(role), &mut c).ok()?.len();
    c.truncate(l);
    Some(c)
}

fn secours(p: &Path) -> PathBuf { p.with_extension("json.secours") }
/// Fichier du coffre ; abîmé ou disparu, sa copie prend sa place. Jamais pris pour « pas encore de coffre » : un coffre vide
/// remplacerait les mots de passe.
fn lire(p: &Path) -> Result<Option<Fichier>, String> {
    let f = |b: &[u8]| serde_json::from_slice::<Fichier>(b).ok();
    let abime = match std::fs::read(p) {
        Ok(b) => { if let Some(x) = f(&b) { return Ok(Some(x)); } true }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(e) => return Err(e.to_string()),
    };
    let copie = match std::fs::read(secours(p)) { Ok(b) => Some(b), Err(e) if e.kind() == std::io::ErrorKind::NotFound => None, Err(e) => return Err(e.to_string()) };
    match copie.as_deref().and_then(|b| f(b).map(|x| (b, x))) {
        Some((b, x)) => {
            if abime { let _ = std::fs::rename(p, p.with_extension("json.abime")); }
            let _ = crate::sur::ecrire(p, b, Some(0o600));
            Ok(Some(x))
        }
        None if abime || copie.is_some() => Err("le fichier du coffre est abîmé".into()),
        None => Ok(None),
    }
}
/// Remplace le coffre d'un seul coup, puis sa copie. La copie suit toujours : une plus ancienne s'ouvrirait encore avec un
/// mot de passe changé depuis.
fn ecrire(p: &Path, f: &Fichier) -> Result<(), String> {
    if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())?; }
    let b = serde_json::to_vec(f).map_err(|e| e.to_string())?;
    crate::sur::ecrire(p, &b, Some(0o600)).map_err(|e| crate::files_cmd::io_text(&e))?;
    if crate::sur::ecrire(&secours(p), &b, Some(0o600)).is_err() { let _ = std::fs::remove_file(secours(p)); }
    Ok(())
}

impl Coffre {
    pub fn est_ouvert(&self) -> bool { self.ouvert.is_some() }
    fn contenu(&self) -> Result<&Contenu, String> { self.ouvert.as_ref().map(|o| &o.contenu).ok_or_else(|| PERDU.into()) }

    pub fn creer(&mut self, p: &Path, mdp: &str) -> Result<(), String> {
        if lire(p)?.is_some() { return Err("un coffre existe déjà".into()); }
        let (cle, sel): (Cle, [u8; 16]) = (hasard()?, hasard()?);
        let k = deriver(mdp, &sel, MEM, TOURS)?;
        let contenu = Contenu::default();
        ecrire(p, &Fichier { v: 1, m: MEM, t: TOURS, sel: B64.encode(sel), cle: chiffrer(&k, &cle, "cle")?, donnees: chiffrer(&cle, &serde_json::to_vec(&contenu).map_err(|e| e.to_string())?, "donnees")? })?;
        self.ouvert = Some(Ouvert { cle, contenu });
        Ok(())
    }

    /// Ok(false) : mauvais mot de passe.
    pub fn ouvrir(&mut self, p: &Path, mdp: &str) -> Result<bool, String> {
        let mut f = lire(p)?.ok_or("pas encore de coffre")?;
        let sel = B64.decode(&f.sel).map_err(|_| "coffre abîmé")?;
        let k = deriver(mdp, &sel, f.m, f.t)?;
        let Some(cle) = dechiffrer(&k, &f.cle, "cle").and_then(|c| Cle::try_from(c).ok()) else { return Ok(false) };
        let d = dechiffrer(&cle, &f.donnees, "donnees").ok_or("les données du coffre sont abîmées")?;
        let contenu = serde_json::from_slice(&d).map_err(|_| "les données du coffre sont abîmées")?;
        self.ouvert = Some(Ouvert { cle, contenu });
        // Le mot de passe du compte a changé ailleurs : le coffre suit.
        if let Some((sel, k)) = self.remplacante.take() {
            f.cle = chiffrer(&k, &cle, "cle")?; f.sel = sel; f.m = MEM; f.t = TOURS;
            ecrire(p, &f)?;
        }
        Ok(true)
    }

    pub fn fermer(&mut self) { if let Some(o) = &mut self.ouvert { o.cle = [0; 32]; } self.ouvert = None; }

    /// Déverrouillage de la session : ouvre le coffre avec le mot de passe du compte, ou le crée la première fois.
    pub fn suivre_compte(&mut self, p: &Path, mdp: &str) -> Result<(), String> {
        if lire(p)?.is_none() { return self.creer(p, mdp); }
        self.remplacante = None;
        if !self.ouvrir(p, mdp)? {
            let sel: [u8; 16] = hasard()?;
            self.remplacante = Some((B64.encode(sel), deriver(mdp, &sel, MEM, TOURS)?));
        }
        Ok(())
    }

    /// Change le mot de passe du coffre (l'ancien est vérifié).
    pub fn changer(&mut self, p: &Path, ancien: &str, nouveau: &str) -> Result<bool, String> {
        let sel: [u8; 16] = hasard()?;
        let k = deriver(nouveau, &sel, MEM, TOURS)?;
        let etait = self.est_ouvert();
        self.remplacante = Some((B64.encode(sel), k));
        let ok = self.ouvrir(p, ancien);
        if !matches!(ok, Ok(true)) { self.remplacante = None; } else if !etait { self.fermer(); }
        ok
    }

    fn modifier<T>(&mut self, p: &Path, f: impl FnOnce(&mut Contenu) -> Result<T, String>) -> Result<T, String> {
        let o = self.ouvert.as_mut().ok_or(PERDU)?;
        let mut neuf = o.contenu.clone();
        let r = f(&mut neuf)?;
        let mut fi = lire(p)?.ok_or("le fichier du coffre a disparu")?;
        fi.donnees = chiffrer(&o.cle, &serde_json::to_vec(&neuf).map_err(|e| e.to_string())?, "donnees")?;
        ecrire(p, &fi)?;
        o.contenu = neuf;
        Ok(r)
    }

    /// Ajoute, ou met à jour l'entrée du même identifiant (ou du même site et du même utilisateur).
    pub fn garder(&mut self, p: &Path, mut e: Entree) -> Result<String, String> {
        e.site = site(&e.site).ok_or("adresse du site non reconnue")?;
        if e.password.is_empty() { return Err("mot de passe vide".into()); }
        if [&e.user, &e.password].iter().any(|s| s.len() > 4096 || s.contains('\0')) || e.note.len() > 20_000 { return Err("texte trop long".into()); }
        let neuf = hasard::<8>()?.iter().map(|x| format!("{x:02x}")).collect::<String>();
        // Entrée ouverte puis modifiée : sa note vidée l'est pour de bon. Mot de passe repris d'une page : la note reste.
        let choisie = !e.id.is_empty();
        self.modifier(p, |c| {
            e.t = maintenant();
            let i = if e.id.is_empty() { c.entrees.iter().position(|x| x.site == e.site && x.user == e.user) } else { Some(c.entrees.iter().position(|x| x.id == e.id).ok_or("ce mot de passe n’existe plus")?) };
            match i {
                Some(i) => { let x = &mut c.entrees[i]; e.id = x.id.clone(); if e.note.is_empty() && !choisie { e.note = x.note.clone(); } *x = e.clone(); }
                None => { e.id = neuf; c.entrees.push(e.clone()); }
            }
            Ok(e.id)
        })
    }
    pub fn retirer(&mut self, p: &Path, ids: &[String]) -> Result<(), String> { self.modifier(p, |c| { c.entrees.retain(|e| !ids.contains(&e.id)); Ok(()) }) }
    pub fn jamais(&mut self, p: &Path, s: &str) -> Result<(), String> { self.modifier(p, |c| { if !c.jamais.iter().any(|x| x == s) { c.jamais.push(s.into()); } Ok(()) }) }

    pub fn secret(&self, serveur: &str, user: &str) -> Option<String> { self.contenu().ok()?.reseau.iter().find(|r| r.0 == serveur && r.1 == user).map(|r| r.2.clone()) }
    pub fn garder_secret(&mut self, p: &Path, serveur: &str, user: &str, mdp: &str) -> Result<(), String> {
        self.modifier(p, |c| { c.reseau.retain(|r| !(r.0 == serveur && r.1 == user)); c.reseau.push((serveur.into(), user.into(), mdp.into())); Ok(()) })
    }
    pub fn oublier_secret(&mut self, p: &Path, serveur: &str, user: &str) -> Result<(), String> { self.modifier(p, |c| { c.reseau.retain(|r| !(r.0 == serveur && r.1 == user)); Ok(()) }) }

    /// Mots de passe d'un site : le même hôte, « www. » mis à part. Jamais un sous-domaine ni un domaine voisin.
    pub fn pour(&self, hote: &str) -> Vec<Entree> {
        let Some(s) = site(hote) else { return vec![] };
        let mut v: Vec<Entree> = self.contenu().map(|c| c.entrees.iter().filter(|e| e.site == s).cloned().collect()).unwrap_or_default();
        v.sort_by_key(|e| std::cmp::Reverse(e.t));
        v
    }
    /// Proposer d'enregistrer ? None : non (coffre fermé, déjà connu, refusé) ; Some(vrai) : mise à jour d'un mot de passe connu.
    pub fn proposer(&self, hote: &str, user: &str, mdp: &str) -> Option<bool> {
        let (c, s) = (self.contenu().ok()?, site(hote)?);
        if mdp.is_empty() || c.jamais.contains(&s) { return None; }
        let connus: Vec<_> = c.entrees.iter().filter(|e| e.site == s).collect();
        if connus.iter().any(|e| e.password == mdp && (e.user == user || user.is_empty())) { return None; }
        Some(connus.iter().any(|e| e.user == user))
    }

    pub fn importer(&mut self, p: &Path, csv: &str) -> Result<usize, String> {
        let neuves = lire_csv(csv)?;
        if neuves.is_empty() { return Err("aucun mot de passe trouvé dans ce fichier".into()); }
        let t = maintenant();
        let ids: Vec<[u8; 8]> = neuves.iter().map(|_| hasard()).collect::<Result<_, _>>()?;
        self.modifier(p, |c| {
            let mut n = 0;
            for (mut e, id) in neuves.into_iter().zip(ids) {
                // Une entrée déjà connue n'est jamais remplacée par un fichier peut-être ancien.
                if c.entrees.iter().any(|x| x.site == e.site && x.user == e.user) { continue; }
                e.id = id.iter().map(|x| format!("{x:02x}")).collect(); e.t = t;
                c.entrees.push(e); n += 1;
            }
            Ok(n)
        })
    }
    pub fn exporter(&self) -> Result<String, String> {
        let q = |s: &str| format!("\"{}\"", s.replace('"', "\"\""));
        let mut s = String::from("url,username,password,note\r\n");
        for e in &self.contenu()?.entrees { s += &format!("{},{},{},{}\r\n", q(&format!("https://{}/", e.site)), q(&e.user), q(&e.password), q(&e.note)); }
        Ok(s)
    }
}

/// « https://www.Exemple.fr/connexion » → « exemple.fr ». None : pas un nom de site.
pub fn site(s: &str) -> Option<String> {
    let s = s.trim();
    if s.is_empty() { return None; }
    let u = if s.contains("://") { tauri::Url::parse(s) } else { tauri::Url::parse(&format!("https://{s}")) }.ok()?;
    if !matches!(u.scheme(), "http" | "https") { return None; }
    let h = u.host_str()?.trim_end_matches('.').to_ascii_lowercase();
    let h = h.strip_prefix("www.").unwrap_or(&h).to_string();
    let h = match u.port() { Some(p) => format!("{h}:{p}"), None => h };
    (!h.is_empty() && !h.contains(char::is_whitespace)).then_some(h)
}
fn maintenant() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

/// Lignes d'un fichier CSV : guillemets, guillemets doublés et retours à la ligne dans un champ compris.
fn champs_csv(s: &str) -> Vec<Vec<String>> {
    let (mut out, mut ligne, mut c, mut dans) = (vec![], vec![], String::new(), false);
    let mut it = s.trim_start_matches('\u{feff}').chars().peekable();
    while let Some(x) = it.next() {
        match x {
            '"' if dans && it.peek() == Some(&'"') => { c.push('"'); it.next(); }
            '"' => dans = !dans,
            ',' if !dans => ligne.push(std::mem::take(&mut c)),
            '\r' if !dans => {}
            '\n' if !dans => { ligne.push(std::mem::take(&mut c)); out.push(std::mem::take(&mut ligne)); }
            _ => c.push(x),
        }
    }
    if !c.is_empty() || !ligne.is_empty() { ligne.push(c); out.push(ligne); }
    out
}
/// Mots de passe exportés par un autre navigateur ou gestionnaire (CSV avec une ligne de titres).
fn lire_csv(s: &str) -> Result<Vec<Entree>, String> {
    let l = champs_csv(s);
    let titres: Vec<String> = l.first().map(|t| t.iter().map(|x| x.trim().to_ascii_lowercase()).collect()).unwrap_or_default();
    let col = |noms: &[&str]| noms.iter().find_map(|n| titres.iter().position(|t| t == n));
    let (Some(u), Some(p)) = (col(&["url", "login_uri", "website", "site"]), col(&["password", "login_password", "mot de passe"])) else {
        return Err("fichier non reconnu : il faut un fichier CSV avec les colonnes « url », « username » et « password »".into());
    };
    let (n, o) = (col(&["username", "login_username", "login", "user", "identifiant"]), col(&["note", "notes"]));
    let v = |r: &Vec<String>, i: Option<usize>| i.and_then(|i| r.get(i)).cloned().unwrap_or_default();
    Ok(l[1..].iter().filter_map(|r| {
        let password = v(r, Some(p));
        Some(Entree { site: site(&v(r, Some(u)))?, user: v(r, n), note: v(r, o), password, ..Default::default() }).filter(|e| !e.password.is_empty())
    }).collect())
}

/// Mot de passe au hasard : 20 caractères, lettres sans confusion possible, chiffres et signes acceptés partout.
pub fn inventer() -> Result<String, String> {
    const GROUPES: [&[u8]; 4] = [b"abcdefghijkmnpqrstuvwxyz", b"ABCDEFGHJKLMNPQRSTUVWXYZ", b"23456789", b"-_!?*+"];
    let tous: Vec<u8> = GROUPES.concat();
    loop {
        // Tirage sans biais : les octets au-delà du dernier multiple de la taille sont écartés.
        let max = 256 - 256 % tous.len();
        let m: Vec<u8> = hasard::<64>()?.iter().filter(|b| (**b as usize) < max).map(|b| tous[*b as usize % tous.len()]).take(20).collect();
        if m.len() == 20 && GROUPES.iter().all(|g| m.iter().any(|c| g.contains(c))) { return Ok(String::from_utf8(m).unwrap()); }
    }
}

// ---------------------------------------------------------------- Appli

#[derive(Default)]
pub struct Etat(Mutex<Coffre>);

fn chemin(app: &tauri::AppHandle) -> Result<PathBuf, String> { Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("coffre.json")) }
pub fn avec<T>(app: &tauri::AppHandle, f: impl FnOnce(&mut Coffre, &Path) -> Result<T, String>) -> Result<T, String> {
    let p = chemin(app)?;
    let st = app.state::<Etat>();
    let mut c = st.0.lock().unwrap_or_else(|e| e.into_inner());
    f(&mut c, &p)
}
fn prevenir(app: &tauri::AppHandle) { let _ = app.emit_to("main", "coffre", ()); crate::web_cmd::coffre_change(app); }

/// Écran verrouillé : le coffre se referme.
pub fn fermer(app: &tauri::AppHandle) { let _ = avec(app, |c, _| { c.fermer(); Ok(()) }); prevenir(app); }
/// Écran déverrouillé avec le mot de passe du compte. Un coffre abîmé ne doit pas empêcher d'ouvrir la session.
pub fn compte_ouvert(app: &tauri::AppHandle, mdp: String) {
    let app = app.clone();
    std::thread::spawn(move || {
        // Reverrouillé pendant l'ouverture, qui prend un instant : le coffre ne reste pas ouvert derrière l'écran.
        if let Err(e) = avec(&app, |c, p| { let r = c.suivre_compte(p, &mdp); if crate::lock_cmd::verrouille() { c.fermer(); } r }) { eprintln!("Mots de passe : {e}"); }
        prevenir(&app);
    });
}
/// Le compte vient de changer de mot de passe : le coffre aussi.
pub fn compte_change(app: &tauri::AppHandle, ancien: &str, nouveau: &str) {
    let _ = avec(app, |c, p| if p.exists() { c.changer(p, ancien, nouveau).map(|_| ()) } else { Ok(()) });
}

#[derive(Serialize)]
pub struct Statut { exists: bool, open: bool, /** Suit le mot de passe du compte. */ account: bool, count: usize }
/// Entrée sans son mot de passe.
#[derive(Serialize)]
pub struct Vue { id: String, site: String, user: String, note: String, t: u64, /** Même mot de passe que sur un autre site. */ reused: bool, weak: bool }

async fn hors_fil<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_status(app: tauri::AppHandle) -> Result<Statut, String> {
    hors_fil(move || avec(&app, |c, p| Ok(Statut { exists: p.exists(), open: c.est_ouvert(), account: crate::lock_cmd::account_mode(), count: c.contenu().map(|x| x.entrees.len()).unwrap_or(0) }))).await
}
#[tauri::command]
pub async fn vault_create(app: tauri::AppHandle, password: String) -> Result<(), String> {
    if password.chars().count() < 8 { return Err("au moins 8 caractères".into()); }
    if crate::lock_cmd::account_mode() { return Err("le coffre se crée tout seul au prochain déverrouillage de l’écran".into()); }
    hors_fil(move || { avec(&app, |c, p| c.creer(p, &password))?; prevenir(&app); Ok(()) }).await
}
#[tauri::command]
pub async fn vault_open(app: tauri::AppHandle, password: String) -> Result<(), String> {
    let a = app.clone();
    if !hors_fil(move || avec(&a, |c, p| c.ouvrir(p, &password))).await? { return Err("mot de passe incorrect".into()); }
    prevenir(&app);
    Ok(())
}
#[tauri::command]
pub async fn vault_close(app: tauri::AppHandle) { fermer(&app); }
#[tauri::command]
pub async fn vault_list(app: tauri::AppHandle) -> Result<Vec<Vue>, String> {
    avec(&app, |c, _| {
        let l = &c.contenu()?.entrees;
        Ok(l.iter().map(|e| Vue {
            id: e.id.clone(), site: e.site.clone(), user: e.user.clone(), note: e.note.clone(), t: e.t,
            reused: l.iter().any(|x| x.site != e.site && x.password == e.password), weak: e.password.chars().count() < 10,
        }).collect())
    })
}
#[tauri::command]
pub async fn vault_reveal(app: tauri::AppHandle, id: String) -> Result<String, String> {
    avec(&app, |c, _| c.contenu()?.entrees.iter().find(|e| e.id == id).map(|e| e.password.clone()).ok_or_else(|| "ce mot de passe n’existe plus".into()))
}
#[tauri::command]
pub async fn vault_save(app: tauri::AppHandle, entry: Entree) -> Result<String, String> { let r = avec(&app, |c, p| c.garder(p, entry))?; prevenir(&app); Ok(r) }
#[tauri::command]
pub async fn vault_remove(app: tauri::AppHandle, ids: Vec<String>) -> Result<(), String> { avec(&app, |c, p| c.retirer(p, &ids))?; prevenir(&app); Ok(()) }
#[tauri::command]
pub async fn vault_import(app: tauri::AppHandle, csv: String) -> Result<usize, String> { let n = avec(&app, |c, p| c.importer(p, &csv))?; prevenir(&app); Ok(n) }
#[tauri::command]
pub async fn vault_export(app: tauri::AppHandle) -> Result<String, String> { avec(&app, |c, _| c.exporter()) }

#[cfg(test)]
mod tests {
    use super::*;
    fn e(site: &str, user: &str, p: &str) -> Entree { Entree { site: site.into(), user: user.into(), password: p.into(), ..Default::default() } }

    #[test]
    fn un_coffre_abime_ou_disparu_revient() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("coffre.json");
        let mut c = Coffre::default();
        c.creer(&p, "un").unwrap();
        c.garder(&p, Entree { site: "exemple.fr".into(), user: "moi".into(), password: "x".into(), ..Default::default() }).unwrap();
        // Coupé au milieu, puis vidé, puis disparu : la copie prend le relais, jamais un coffre neuf et vide.
        let entier = std::fs::read(&p).unwrap();
        for contenu in [Some(&entier[..40]), Some(&[][..]), None] {
            match contenu { Some(b) => std::fs::write(&p, b).unwrap(), None => std::fs::remove_file(&p).unwrap() }
            let mut c = Coffre::default();
            c.suivre_compte(&p, "un").unwrap();
            assert_eq!(c.pour("exemple.fr").len(), 1);
            assert_eq!(std::fs::read(&p).unwrap(), entier);
        }
        // Mot de passe changé : l'ancien n'ouvre plus la copie non plus.
        assert!(c.changer(&p, "un", "deux").unwrap());
        std::fs::remove_file(&p).unwrap();
        assert!(!Coffre::default().ouvrir(&p, "un").unwrap() && Coffre::default().ouvrir(&p, "deux").unwrap());
        // Les deux abîmés : une erreur, pas un nouveau coffre par-dessus.
        for f in [p.clone(), secours(&p)] { std::fs::write(f, "{").unwrap(); }
        assert!(Coffre::default().suivre_compte(&p, "deux").is_err() && std::fs::read(&p).unwrap() == b"{");
    }

    #[test]
    fn coffre_complet() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("sous/coffre.json");
        let mut c = Coffre::default();
        assert!(c.garder(&p, e("a.fr", "ada", "x")).is_err(), "fermé");
        c.creer(&p, "Mot de passe é1").unwrap();
        assert!(c.creer(&p, "autre").is_err());
        let id = c.garder(&p, e("https://www.Exemple.fr/connexion?x=1", "ada", "secret-introuvable")).unwrap();
        assert_eq!(c.garder(&p, e("exemple.fr", "ada", "secret-2")).unwrap(), id, "même site et même compte : mis à jour");
        c.garder(&p, e("exemple.fr", "zoe", "z")).unwrap();
        // Note : gardée quand le Navigateur met le mot de passe à jour, vidée quand la personne la vide.
        c.garder(&p, Entree { id: id.clone(), note: "code 12".into(), ..e("exemple.fr", "ada", "secret-2") }).unwrap();
        c.garder(&p, e("exemple.fr", "ada", "secret-2")).unwrap();
        assert_eq!(c.contenu().unwrap().entrees.iter().find(|x| x.id == id).unwrap().note, "code 12");
        c.garder(&p, Entree { id: id.clone(), ..e("exemple.fr", "ada", "secret-2") }).unwrap();
        assert_eq!(c.contenu().unwrap().entrees.iter().find(|x| x.id == id).unwrap().note, "");
        let brut = std::fs::read_to_string(&p).unwrap();
        for x in ["exemple", "ada", "secret"] { assert!(!brut.contains(x), "{x} lisible dans le fichier"); }
        #[cfg(unix)]
        { use std::os::unix::fs::PermissionsExt; assert_eq!(std::fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o600); }
        let mut c = Coffre::default();
        assert_eq!(c.ouvrir(&p, "mauvais"), Ok(false));
        assert!(!c.est_ouvert());
        assert_eq!(c.ouvrir(&p, "Mot de passe é1"), Ok(true));
        assert_eq!(c.pour("https://exemple.fr/").iter().find(|x| x.user == "ada").unwrap().password, "secret-2");
        // Hameçonnage : seul l'hôte exact compte.
        for faux in ["https://exemple.fr.pirate.com/", "https://login.exemple.fr/", "https://xexemple.fr/", "https://exemple.fr:8443/", "file:///exemple.fr"] { assert!(c.pour(faux).is_empty(), "{faux}"); }
        assert_eq!(c.changer(&p, "Mot de passe é1", "Nouveau-1"), Ok(true));
        assert_eq!(c.changer(&p, "Mot de passe é1", "Pirate-1"), Ok(false));
        c.fermer();
        assert_eq!(c.ouvrir(&p, "Mot de passe é1"), Ok(false));
        assert_eq!(c.ouvrir(&p, "Nouveau-1"), Ok(true));
        c.retirer(&p, &[id]).unwrap();
        assert_eq!(c.pour("exemple.fr").len(), 1);
        // Un seul octet modifié : refusé.
        let mut f = lire(&p).unwrap().unwrap();
        let mut b = B64.decode(&f.donnees).unwrap(); let n = b.len(); b[n - 20] ^= 1; f.donnees = B64.encode(b);
        ecrire(&p, &f).unwrap();
        assert!(Coffre::default().ouvrir(&p, "Nouveau-1").is_err());
    }

    #[test]
    fn suit_le_mot_de_passe_du_compte() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("coffre.json");
        let mut c = Coffre::default();
        c.suivre_compte(&p, "ancien-mdp").unwrap();
        c.garder(&p, e("a.fr", "ada", "x")).unwrap();
        c.fermer();
        // Mot de passe changé ailleurs (par un administrateur) : le coffre attend l'ancien, puis suit le nouveau.
        c.suivre_compte(&p, "nouveau-mdp").unwrap();
        assert!(!c.est_ouvert());
        assert_eq!(c.ouvrir(&p, "ancien-mdp"), Ok(true));
        c.fermer();
        c.suivre_compte(&p, "nouveau-mdp").unwrap();
        assert_eq!(c.pour("a.fr").len(), 1);
    }

    #[test]
    fn propositions() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("coffre.json");
        let mut c = Coffre::default();
        assert_eq!(c.proposer("https://a.fr", "ada", "x"), None);
        c.creer(&p, "motdepasse").unwrap();
        assert_eq!(c.proposer("https://a.fr", "ada", "x"), Some(false));
        c.garder(&p, e("a.fr", "ada", "x")).unwrap();
        assert_eq!(c.proposer("https://a.fr", "ada", "x"), None);
        assert_eq!(c.proposer("https://a.fr", "", "x"), None);
        assert_eq!(c.proposer("https://a.fr", "ada", "y"), Some(true));
        c.jamais(&p, "b.fr").unwrap();
        assert_eq!(c.proposer("https://www.b.fr", "ada", "y"), None);
    }

    #[test]
    fn importe_et_exporte() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("coffre.json");
        let mut c = Coffre::default();
        c.creer(&p, "motdepasse").unwrap();
        c.garder(&p, e("a.fr", "ada", "gardé")).unwrap();
        let csv = "\u{feff}name,url,username,password,note\r\nA,https://a.fr/,ada,vieux,\r\nB,https://www.b.fr/x,zoé,\"p\"\"a,ss\",\"deux\nlignes\"\r\nC,android://x,u,p,\r\nD,https://d.fr,u,,\r\n";
        assert_eq!(c.importer(&p, csv), Ok(1));
        assert_eq!(c.pour("a.fr")[0].password, "gardé");
        let b = &c.pour("b.fr")[0];
        assert_eq!((b.user.as_str(), b.password.as_str(), b.note.as_str()), ("zoé", "p\"a,ss", "deux\nlignes"));
        assert_eq!(lire_csv(&c.exporter().unwrap()).unwrap().len(), 2);
        assert!(c.importer(&p, "a,b\n1,2\n").is_err());
    }

    #[test]
    fn mots_de_passe_inventes() {
        let (a, b) = (inventer().unwrap(), inventer().unwrap());
        assert!(a != b && a.len() == 20 && a.chars().any(|c| c.is_ascii_digit()) && a.chars().any(|c| "-_!?*+".contains(c)));
    }

    #[test]
    fn sites() {
        assert_eq!(site(" WWW.Exemple.fr. "), Some("exemple.fr".into()));
        assert_eq!(site("http://localhost:3000/x"), Some("localhost:3000".into()));
        for x in ["", "a b", "android://x", "file:///etc/passwd"] { assert_eq!(site(x), None, "{x}"); }
    }
}
