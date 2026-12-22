//! Retour en arrière : copies du système prises avant chaque mise à jour (`linux/lumen-retour`, disque en Btrfs).
//! La liste se lit sans droits ; toute action passe par pkexec.

use crate::ctl_cmd::{ok_for, run_for};
use serde::Serialize;
use std::path::Path;

const HELPER: &str = "/usr/libexec/lumen-os/lumen-retour";

#[derive(Serialize, Debug, PartialEq)]
pub struct Copie {
    /// Date de la copie, « 20261222-153000 » : son identifiant.
    pub id: String,
    /// Version de Lumen OS qu'elle contient (vide : inconnue).
    pub version: String,
    pub reason: String,
}

#[derive(Serialize)]
pub struct Retour {
    pub copies: Vec<Copie>,
    /// Copie sur laquelle l'ordinateur a démarré (None : le système habituel).
    pub booted: Option<String>,
}

fn valide(id: &str) -> bool { id.len() == 15 && id.bytes().enumerate().all(|(i, b)| if i == 8 { b == b'-' } else { b.is_ascii_digit() }) }

/// Liste écrite par lumen-retour : « ID|version|motif ».
pub fn parse_copies(s: &str) -> Vec<Copie> {
    s.lines().filter_map(|l| {
        let mut p = l.splitn(3, '|');
        let id = p.next().filter(|i| valide(i))?.to_string();
        Some(Copie { id, version: p.next()?.to_string(), reason: p.next()?.to_string() })
    }).collect()
}

/// Racine du système en cours (« findmnt -no FSTYPE,FSROOT / ») : None si le retour en arrière est impossible,
/// sinon la copie sur laquelle on a démarré, s'il y en a une.
pub fn parse_root(s: &str) -> Option<Option<String>> {
    let root = s.trim().strip_prefix("btrfs")?.trim();
    if root == "/@" { return Some(None); }
    root.strip_prefix("/@retour-").filter(|i| valide(i)).map(|i| Some(i.to_string()))
}

/// None : ordinateur sans copies possibles (autre système de fichiers, mode essai).
#[tauri::command]
pub async fn rollback_info() -> Option<Retour> {
    if !cfg!(target_os = "linux") || !Path::new(HELPER).exists() || Path::new("/run/live/medium").is_dir() { return None; }
    tauri::async_runtime::spawn_blocking(|| {
        let booted = parse_root(&ok_for("findmnt", &["-no", "FSTYPE,FSROOT", "/"], 5).ok()?)?;
        Some(Retour { copies: parse_copies(&std::fs::read_to_string("/var/lib/lumen-os/retours").unwrap_or_default()), booted })
    }).await.ok().flatten()
}

#[tauri::command]
pub async fn rollback_do(action: String, id: Option<String>) -> Result<(), String> {
    let args: Vec<String> = match (action.as_str(), id) {
        ("creer", None) => vec!["creer".into(), "Copie demandée".into()],
        ("garder", None) => vec!["garder".into()],
        ("restaurer" | "supprimer", Some(i)) if valide(&i) => vec![action, i],
        _ => return Err("action inconnue".into()),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let mut a = vec![HELPER];
        a.extend(args.iter().map(String::as_str));
        let o = run_for("pkexec", &a, 600)?;
        match o.status.code() {
            Some(0) => Ok(()),
            Some(126) | Some(127) => Err("mot de passe refusé ou demande annulée".to_string()),
            _ => Err(String::from_utf8_lossy(&o.stderr).lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("erreur inconnue").trim().to_string()),
        }
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_lues() {
        let c = parse_copies("20261222-153000|1.1.60|Avant une mise à jour\n../x|1|y\n20261221-010203||Copie | demandée\nabîmé\n");
        assert_eq!(c.len(), 2);
        assert_eq!((c[0].version.as_str(), c[1].reason.as_str()), ("1.1.60", "Copie | demandée"));
    }

    #[test]
    fn racine_reconnue() {
        assert_eq!(parse_root("btrfs /@\n"), Some(None));
        assert_eq!(parse_root("btrfs  /@retour-20261222-153000"), Some(Some("20261222-153000".into())));
        assert_eq!(parse_root("ext4 /"), None);
        assert_eq!(parse_root("btrfs /"), None);
        assert_eq!(parse_root("btrfs /@autre"), None);
    }
}
