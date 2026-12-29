//! Notifications des autres applis (Firefox, Boutique, Discord…) : Lumen OS fait office de serveur
//! org.freedesktop.Notifications sur le bus D-Bus de la session et les affiche comme les siennes.
//! Seulement dans la session Lumen OS sur Linux ; ailleurs, le système garde son propre centre de notifications.
//! Aussi : verrouillage de l'écran juste avant la mise en veille (signal PrepareForSleep de logind), et
//! service org.freedesktop.ScreenSaver, par lequel un lecteur vidéo (Firefox, VLC…) empêche le verrouillage automatique.

use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;

/// Demandes en cours d'empêcher le verrouillage automatique : numéro → nom D-Bus de l'appli qui l'a demandé.
static INHIBIT: Mutex<Option<HashMap<u32, String>>> = Mutex::new(None);

/// Vrai si une appli (vidéo en cours…) demande de ne pas verrouiller l'écran.
pub fn inhibited() -> bool { INHIBIT.lock().map(|m| m.as_ref().is_some_and(|m| !m.is_empty())).unwrap_or(false) }

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn inhibit_add(cookie: u32, owner: String) { if let Ok(mut m) = INHIBIT.lock() { m.get_or_insert_with(HashMap::new).insert(cookie, owner); } }
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn inhibit_del(f: impl Fn(u32, &str) -> bool) { if let Ok(mut m) = INHIBIT.lock() { if let Some(m) = m.as_mut() { m.retain(|c, o| !f(*c, o)); } } }

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ExtNotif { pub id: u32, pub app: String, pub summary: String, pub body: String }

/// Texte simple : balises retirées (<b>, <a href>…) et entités courantes décodées.
pub fn plain(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut tag = false;
    for c in s.chars() {
        match c { '<' => tag = true, '>' if tag => tag = false, _ if !tag => out.push(c), _ => {} }
    }
    out.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&#39;", "'").replace("&amp;", "&").trim().to_string()
}

#[cfg(target_os = "linux")]
mod srv {
    use super::{plain, ExtNotif};
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicU32, Ordering};
    use tauri::Emitter;
    use zbus::zvariant::OwnedValue;

    struct Server { app: tauri::AppHandle, next: AtomicU32 }

    #[zbus::interface(name = "org.freedesktop.Notifications")]
    impl Server {
        #[allow(clippy::too_many_arguments)]
        async fn notify(&self, app_name: String, replaces_id: u32, _app_icon: String, summary: String, body: String,
                        _actions: Vec<String>, _hints: HashMap<String, OwnedValue>, _expire_timeout: i32) -> u32 {
            let id = if replaces_id != 0 { replaces_id } else { self.next.fetch_add(1, Ordering::Relaxed) };
            let n = ExtNotif { id, app: plain(&app_name), summary: plain(&summary), body: plain(&body) };
            if !n.summary.is_empty() || !n.body.is_empty() { let _ = self.app.emit("lumen:notif", n); }
            id
        }
        fn get_capabilities(&self) -> Vec<String> { vec!["body".into()] }
        fn get_server_information(&self) -> (String, String, String, String) {
            ("Lumen OS".into(), "Lumen OS".into(), env!("CARGO_PKG_VERSION").into(), "1.2".into())
        }
        async fn close_notification(&self, _id: u32) {}
    }

    /// org.freedesktop.ScreenSaver : Inhibit / UnInhibit, utilisés par les lecteurs vidéo et les navigateurs.
    struct Saver;
    /// Numéros communs aux deux adresses du service : sinon deux applis recevraient le même, et la première qui finit lèverait la demande de l'autre.
    static NUMERO: AtomicU32 = AtomicU32::new(1);

    #[zbus::interface(name = "org.freedesktop.ScreenSaver")]
    impl Saver {
        fn inhibit(&self, _app: String, _reason: String, #[zbus(header)] h: zbus::message::Header<'_>) -> u32 {
            let c = NUMERO.fetch_add(1, Ordering::Relaxed);
            super::inhibit_add(c, h.sender().map(|s| s.to_string()).unwrap_or_default());
            c
        }
        fn un_inhibit(&self, cookie: u32) { super::inhibit_del(|c, _| c == cookie); }
        fn get_active(&self) -> bool { false }
    }

    /// Une appli qui quitte sans lever sa demande (plantage) ne bloque pas le verrouillage pour toujours.
    async fn watch_owners(conn: &zbus::Connection) -> zbus::Result<()> {
        use futures_util::StreamExt;
        let mut s = zbus::fdo::DBusProxy::new(conn).await?.receive_name_owner_changed().await?;
        while let Some(sig) = s.next().await {
            if let Ok(a) = sig.args() {
                if a.new_owner.is_none() { let gone = a.name.to_string(); super::inhibit_del(|_, o| o == gone); }
            }
        }
        Ok(())
    }

    pub async fn run_saver() -> zbus::Result<()> {
        let mut b = zbus::connection::Builder::session()?.name("org.freedesktop.ScreenSaver")?;
        for path in ["/org/freedesktop/ScreenSaver", "/ScreenSaver"] { b = b.serve_at(path, Saver)?; }
        let conn = b.build().await?;
        watch_owners(&conn).await
    }

    #[zbus::proxy(interface = "org.freedesktop.login1.Manager", default_service = "org.freedesktop.login1", default_path = "/org/freedesktop/login1")]
    trait Login1 {
        fn inhibit(&self, what: &str, who: &str, why: &str, mode: &str) -> zbus::Result<zbus::zvariant::OwnedFd>;
        #[zbus(signal)]
        fn prepare_for_sleep(&self, start: bool) -> zbus::Result<()>;
    }

    /// Mise en veille (capot fermé, bouton, menu) : Lumen OS se verrouille avant, comme un vrai bureau.
    /// Un verrou « delay » de logind retarde la veille le temps que l'écran de verrouillage soit affiché et
    /// les autres fenêtres réduites : au réveil, rien de la session n'apparaît, même un instant.
    pub async fn watch_sleep(app: tauri::AppHandle) -> zbus::Result<()> {
        use futures_util::StreamExt;
        let conn = zbus::Connection::system().await?;
        let p = Login1Proxy::new(&conn).await?;
        let mut s = p.receive_prepare_for_sleep().await?;
        let take = || async { p.inhibit("sleep", "Lumen OS", "Verrouiller l’écran avant la mise en veille", "delay").await.ok() };
        let mut delay = take().await;
        while let Some(sig) = s.next().await {
            if sig.args().map(|a| a.start).unwrap_or(false) {
                crate::lock_cmd::engage(&app);
                let _ = app.emit("lumen:sleep", ());
                crate::lock_cmd::tokio_sleep(std::time::Duration::from_millis(700)).await;
                drop(delay.take());
            } else {
                delay = take().await;
            }
        }
        Ok(())
    }

    pub async fn run(app: tauri::AppHandle) -> zbus::Result<()> {
        let _conn = zbus::connection::Builder::session()?
            .name("org.freedesktop.Notifications")?
            .serve_at("/org/freedesktop/Notifications", Server { app, next: AtomicU32::new(1) })?
            .build().await?;
        // La connexion vit aussi longtemps que Lumen OS.
        std::future::pending::<()>().await;
        Ok(())
    }
}

/// Démarre le serveur dans la session Lumen OS (variable LUMEN_SESSION posée par lumen-os-session).
pub fn start(app: &tauri::AppHandle) {
    #[cfg(target_os = "linux")]
    if std::env::var_os("LUMEN_SESSION").is_some() {
        let a = app.clone();
        tauri::async_runtime::spawn(async move {
            // Un autre serveur de notifications tourne déjà : on le laisse faire.
            let _ = srv::run(a).await;
        });
        let a = app.clone();
        tauri::async_runtime::spawn(async move { let _ = srv::watch_sleep(a).await; });
        tauri::async_runtime::spawn(async move { let _ = srv::run_saver().await; });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texte_simple() {
        assert_eq!(plain("<b>Nouveau</b> message de <a href=\"x\">Léa</a>"), "Nouveau message de Léa");
        assert_eq!(plain("Tom &amp; Jerry &lt;3"), "Tom & Jerry <3");
        assert_eq!(plain("  a > b  "), "a > b");
    }

    #[test]
    fn empecher_le_verrouillage() {
        assert!(!inhibited());
        inhibit_add(1, ":1.5".into());
        inhibit_add(2, ":1.9".into());
        assert!(inhibited());
        inhibit_del(|c, _| c == 1);
        assert!(inhibited());
        inhibit_del(|_, o| o == ":1.9");
        assert!(!inhibited());
    }
}
