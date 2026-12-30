//! Applis qui restent ouvertes sans fenêtre (Discord, Steam, Telegram…) : leur petite icône, à droite de la barre des tâches.
//! Lumen OS tient le service org.kde.StatusNotifierWatcher de la session, auquel ces applis s'annoncent ; il lit leur
//! icône, leur nom et leur menu (com.canonical.dbusmenu). Sans lui, une appli fermée continuerait de tourner sans que la
//! personne puisse la voir ni la quitter. Seulement dans la session Lumen OS.

use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct Icone { /** « service|chemin » : adresse de l'appli sur le bus. */ pub id: String, pub titre: String, /** Appli installée, ou « exe:programme ». */ pub app: Option<String>, pub image: Option<String>, /** Demande l'attention (message reçu…). */ pub attention: bool }

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct Entree { pub id: i32, pub titre: String, pub actif: bool, pub coche: Option<bool>, pub sep: bool, pub enfants: Vec<Entree> }

/// Adresse annoncée par une appli : un nom de service, ou seulement un chemin (le service est alors celui qui parle).
pub fn adresse(annonce: &str, qui: &str) -> Option<(String, String)> {
    const CHEMIN: &str = "/StatusNotifierItem";
    if annonce.len() > 255 || qui.is_empty() { return None; }
    if annonce.starts_with('/') { return Some((qui.into(), annonce.into())); }
    match annonce.split_once('/') {
        Some((s, c)) if !s.is_empty() => Some((s.into(), format!("/{c}"))),
        None if !annonce.is_empty() => Some((annonce.into(), CHEMIN.into())),
        _ => None,
    }
}

/// Libellé d'un menu : « _Quitter » → « Quitter », « a__b » → « a_b ».
pub fn libelle(s: &str) -> String {
    let mut out = String::new();
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() { if c == '_' { if it.peek() == Some(&'_') { it.next(); out.push('_'); } } else if !c.is_control() { out.push(c); } }
    out.trim().chars().take(80).collect()
}

/// Images d'une icône (largeur, hauteur, pixels ARGB, octet fort d'abord), au format que lit `icon_from_netwm`.
pub fn pixels(l: &[(i32, i32, Vec<u8>)]) -> Vec<u32> {
    let mut v = Vec::new();
    for (w, h, d) in l {
        if !(1..=512).contains(w) || !(1..=512).contains(h) || d.len() != (*w * *h * 4) as usize { continue; }
        v.extend([*w as u32, *h as u32]);
        v.extend(d.chunks_exact(4).map(|p| u32::from_be_bytes([p[0], p[1], p[2], p[3]])));
    }
    v
}

#[cfg(target_os = "linux")]
mod srv {
    use super::*;
    use futures_util::StreamExt;
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};
    use std::time::Duration;
    use tauri::{AppHandle, Emitter};
    use zbus::zvariant::{OwnedValue, Structure, Value};
    use zbus::{proxy::CacheProperties, Connection, Proxy};

    const ITEM: &str = "org.kde.StatusNotifierItem";
    const MAX: usize = 32;
    static ICONES: Mutex<Vec<Icone>> = Mutex::new(Vec::new());
    static BUS: OnceLock<Connection> = OnceLock::new();
    fn icones() -> std::sync::MutexGuard<'static, Vec<Icone>> { ICONES.lock().unwrap_or_else(|e| e.into_inner()) }
    pub fn liste() -> Vec<Icone> { icones().iter().filter(|i| !i.titre.is_empty() || i.app.is_some() || i.image.is_some()).cloned().collect() }

    struct Veilleur { app: AppHandle }

    #[zbus::interface(name = "org.kde.StatusNotifierWatcher")]
    impl Veilleur {
        async fn register_status_notifier_item(&self, service: String, #[zbus(header)] h: zbus::message::Header<'_>, #[zbus(signal_emitter)] s: zbus::object_server::SignalEmitter<'_>) {
            let Some((serv, chemin)) = adresse(&service, &h.sender().map(|s| s.to_string()).unwrap_or_default()) else { return };
            let id = format!("{serv}|{chemin}");
            {
                let mut l = icones();
                if l.len() >= MAX || l.iter().any(|i| i.id == id) { return; }
                l.push(Icone { id: id.clone(), ..Default::default() });
            }
            let _ = Self::status_notifier_item_registered(&s, &format!("{serv}{chemin}")).await;
            let app = self.app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = suivre(&app, &id, &serv, &chemin).await;
                icones().retain(|i| i.id != id);
                let _ = app.emit_to("main", "lumen:zone", liste());
            });
        }
        fn register_status_notifier_host(&self, _service: String) {}
        #[zbus(property)]
        fn registered_status_notifier_items(&self) -> Vec<String> { icones().iter().map(|i| i.id.replacen('|', "", 1)).collect() }
        #[zbus(property)]
        fn is_status_notifier_host_registered(&self) -> bool { true }
        #[zbus(property)]
        fn protocol_version(&self) -> i32 { 0 }
        #[zbus(signal)]
        async fn status_notifier_item_registered(s: &zbus::object_server::SignalEmitter<'_>, service: &str) -> zbus::Result<()>;
        #[zbus(signal)]
        async fn status_notifier_item_unregistered(s: &zbus::object_server::SignalEmitter<'_>, service: &str) -> zbus::Result<()>;
        #[zbus(signal)]
        async fn status_notifier_host_registered(s: &zbus::object_server::SignalEmitter<'_>) -> zbus::Result<()>;
    }

    /// Une appli bloquée ne doit pas bloquer les autres : toute question a un délai.
    async fn delai<T>(s: u64, f: impl std::future::Future<Output = zbus::Result<T>>) -> zbus::Result<T> {
        tokio::time::timeout(Duration::from_secs(s), f).await.unwrap_or_else(|_| Err(zbus::Error::Failure("pas de réponse".into())))
    }
    async fn mandataire(serv: &str, chemin: &str, iface: &'static str) -> zbus::Result<Proxy<'static>> {
        let c = BUS.get().ok_or_else(|| zbus::Error::Failure("bus fermé".into()))?;
        zbus::proxy::Builder::new(c).destination(serv.to_string())?.path(chemin.to_string())?.interface(iface)?.cache_properties(CacheProperties::No).build().await
    }
    async fn proprietes(serv: &str, chemin: &str) -> zbus::Result<HashMap<String, OwnedValue>> {
        let p = mandataire(serv, chemin, "org.freedesktop.DBus.Properties").await?;
        delai(5, p.call("GetAll", &(ITEM,))).await
    }
    fn texte(m: &HashMap<String, OwnedValue>, k: &str) -> String {
        m.get(k).and_then(|v| <&str>::try_from(v).ok()).map(|s| s.chars().filter(|c| !c.is_control()).take(120).collect::<String>().trim().to_string()).unwrap_or_default()
    }
    fn images(m: &HashMap<String, OwnedValue>, k: &str) -> Option<String> {
        let l: Vec<(i32, i32, Vec<u8>)> = m.get(k)?.try_clone().ok()?.try_into().ok()?;
        crate::xwin_cmd::icon_from_netwm(&pixels(&l))
    }

    /// Lit l'icône ; None : l'appli demande de ne pas la montrer.
    fn lire(id: &str, app: Option<String>, m: &HashMap<String, OwnedValue>) -> Option<Icone> {
        let statut = texte(m, "Status");
        if statut == "Passive" { return None; }
        let attention = statut == "NeedsAttention";
        let bulle = m.get("ToolTip").and_then(|v| v.downcast_ref::<Structure>().ok()).and_then(|s| s.fields().get(2).and_then(|f| f.downcast_ref::<String>().ok())).unwrap_or_default();
        let titre = [texte(m, "Title"), crate::notif_srv::plain(&bulle)].into_iter().find(|t| !t.is_empty()).unwrap_or_default();
        let image = attention.then(|| images(m, "AttentionIconPixmap")).flatten().or_else(|| images(m, "IconPixmap")).or_else(|| crate::apps_cmd::icone_nommee(&texte(m, "IconName")));
        Some(Icone { id: id.into(), titre, app, image, attention })
    }

    /// Suit une icône tant que son appli est là. Se termine quand elle quitte le bus.
    async fn suivre(app: &AppHandle, id: &str, serv: &str, chemin: &str) -> zbus::Result<()> {
        let c = BUS.get().ok_or_else(|| zbus::Error::Failure("bus fermé".into()))?;
        let dbus = zbus::fdo::DBusProxy::new(c).await?;
        // Suivi avant la première lecture : une appli qui s'arrête entre les deux ne laisse pas son icône.
        let mut fin = dbus.receive_name_owner_changed_with_args(&[(0, serv)]).await?;
        let p = mandataire(serv, chemin, ITEM).await?;
        let mut signaux = p.receive_all_signals().await?;
        let pid = dbus.get_connection_unix_process_id(serv.to_string().try_into()?).await?;
        let cle = tauri::async_runtime::spawn_blocking(move || crate::confid::appli_du_processus(pid)).await.ok().flatten();
        loop {
            // Certaines applis s'annoncent un instant avant d'être prêtes à répondre.
            let mut m = proprietes(serv, chemin).await;
            if m.is_err() { tokio::time::sleep(Duration::from_millis(500)).await; m = proprietes(serv, chemin).await; }
            let n = lire(id, cle.clone(), &m?).unwrap_or(Icone { id: id.into(), ..Default::default() });
            let change = icones().iter_mut().find(|i| i.id == id).is_some_and(|i| { let c = *i != n; *i = n; c });
            if change { let _ = app.emit_to("main", "lumen:zone", liste()); }
            loop {
                match futures_util::future::select(fin.next(), signaux.next()).await {
                    futures_util::future::Either::Left((Some(s), _)) => { if s.args().is_ok_and(|a| a.new_owner.is_none()) { return Ok(()); } }
                    futures_util::future::Either::Right((Some(_), _)) => break,
                    _ => return Ok(()),
                }
            }
            // Icônes animées (synchronisation…) : cinq lectures par seconde au plus.
            tokio::time::sleep(Duration::from_millis(200)).await;
            while let Some(Some(_)) = futures_util::FutureExt::now_or_never(signaux.next()) {}
        }
    }

    fn cible(id: &str) -> Result<(String, String), String> {
        if !icones().iter().any(|i| i.id == id) { return Err("cette appli n’est plus ouverte".into()); }
        id.split_once('|').map(|(s, c)| (s.to_string(), c.to_string())).ok_or("appli inconnue".into())
    }
    /// Clic : l'appli montre sa fenêtre. Faux si elle ne sait pas faire, ou n'a qu'un menu.
    pub async fn activer(id: &str, x: i32, y: i32) -> Result<bool, String> {
        let (s, c) = cible(id)?;
        let m = proprietes(&s, &c).await.map_err(|e| e.to_string())?;
        if m.get("ItemIsMenu").is_some_and(|v| bool::try_from(v).unwrap_or(false)) { return Ok(false); }
        let p = mandataire(&s, &c, ITEM).await.map_err(|e| e.to_string())?;
        Ok(delai(5, p.call::<_, _, ()>("Activate", &(x, y))).await.is_ok())
    }

    async fn menu_de(id: &str) -> Result<Proxy<'static>, String> {
        let (s, c) = cible(id)?;
        let m = proprietes(&s, &c).await.map_err(|e| e.to_string())?;
        let chemin = m.get("Menu").and_then(|v| <&zbus::zvariant::ObjectPath>::try_from(v).ok()).map(|p| p.to_string()).filter(|p| p != "/" && p != "/NO_DBUSMENU").ok_or("sans menu")?;
        mandataire(&s, &chemin, "com.canonical.dbusmenu").await.map_err(|e| e.to_string())
    }
    /// Une entrée du menu ; `reste` : profondeur encore permise.
    pub fn entree(s: &Structure, reste: u8) -> Option<Entree> {
        let f = s.fields();
        let id = f.first()?.downcast_ref::<i32>().ok()?;
        let p: HashMap<String, Value> = f.get(1)?.try_clone().ok()?.try_into().ok()?;
        let t = |k: &str| p.get(k).and_then(|v| v.downcast_ref::<String>().ok());
        let b = |k: &str| p.get(k).and_then(|v| v.downcast_ref::<bool>().ok()).unwrap_or(true);
        if !b("visible") { return None; }
        let coche = t("toggle-type").filter(|t| !t.is_empty()).map(|_| p.get("toggle-state").and_then(|v| v.downcast_ref::<i32>().ok()) == Some(1));
        let sous = f.get(2)?.downcast_ref::<zbus::zvariant::Array>().ok()?;
        let enfants = if reste == 0 { vec![] } else { sous.iter().take(100).filter_map(|v| {
            let v = if let Value::Value(b) = v { b } else { v };
            entree(&v.downcast_ref::<Structure>().ok()?, reste - 1)
        }).collect() };
        Some(Entree { id, titre: libelle(&t("label").unwrap_or_default()), actif: b("enabled"), coche, sep: t("type").as_deref() == Some("separator"), enfants })
    }
    pub async fn menu(id: &str) -> Result<Vec<Entree>, String> {
        let p = menu_de(id).await?;
        // Beaucoup d'applis ne remplissent leur menu qu'à ce moment ; d'autres ne connaissent pas cette question.
        let _ = delai(2, p.call::<_, _, bool>("AboutToShow", &(0i32,))).await;
        let r = delai(5, p.call_method("GetLayout", &(0i32, -1i32, Vec::<&str>::new()))).await.map_err(|e| e.to_string())?;
        let corps = r.body();
        let s: Structure = corps.deserialize().map_err(|e| e.to_string())?;
        let racine = s.fields().get(1).and_then(|v| v.downcast_ref::<Structure>().ok()).ok_or("menu illisible")?;
        Ok(entree(&racine, 4).map(|e| e.enfants).unwrap_or_default())
    }
    pub async fn choisir(id: &str, entree: i32) -> Result<(), String> {
        let p = menu_de(id).await?;
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as u32).unwrap_or(0);
        // « Quitter » : l'appli peut disparaître avant d'avoir répondu.
        let _ = delai(3, p.call::<_, _, ()>("Event", &(entree, "clicked", Value::from(0i32), t))).await;
        Ok(())
    }

    pub async fn run(app: AppHandle) -> zbus::Result<()> {
        let c = Connection::session().await?;
        let _ = BUS.set(c.clone());
        c.object_server().at("/StatusNotifierWatcher", Veilleur { app }).await?;
        c.request_name("org.kde.StatusNotifierWatcher").await?;
        let e = zbus::object_server::SignalEmitter::new(&c, "/StatusNotifierWatcher")?;
        // Lumen vient d'être relancé : les applis déjà ouvertes s'annoncent de nouveau.
        let _ = Veilleur::status_notifier_host_registered(&e).await;
        std::future::pending::<()>().await;
        Ok(())
    }
}

pub fn start(app: &tauri::AppHandle) {
    #[cfg(target_os = "linux")]
    if crate::lock_cmd::in_session() { let a = app.clone(); tauri::async_runtime::spawn(async move { let _ = srv::run(a).await; }); }
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}

#[tauri::command]
pub fn zone_liste() -> Vec<Icone> {
    #[cfg(target_os = "linux")]
    { srv::liste() }
    #[cfg(not(target_os = "linux"))]
    { vec![] }
}
#[tauri::command]
pub async fn zone_activer(id: String, x: i32, y: i32) -> Result<bool, String> {
    #[cfg(target_os = "linux")]
    { srv::activer(&id, x, y).await }
    #[cfg(not(target_os = "linux"))]
    { let _ = (id, x, y); Ok(false) }
}
#[tauri::command]
pub async fn zone_menu(id: String) -> Result<Vec<Entree>, String> {
    #[cfg(target_os = "linux")]
    { srv::menu(&id).await }
    #[cfg(not(target_os = "linux"))]
    { let _ = id; Ok(vec![]) }
}
#[tauri::command]
pub async fn zone_choisir(id: String, entree: i32) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    { srv::choisir(&id, entree).await }
    #[cfg(not(target_os = "linux"))]
    { let _ = (id, entree); Ok(()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adresses_annoncees() {
        let a = |s: &str| adresse(s, ":1.5").map(|(a, b)| format!("{a} {b}"));
        assert_eq!(a("org.kde.StatusNotifierItem-2-1").as_deref(), Some("org.kde.StatusNotifierItem-2-1 /StatusNotifierItem"));
        assert_eq!(a("/org/ayatana/NotificationItem/steam").as_deref(), Some(":1.5 /org/ayatana/NotificationItem/steam"));
        assert_eq!(a(":1.9/Autre").as_deref(), Some(":1.9 /Autre"));
        assert_eq!(a(""), None);
        assert_eq!(adresse("/x", ""), None);
    }

    #[test]
    fn libelles() {
        assert_eq!(libelle("_Quitter Discord"), "Quitter Discord");
        assert_eq!(libelle("a__b\n"), "a_b");
    }

    #[test]
    fn images_recues() {
        let v = pixels(&[(1, 1, vec![0xff, 1, 2, 3]), (2, 2, vec![0; 3]), (-1, 4, vec![])]);
        assert_eq!(v, [1, 1, 0xff010203]);
        assert!(crate::xwin_cmd::icon_from_netwm(&v).is_some());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn lit_un_menu() {
        use std::collections::HashMap;
        use zbus::zvariant::{StructureBuilder, Value};
        let e = |id: i32, p: Vec<(&str, Value<'static>)>, sous: Vec<Value<'static>>| StructureBuilder::new().add_field(id)
            .add_field(p.into_iter().map(|(k, v)| (k.to_string(), v)).collect::<HashMap<String, Value>>()).add_field(sous).build().unwrap();
        let m = e(0, vec![], vec![
            Value::from(e(1, vec![("label", "_Couper le son".into()), ("toggle-type", "checkmark".into()), ("toggle-state", 1i32.into())], vec![])),
            Value::from(e(2, vec![("type", "separator".into())], vec![])),
            Value::from(e(3, vec![("visible", false.into()), ("label", "Caché".into())], vec![])),
            Value::from(e(4, vec![("label", "Quitter".into()), ("enabled", false.into())], vec![])),
        ]);
        let l = srv::entree(&m, 4).unwrap().enfants;
        assert_eq!(l.iter().map(|e| (e.id, e.titre.as_str(), e.actif, e.coche, e.sep)).collect::<Vec<_>>(),
            [(1, "Couper le son", true, Some(true), false), (2, "", true, None, true), (4, "Quitter", false, None, false)]);
        assert!(srv::entree(&m, 0).unwrap().enfants.is_empty());
    }
}
