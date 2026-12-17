//! Notifications des autres applis (Firefox, Boutique, Discord…) : Lumen OS fait office de serveur
//! org.freedesktop.Notifications sur le bus D-Bus de la session et les affiche comme les siennes.
//! Seulement dans la session Lumen OS sur Linux ; ailleurs, le système garde son propre centre de notifications.

use serde::Serialize;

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
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            // Un autre serveur de notifications tourne déjà : on le laisse faire.
            let _ = srv::run(app).await;
        });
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
}
