//! Coupure de courant et disque plein sur de vrais systèmes de fichiers : gestes joués par linux/test-coupure.sh, qui
//! prépare les disques, « coupe » (copie de l'image du disque telle qu'elle est à cet instant) et regarde ce qu'il reste.

use crate::{backup_cmd, coffre, files_cmd, sur, versions};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

fn var(n: &str) -> PathBuf { std::env::var_os(n).unwrap_or_else(|| panic!("{n} manque : lancer linux/test-coupure.sh")).into() }
fn couper() { assert!(std::process::Command::new(var("COUPER")).status().unwrap().success()); }
fn transfert(a: &Path, b: &Path, cut: bool, disque: bool) -> Result<(), String> { files_cmd::transfer(a, b, cut, disque, &mut files_cmd::Suivi::new(&AtomicBool::new(false), &mut |_, _| {})) }
fn entree(n: usize) -> coffre::Entree { serde_json::from_value(serde_json::json!({ "id": "", "site": format!("s{n}.fr"), "user": "moi", "password": format!("p{n}"), "note": "", "t": 0 })).unwrap() }

#[test]
#[ignore = "demande de vrais disques : sudo linux/test-coupure.sh"]
fn geste() {
    let (m, c) = (var("MAISON"), var("CLE"));
    let doc = m.join("Documents");
    match std::env::var("GESTE").unwrap().as_str() {
        "deplacer-vers-maison" => { transfert(&c.join("Photos"), &doc.join("Photos"), true, false).unwrap();
            // La clé est éjectée proprement, puis le courant est coupé.
            assert!(std::process::Command::new("sync").args(["-f".as_ref(), c.as_os_str()]).status().unwrap().success());
            couper();
        }
        "deplacer-vers-cle" => { transfert(&doc.join("Vacances"), &c.join("Vacances"), true, true).unwrap(); couper(); }
        "copier-vers-cle" => { transfert(&doc.join("Vacances"), &c.join("Vacances"), false, true).unwrap(); couper(); }
        "sauvegarder" => { backup_cmd::pack(&[(doc.clone(), "Documents".into())], "{}", &c.join("Sauvegardes"), "Sauvegarde 1", None).unwrap(); couper(); }
        // Enregistre sans arrêt ; la coupure vient du dehors, à un moment quelconque. « dit » : dernier état annoncé enregistré.
        "ecrire-sans-arret" => for i in 1u32.. {
            sur::ecrire(&doc.join("lettre.txt"), format!("{i}\n").repeat(20_000).as_bytes(), None).unwrap();
            std::fs::write(var("DIT"), i.to_string()).unwrap();
        },
        "coffre" => {
            let (p, mut k) = (m.join("coffre.json"), coffre::Coffre::default());
            k.creer(&p, "secret").unwrap();
            for i in 0..20 { k.garder(&p, entree(i)).unwrap(); }
            couper();
        }
        "coffre-relire" => { let mut k = coffre::Coffre::default(); assert!(k.ouvrir(&m.join("coffre.json"), "secret").unwrap()); assert_eq!(k.pour("s19.fr").len(), 1); }
        "versions" => {
            let r = versions::Reserve::ouvrir(m.clone(), m.join(".v"), 1 << 30).unwrap();
            let p = doc.join("rapport.txt");
            for i in 1..=3 { sur::ecrire(&p, format!("état {i} ").repeat(5000).as_bytes(), None).unwrap(); r.garder(std::slice::from_ref(&p)); std::thread::sleep(std::time::Duration::from_millis(20)); }
            couper();
        }
        // Chaque version annoncée doit pouvoir être relue.
        "versions-relire" => {
            let r = versions::Reserve::ouvrir(m.clone(), m.join(".v"), 1 << 30).unwrap();
            r.passage(std::slice::from_ref(&doc), &AtomicBool::new(true));
            let l = r.identifiants("Documents/rapport.txt");
            assert!(!l.is_empty());
            for id in l { let p = r.dupliquer("Documents/rapport.txt", id, "relu.txt").unwrap(); assert!(std::fs::read_to_string(p).unwrap().starts_with("état ")); }
        }
        "plein-ecrire" => { for n in ["lettre.txt", "double.txt"] { let e = sur::ecrire(&doc.join(n), &vec![b'x'; 3 << 20], None).unwrap_err(); println!("{n} : {e}"); } }
        "plein-copier" => println!("{}", transfert(&c.join("Photos"), &doc.join("Photos"), true, false).unwrap_err()),
        "plein-sauvegarder" => println!("{}", backup_cmd::pack(&[(c.join("Photos"), "Documents".into())], "{}", &m.join("Sauvegardes"), "Sauvegarde 1", None).unwrap_err()),
        "plein-coffre" => {
            let (p, mut k) = (m.join("coffre.json"), coffre::Coffre::default());
            assert!(k.ouvrir(&p, "secret").unwrap());
            let gros = coffre::Entree { note: "x".repeat(20_000), ..entree(99) };
            println!("{:?}", k.garder(&p, gros));
        }
        "plein-jeter" => println!("{:?}", trash::delete(doc.join("Vacances"))),
        g => panic!("geste inconnu : {g}"),
    }
}
