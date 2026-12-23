//! VPN (Linux, NetworkManager) : ajout d'un fichier WireGuard ou OpenVPN, connexion, suppression.
//! Les mots de passe ne passent jamais dans les arguments d'une commande (visibles de tous les programmes).

use crate::ctl_cmd::{ok_for, split_terse};
use serde::Serialize;

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Vpn { pub id: String, pub name: String, pub kind: String, pub active: bool }

/// « nmcli -t -f UUID,NAME,TYPE,ACTIVE connection show » → les VPN seulement.
pub fn lire(s: &str) -> Vec<Vpn> {
    s.lines().filter_map(|l| {
        let c = split_terse(l);
        let (id, name, t, a) = (c.first()?, c.get(1)?, c.get(2)?, c.get(3)?);
        let kind = match t.as_str() { "wireguard" => "WireGuard", "vpn" => "OpenVPN", _ => return None };
        Some(Vpn { id: id.clone(), name: name.clone(), kind: kind.into(), active: a == "yes" })
    }).collect()
}

/// Type d'un fichier de configuration, d'après son contenu.
pub fn type_de(texte: &str) -> Option<&'static str> {
    let l: Vec<String> = texte.lines().map(|l| l.trim().to_lowercase()).collect();
    if l.iter().any(|x| x == "[interface]") && l.iter().any(|x| x.starts_with("privatekey")) { return Some("wireguard"); }
    if l.iter().any(|x| x.starts_with("remote ")) && l.iter().any(|x| x == "client" || x.starts_with("dev ") || x == "tls-client") { return Some("openvpn"); }
    None
}
/// Fichiers attendus à côté d'une configuration OpenVPN (« ca ca.crt ») : elle ne suffit pas à elle seule.
pub fn fichiers_manquants(texte: &str) -> Vec<String> {
    texte.lines().filter_map(|l| {
        let mut m = l.split_whitespace();
        let (k, v) = (m.next()?, m.next()?);
        (["ca", "cert", "key", "tls-auth", "tls-crypt", "tls-crypt-v2", "pkcs12"].contains(&k) && v != "[inline]").then(|| v.to_string())
    }).collect()
}
/// Nom de la connexion, tiré du nom du fichier : NetworkManager en fait le nom de l'interface (15 caractères au plus).
pub fn nom_de(fichier: &str) -> String {
    let b = fichier.rsplit_once('.').map_or(fichier, |(b, _)| b);
    let n: String = b.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' }).collect::<String>().trim_matches('-').chars().take(15).collect();
    if n.is_empty() { "vpn".into() } else { n }
}

fn expliquer(e: &str) -> String {
    let m = e.to_lowercase();
    if m.contains("no such file") || m.contains("nmcli :") || m.contains("not running") { "NetworkManager n’est pas disponible sur cet ordinateur".into() }
    else if m.contains("not authorized") || m.contains("insufficient privileges") { "autorisation refusée par le système".into() }
    else if m.contains("unknown vpn plugin") || m.contains("failed to find vpn plugin") || m.contains("could not find a plugin") { "OpenVPN n’est pas pris en charge ici (paquet network-manager-openvpn manquant)".into() }
    else if m.contains("secrets were required") || m.contains("no valid secrets") || m.contains("no secrets") { "besoin".into() }
    else if m.contains("login failed") || m.contains("authentication") { "refus".into() }
    else if m.contains("timeout") || m.contains("timed out") || m.contains("délai") { "le serveur VPN ne répond pas".into() }
    else { e.lines().last().unwrap_or("échec").trim().trim_start_matches("Error: ").to_string() }
}
fn nm(args: &[&str], s: u64) -> Result<String, String> { ok_for("nmcli", args, s).map_err(|e| expliquer(&e)) }
fn liste() -> Result<Vec<Vpn>, String> { nm(&["-t", "-f", "UUID,NAME,TYPE,ACTIVE", "connection", "show"], 8).map(|s| lire(&s)) }
fn connu(id: &str) -> Result<Vpn, String> { liste()?.into_iter().find(|v| v.id == id).ok_or_else(|| "ce VPN n’existe plus".into()) }

/// Fichier lisible par l'utilisateur seul, effacé dès qu'il a servi.
fn prive<T>(nom: &str, texte: &str, f: impl FnOnce(&str) -> Result<T, String>) -> Result<T, String> {
    use std::io::Write;
    let base = std::env::var_os("XDG_RUNTIME_DIR").map(std::path::PathBuf::from).unwrap_or_else(std::env::temp_dir);
    let d = base.join(format!("lumen-vpn-{}", crate::media_srv::jeton()?));
    let mut b = std::fs::DirBuilder::new();
    #[cfg(unix)]
    { use std::os::unix::fs::DirBuilderExt; b.mode(0o700); }
    b.create(&d).map_err(|e| e.to_string())?;
    let p = d.join(nom);
    let r = std::fs::File::create(&p).and_then(|mut h| h.write_all(texte.as_bytes())).map_err(|e| e.to_string()).and_then(|_| f(&p.to_string_lossy()));
    let _ = std::fs::remove_dir_all(&d);
    r
}

async fn hors_fil<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> { tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())? }

#[tauri::command]
pub async fn vpn_list() -> Result<Vec<Vpn>, String> { hors_fil(liste).await }

/// Ajoute un VPN d'après le contenu de son fichier de configuration (.conf ou .ovpn).
#[tauri::command]
pub async fn vpn_import(name: String, text: String) -> Result<Vec<Vpn>, String> {
    hors_fil(move || {
        if text.len() > 1_000_000 { return Err("fichier trop gros".into()); }
        let t = type_de(&text).ok_or("fichier non reconnu : il faut une configuration WireGuard (.conf) ou OpenVPN (.ovpn)")?;
        if t == "openvpn" {
            let m = fichiers_manquants(&text);
            if !m.is_empty() { return Err(format!("cette configuration a besoin d’autres fichiers ({}) : demandez à votre fournisseur un fichier .ovpn complet", m.join(", "))); }
        }
        let avant = liste()?;
        prive(&format!("{}.{}", nom_de(&name), if t == "wireguard" { "conf" } else { "ovpn" }), &text, |f| nm(&["connection", "import", "type", t, "file", f], 20))?;
        // Jamais de connexion automatique : c'est l'utilisateur qui décide de passer par un VPN.
        for v in liste()?.iter().filter(|v| !avant.iter().any(|a| a.id == v.id)) {
            let _ = nm(&["connection", "modify", "uuid", &v.id, "connection.autoconnect", "no"], 8);
            if v.active { let _ = nm(&["connection", "down", "uuid", &v.id], 15); }
        }
        liste()
    }).await
}

/// Connecte ou déconnecte. Erreurs « besoin » et « refus » : le serveur demande un nom et un mot de passe (gardés dans le coffre si `keep`).
#[tauri::command]
pub async fn vpn_set(app: tauri::AppHandle, id: String, on: bool, user: Option<String>, password: Option<String>, keep: bool) -> Result<Vec<Vpn>, String> {
    hors_fil(move || {
        connu(&id)?;
        if !on { nm(&["connection", "down", "uuid", &id], 20)?; return liste(); }
        let cle = format!("vpn:{id}");
        if let Some(u) = user.as_deref().map(str::trim).filter(|u| !u.is_empty()) {
            if u.contains(['\n', ',']) { return Err("nom d’utilisateur non accepté".into()); }
            nm(&["connection", "modify", "uuid", &id, "+vpn.data", &format!("username={u}")], 8)?;
        }
        let mdp = password.filter(|p| !p.is_empty()).or_else(|| crate::coffre::avec(&app, |c, _| Ok(c.secret(&cle, ""))).ok().flatten());
        match &mdp {
            Some(m) if m.contains('\n') => return Err("mot de passe non accepté".into()),
            Some(m) => { prive("secret", &format!("vpn.secrets.password:{m}\n"), |f| nm(&["connection", "up", "uuid", &id, "passwd-file", f], 60))?; }
            None => { nm(&["connection", "up", "uuid", &id], 60)?; }
        }
        if let (true, Some(m)) = (keep, &mdp) { let _ = crate::coffre::avec(&app, |c, p| c.garder_secret(p, &cle, "", m)); }
        liste()
    }).await
}

#[tauri::command]
pub async fn vpn_remove(app: tauri::AppHandle, id: String) -> Result<Vec<Vpn>, String> {
    hors_fil(move || {
        connu(&id)?;
        nm(&["connection", "delete", "uuid", &id], 20)?;
        let _ = crate::coffre::avec(&app, |c, p| c.oublier_secret(p, &format!("vpn:{id}"), ""));
        liste()
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn connexions() {
        let l = lire("a-1:Maison\\: salon:802-11-wireless:yes\nb-2:travail:vpn:no\nc-3:wg\\:0:wireguard:yes\n");
        assert_eq!(l, [Vpn { id: "b-2".into(), name: "travail".into(), kind: "OpenVPN".into(), active: false }, Vpn { id: "c-3".into(), name: "wg:0".into(), kind: "WireGuard".into(), active: true }]);
    }
    #[test]
    fn configurations() {
        assert_eq!(type_de("[Interface]\nPrivateKey = x\n[Peer]\n"), Some("wireguard"));
        assert_eq!(type_de("client\ndev tun\nremote vpn.exemple.fr 1194\n<ca>\n…"), Some("openvpn"));
        assert_eq!(type_de("bonjour"), None);
        assert_eq!(fichiers_manquants("ca ca.crt\nkey [inline]\ncertifier x\ntls-auth ta.key 1\n"), ["ca.crt", "ta.key"]);
        assert_eq!(nom_de("Mon VPN très long.conf"), "Mon-VPN-tr-s-lo");
        assert_eq!(nom_de("….ovpn"), "vpn");
    }
    #[test]
    fn fichier_prive_puis_efface() {
        let mut vu = String::new();
        prive("a.conf", "secret", |p| { vu = p.into(); assert_eq!(std::fs::read_to_string(p).unwrap(), "secret"); Ok(()) }).unwrap();
        assert!(!std::path::Path::new(&vu).exists());
    }
}
