//! Touches de lecture du clavier (lecture, pause, suivant, précédent) : transmises au lecteur en cours, quelle que
//! soit l'appli (Firefox, VLC, Spotify…), par l'interface MPRIS du bus D-Bus de la session.

/// Lecteur visé : celui qui joue, sinon le dernier commandé s'il est toujours là, sinon le premier en pause.
/// `l` : nom et état (« Playing », « Paused », « Stopped »).
pub fn choisir<'a>(l: &'a [(String, String)], dernier: Option<&str>) -> Option<&'a str> {
    l.iter().find(|(_, e)| e == "Playing").or_else(|| l.iter().find(|(n, _)| Some(n.as_str()) == dernier)).or_else(|| l.iter().find(|(_, e)| e == "Paused")).map(|(n, _)| n.as_str())
}

/// Vrai si un lecteur a reçu la commande ; faux s'il n'y en a aucun (l'interface essaie alors le Lecteur de Lumen).
#[tauri::command]
pub async fn media_touche(touche: String) -> bool {
    #[cfg(target_os = "linux")]
    { commande(&touche).await.unwrap_or(false) }
    #[cfg(not(target_os = "linux"))]
    { let _ = touche; false }
}

#[cfg(target_os = "linux")]
async fn commande(t: &str) -> zbus::Result<bool> {
    use std::sync::Mutex;
    static DERNIER: Mutex<Option<String>> = Mutex::new(None);
    const CHEMIN: &str = "/org/mpris/MediaPlayer2";
    const JOUEUR: &str = "org.mpris.MediaPlayer2.Player";
    let methode = match t { "mediaplay" => "PlayPause", "mediapause" => "Pause", "mediastop" => "Stop", "medianext" => "Next", "mediaprev" => "Previous", _ => return Ok(false) };
    let c = zbus::Connection::session().await?;
    let mut l = Vec::new();
    for n in zbus::fdo::DBusProxy::new(&c).await?.list_names().await? {
        let n = n.to_string();
        if !n.starts_with("org.mpris.MediaPlayer2.") { continue; }
        let Ok(p) = zbus::Proxy::new(&c, n.clone(), CHEMIN, JOUEUR).await else { continue };
        if let Ok(e) = p.get_property::<String>("PlaybackStatus").await { l.push((n, e)); }
    }
    let d = DERNIER.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let Some(n) = choisir(&l, d.as_deref()).map(str::to_string) else { return Ok(false) };
    zbus::Proxy::new(&c, n.clone(), CHEMIN, JOUEUR).await?.call_method(methode, &()).await?;
    *DERNIER.lock().unwrap_or_else(|e| e.into_inner()) = Some(n);
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn choisit_le_lecteur_en_cours() {
        let l = |v: &[(&str, &str)]| v.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect::<Vec<_>>();
        assert_eq!(choisir(&l(&[("vlc", "Paused"), ("firefox", "Playing")]), Some("vlc")), Some("firefox"));
        assert_eq!(choisir(&l(&[("a", "Paused"), ("vlc", "Paused")]), Some("vlc")), Some("vlc"));
        assert_eq!(choisir(&l(&[("a", "Stopped"), ("b", "Paused")]), Some("parti")), Some("b"));
        assert_eq!(choisir(&[], None), None);
    }
}
