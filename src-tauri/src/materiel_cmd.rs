//! Matériel : modes d'alimentation (power-profiles-daemon), santé des disques (udisks2, sans droits) et mises à jour
//! des micrologiciels (fwupd). Tout service absent donne None : l'interface cache alors la carte.

use serde::Serialize;

// ---------------------------------------------------------------- Alimentation

#[derive(Serialize, Debug, PartialEq)]
pub struct Energie { /** « power-saver », « balanced », « performance » : ceux que l'ordinateur propose. */ modes: Vec<String>, actuel: String, /** Performances bridées en ce moment (chaleur, ordinateur sur les genoux). */ limite: String }

#[cfg(target_os = "linux")]
async fn profils() -> zbus::Result<zbus::Proxy<'static>> {
    let c = zbus::Connection::system().await?;
    // Le nom a changé en 2024 ; l'ancien reste celui des versions plus vieilles.
    let p = zbus::Proxy::new(&c, "org.freedesktop.UPower.PowerProfiles", "/org/freedesktop/UPower/PowerProfiles", "org.freedesktop.UPower.PowerProfiles").await?;
    if p.get_property::<String>("ActiveProfile").await.is_ok() { return Ok(p); }
    zbus::Proxy::new(&c, "net.hadess.PowerProfiles", "/net/hadess/PowerProfiles", "net.hadess.PowerProfiles").await
}

#[tauri::command]
pub async fn energie_get() -> Option<Energie> {
    #[cfg(target_os = "linux")]
    {
        use std::collections::HashMap;
        use zbus::zvariant::OwnedValue;
        let p = profils().await.ok()?;
        let actuel = p.get_property::<String>("ActiveProfile").await.ok()?;
        let l = p.get_property::<Vec<HashMap<String, OwnedValue>>>("Profiles").await.ok()?;
        let modes = l.iter().filter_map(|m| <&str>::try_from(m.get("Profile")?).ok().map(str::to_string)).collect();
        Some(Energie { modes, actuel, limite: p.get_property("PerformanceDegraded").await.unwrap_or_default() })
    }
    #[cfg(not(target_os = "linux"))]
    None
}

#[tauri::command]
pub async fn energie_set(mode: String) -> Result<(), String> {
    if !["power-saver", "balanced", "performance"].contains(&mode.as_str()) { return Err("mode inconnu".into()); }
    #[cfg(target_os = "linux")]
    { profils().await.map_err(|e| e.to_string())?.set_property("ActiveProfile", mode).await.map_err(|e| e.to_string()) }
    #[cfg(not(target_os = "linux"))]
    Err("indisponible sur ce système".into())
}

// ---------------------------------------------------------------- Disques

#[derive(Serialize, Debug, PartialEq, Clone, Default)]
pub struct Disque { /** Numéro de série : reste le même d'un démarrage à l'autre. */ id: String, nom: String, taille: u64, /** « bon », « usure », « danger » ou « inconnu ». */ etat: &'static str, detail: String, temperature: Option<i64>, heures: Option<u64> }

/// Mesures d'un disque, telles que le disque les donne (SMART).
#[derive(Default, Debug)]
struct Mesures { lues: bool, panne: bool, /** Attributs hors des limites du fabricant. */ hors_limites: i64, secteurs: i64, alertes: Vec<String>, /** % de la durée de vie prévue. */ usure: Option<u64>, reserve: Option<(u64, u64)> }

fn juger(m: &Mesures) -> (&'static str, String) {
    if !m.lues { return ("inconnu", "Ce disque ne dit rien de son état".into()); }
    let a = |s: &str| m.alertes.iter().any(|x| x == s);
    if a("readonly") { return ("danger", "Le disque refuse désormais toute écriture".into()); }
    if a("spare") || m.reserve.is_some_and(|(r, seuil)| seuil > 0 && r < seuil) { return ("danger", "Sa réserve de mémoire de secours est épuisée".into()); }
    if m.panne || m.hors_limites > 0 || a("degraded") || a("volatile_mem") || a("pmr_readonly") { return ("danger", "Le disque annonce lui-même une panne prochaine".into()); }
    if m.secteurs > 0 { return ("usure", format!("{} zone{} abîmée{}", m.secteurs, if m.secteurs > 1 { "s" } else { "" }, if m.secteurs > 1 { "s" } else { "" })); }
    if let Some(u) = m.usure.filter(|u| *u >= 90) { return ("usure", format!("{u} % de sa durée de vie prévue est consommée")); }
    if a("temperature") { return ("usure", "Il a trop chaud : vérifiez l’aération de l’ordinateur".into()); }
    ("bon", m.usure.map(|u| format!("{u} % de sa durée de vie prévue est consommée")).unwrap_or_default())
}

#[cfg(target_os = "linux")]
async fn disques_lus() -> zbus::Result<Vec<Disque>> {
    use std::collections::HashMap;
    use zbus::zvariant::{OwnedValue, Value};
    type Props = HashMap<String, OwnedValue>;
    const U: &str = "org.freedesktop.UDisks2";
    let c = zbus::Connection::system().await?;
    let om = zbus::fdo::ObjectManagerProxy::builder(&c).destination(U)?.path("/org/freedesktop/UDisks2")?.build().await?;
    let mut l = Vec::new();
    let vide: HashMap<&str, Value> = HashMap::new();
    // Relevés anciens ou absents : demandés au disque, sans le réveiller.
    let reveil: HashMap<&str, Value> = HashMap::from([("nowakeup", Value::from(true))]);
    for (chemin, ifs) in om.get_managed_objects().await? {
        let d = |n: &str| ifs.iter().find(|(i, _)| i.as_str() == format!("{U}.{n}")).map(|(_, p)| p);
        let Some(lecteur) = d("Drive") else { continue };
        let txt = |p: &Props, k: &str| p.get(k).and_then(|v| <&str>::try_from(v).ok()).unwrap_or_default().trim().to_string();
        let ent = |p: &Props, k: &str| p.get(k).and_then(|v| match &**v { Value::U8(x) => Some(*x as i64), Value::U16(x) => Some(*x as i64), Value::I32(x) => Some(*x as i64), Value::U32(x) => Some(*x as i64), Value::I64(x) => Some(*x), Value::U64(x) => Some(*x as i64), Value::F64(x) => Some(*x as i64), _ => None });
        let oui = |p: &Props, k: &str| p.get(k).is_some_and(|v| matches!(&**v, Value::Bool(true)));
        let taille = ent(lecteur, "Size").unwrap_or(0) as u64;
        let (ata, nvme) = (d("Drive.Ata"), d("NVMe.Controller"));
        if taille == 0 || oui(lecteur, "Removable") || oui(lecteur, "Optical") || (ata.is_none() && nvme.is_none()) { continue; }
        let kelvin = |p: &Props| ent(p, "SmartTemperature").filter(|t| *t > 0).map(|t| t - 273);
        let mut m = Mesures::default();
        let (mut temperature, mut heures) = (None, None);
        for (iface, p) in [("Drive.Ata", ata), ("NVMe.Controller", nvme)] {
            let Some(p) = p else { continue };
            if iface == "Drive.Ata" && !oui(p, "SmartEnabled") { continue; }
            let px = zbus::Proxy::new(&c, U, chemin.clone(), format!("{U}.{iface}")).await?;
            let mut p = p.clone();
            if ent(&p, "SmartUpdated").unwrap_or(0) == 0 && px.call_method("SmartUpdate", &(&reveil,)).await.is_ok() {
                for k in ["SmartUpdated", "SmartFailing", "SmartNumBadSectors", "SmartNumAttributesFailing", "SmartTemperature", "SmartPowerOnSeconds", "SmartPowerOnHours", "SmartCriticalWarning"] {
                    if let Ok(v) = px.get_property::<OwnedValue>(k).await { p.insert(k.into(), v); }
                }
            }
            if ent(&p, "SmartUpdated").unwrap_or(0) == 0 { continue; }
            m.lues = true;
            m.panne = oui(&p, "SmartFailing");
            m.hors_limites = ent(&p, "SmartNumAttributesFailing").unwrap_or(0);
            m.secteurs = ent(&p, "SmartNumBadSectors").unwrap_or(0);
            m.alertes = p.get("SmartCriticalWarning").and_then(|v| Vec::<String>::try_from(v.clone()).ok()).unwrap_or_default();
            temperature = kelvin(&p);
            heures = ent(&p, "SmartPowerOnHours").or(ent(&p, "SmartPowerOnSeconds").map(|s| s / 3600)).filter(|h| *h > 0).map(|h| h as u64);
            if iface == "NVMe.Controller" {
                if let Ok(a) = px.call_method("SmartGetAttributes", &(&vide,)).await.and_then(|r| r.body().deserialize::<Props>()) {
                    m.usure = ent(&a, "percent_used").map(|x| x as u64);
                    m.reserve = ent(&a, "avail_spare").zip(ent(&a, "spare_thresh")).map(|(x, y)| (x as u64, y as u64));
                }
            }
        }
        let (etat, detail) = juger(&m);
        let nom = format!("{} {}", txt(lecteur, "Vendor"), txt(lecteur, "Model")).trim().to_string();
        let id = Some(txt(lecteur, "Serial")).filter(|s| !s.is_empty()).unwrap_or(txt(lecteur, "Id"));
        l.push(Disque { id, nom: if nom.is_empty() { "Disque".into() } else { nom }, taille, etat, detail, temperature, heures });
    }
    l.sort_by(|a, b| a.nom.cmp(&b.nom).then(a.id.cmp(&b.id)));
    Ok(l)
}

/// Disques internes et ce qu'ils disent de leur santé ; vide si rien ne la surveille.
#[tauri::command]
pub async fn disques_sante() -> Vec<Disque> {
    #[cfg(target_os = "linux")]
    { disques_lus().await.unwrap_or_default() }
    #[cfg(not(target_os = "linux"))]
    Vec::new()
}

// ---------------------------------------------------------------- Micrologiciels

#[derive(Serialize, Debug, PartialEq)]
pub struct Micrologiciel { id: String, nom: String, actuelle: String, nouvelle: String, resume: String, /** Corrige une faille ou un défaut grave. */ urgent: bool, /** S'installe au redémarrage. */ redemarrage: bool }

fn lire_fwupd(t: &str) -> Vec<Micrologiciel> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(t) else { return Vec::new() };
    let s = |o: &serde_json::Value, k: &str| o[k].as_str().unwrap_or_default().trim().to_string();
    v["Devices"].as_array().into_iter().flatten().filter_map(|d| {
        let r = d["Releases"].as_array()?.first()?;
        let id = s(d, "DeviceId");
        // Seul un identifiant (empreinte SHA-1) repart vers fwupdmgr.
        if id.len() != 40 || !id.bytes().all(|b| b.is_ascii_hexdigit()) { return None; }
        let drapeau = |f: &str| d["Flags"].as_array().is_some_and(|l| l.iter().any(|x| x == f));
        Some(Micrologiciel { id, nom: [s(d, "Vendor"), s(d, "Name")].join(" ").trim().to_string(), actuelle: s(d, "Version"), nouvelle: s(r, "Version"), resume: s(r, "Summary"),
            urgent: matches!(s(r, "Urgency").as_str(), "critical" | "high"), redemarrage: drapeau("needs-reboot") || drapeau("usable-during-update") })
    }).collect()
}

/// Mises à jour disponibles ; None si l'ordinateur n'a pas de quoi les chercher.
#[tauri::command]
pub async fn micrologiciels() -> Option<Vec<Micrologiciel>> {
    tauri::async_runtime::spawn_blocking(|| {
        let o = crate::ctl_cmd::run_for("fwupdmgr", &["get-updates", "--json"], 60).ok()?;
        // Code 2 : rien à mettre à jour. Autre échec : service absent (machine virtuelle sans matériel géré).
        matches!(o.status.code(), Some(0 | 2)).then(|| lire_fwupd(&String::from_utf8_lossy(&o.stdout)))
    }).await.ok()?
}

/// Installe une mise à jour ; la demande de mot de passe vient du système (polkit).
#[tauri::command]
pub async fn micrologiciel_maj(id: String) -> Result<(), String> {
    if id.len() != 40 || !id.bytes().all(|b| b.is_ascii_hexdigit()) { return Err("appareil inconnu".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let o = crate::ctl_cmd::run_for("fwupdmgr", &["update", &id, "-y", "--no-reboot-check", "--json"], 1200)?;
        if o.status.success() { return Ok(()); }
        let t = format!("{}\n{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr));
        let b = t.to_lowercase();
        Err(if b.contains("not authorized") || b.contains("auth-failed") || b.contains("authorization") { "mot de passe refusé ou non donné".into() }
            else if b.contains("ac power") || b.contains("battery") { "branchez l’ordinateur sur le secteur, batterie assez chargée, puis réessayez".into() }
            else { serde_json::from_str::<serde_json::Value>(&t).ok().and_then(|v| v["Error"]["Message"].as_str().map(str::to_string)).unwrap_or_else(|| t.lines().map(str::trim).rfind(|l| !l.is_empty()).unwrap_or("échec").to_string()) })
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn juge_la_sante_d_un_disque() {
        let j = |m: Mesures| juger(&m).0;
        let ok = || Mesures { lues: true, ..Default::default() };
        assert_eq!(j(Mesures::default()), "inconnu");
        assert_eq!(juger(&ok()), ("bon", String::new()));
        assert_eq!(j(Mesures { panne: true, ..ok() }), "danger");
        assert_eq!(j(Mesures { hors_limites: 1, ..ok() }), "danger");
        assert_eq!(j(Mesures { alertes: vec!["readonly".into()], ..ok() }), "danger");
        assert_eq!(j(Mesures { reserve: Some((3, 10)), ..ok() }), "danger");
        assert_eq!(j(Mesures { reserve: Some((100, 10)), usure: Some(4), ..ok() }), "bon");
        assert_eq!(j(Mesures { usure: Some(95), ..ok() }), "usure");
        assert_eq!(j(Mesures { alertes: vec!["temperature".into()], ..ok() }), "usure");
        assert_eq!(juger(&Mesures { secteurs: 2, ..ok() }), ("usure", "2 zones abîmées".into()));
        // Nombre inconnu (-1) : pas une alerte.
        assert_eq!(j(Mesures { secteurs: -1, ..ok() }), "bon");
    }

    #[test]
    fn lit_les_mises_a_jour_de_fwupd() {
        let id = "a".repeat(40);
        let t = format!(r#"{{"Devices":[{{"Name":"System Firmware","DeviceId":"{id}","Vendor":"Marque","Version":"1.2","Flags":["internal","updatable","needs-reboot"],"Releases":[{{"Version":"1.4","Urgency":"critical","Summary":"BIOS"}},{{"Version":"1.3"}}]}},{{"Name":"Sans suite","DeviceId":"{id}","Releases":[]}},{{"Name":"x","DeviceId":"--force","Releases":[{{"Version":"2"}}]}}]}}"#);
        assert_eq!(lire_fwupd(&t), vec![Micrologiciel { id, nom: "Marque System Firmware".into(), actuelle: "1.2".into(), nouvelle: "1.4".into(), resume: "BIOS".into(), urgent: true, redemarrage: true }]);
        assert!(lire_fwupd("{\"Error\":{\"Code\":9}}").is_empty() && lire_fwupd("No updates").is_empty());
    }

    /// Avec les vrais services : dbus, udisksd, fwupd et power-profiles-daemon lancés, `cargo test --lib -- --ignored vrai_materiel --nocapture`.
    #[test]
    #[ignore = "demande les services du système"]
    fn vrai_materiel() {
        tauri::async_runtime::block_on(async { println!("{:?}\n{:?}\n{:?}", energie_get().await, disques_sante().await, micrologiciels().await) });
    }
}
