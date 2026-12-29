//! Association Bluetooth (session Linux) : BlueZ demande les codes à un « agent », que Lumen lui fournit le temps de
//! l'association. Clavier : code à taper dessus ; téléphone : code à comparer ; vieil appareil : code à saisir ici.

use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;
use tauri::async_runtime::{channel, Sender};
use zbus::zvariant::{ObjectPath, OwnedObjectPath};
use zbus::{fdo::ObjectManagerProxy, Connection, Proxy};

const BLUEZ: &str = "org.bluez";
const CHEMIN: &str = "/fr/lumenos/agent";

/// Ce que l'interface doit montrer. `genre` : « montrer » (à taper sur l'appareil), « comparer » (oui ou non),
/// « chiffres » ou « texte » (à saisir ici), « fin » (la question n'a plus lieu d'être).
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Demande { pub genre: &'static str, pub code: String }
type Dire = Box<dyn Fn(Demande) + Send + Sync>;

/// Réponse attendue de la personne : None pour un refus.
static REPONSE: Mutex<Option<Sender<Option<String>>>> = Mutex::new(None);
fn place() -> std::sync::MutexGuard<'static, Option<Sender<Option<String>>>> { REPONSE.lock().unwrap_or_else(|e| e.into_inner()) }
pub fn repondre(r: Option<String>) { if let Some(s) = place().take() { let _ = s.try_send(r); } }

#[derive(zbus::DBusError, Debug)]
#[zbus(prefix = "org.bluez.Error")]
enum Refus { Rejected(String), Canceled(String) }

struct Agent { appareil: OwnedObjectPath, dire: Dire }
impl Agent {
    /// Seul l'appareil choisi par la personne peut s'associer pendant ce temps.
    fn verifier(&self, p: &ObjectPath<'_>) -> Result<(), Refus> { if p.as_str() == self.appareil.as_str() { Ok(()) } else { Err(Refus::Rejected("autre appareil".into())) } }
    async fn demander(&self, genre: &'static str, code: String) -> Result<String, Refus> {
        let (envoi, mut recu) = channel(1);
        *place() = Some(envoi);
        (self.dire)(Demande { genre, code });
        match recu.recv().await { Some(Some(r)) => Ok(r), Some(None) => Err(Refus::Rejected("refusé".into())), None => Err(Refus::Canceled("annulé".into())) }
    }
}

#[zbus::interface(name = "org.bluez.Agent1")]
impl Agent {
    async fn release(&self) {}
    async fn request_pin_code(&self, device: ObjectPath<'_>) -> Result<String, Refus> { self.verifier(&device)?; self.demander("texte", String::new()).await }
    async fn display_pin_code(&self, device: ObjectPath<'_>, pincode: String) -> Result<(), Refus> { self.verifier(&device)?; (self.dire)(Demande { genre: "montrer", code: pincode }); Ok(()) }
    async fn request_passkey(&self, device: ObjectPath<'_>) -> Result<u32, Refus> {
        self.verifier(&device)?;
        self.demander("chiffres", String::new()).await?.trim().parse::<u32>().ok().filter(|n| *n < 1_000_000).ok_or_else(|| Refus::Rejected("code refusé".into()))
    }
    /// Rappelé à chaque touche tapée sur l'appareil : le même code n'est montré qu'une fois (`entered` : touches déjà tapées).
    async fn display_passkey(&self, device: ObjectPath<'_>, passkey: u32, entered: u16) -> Result<(), Refus> {
        self.verifier(&device)?;
        if entered == 0 { (self.dire)(Demande { genre: "montrer", code: format!("{passkey:06}") }); }
        Ok(())
    }
    async fn request_confirmation(&self, device: ObjectPath<'_>, passkey: u32) -> Result<(), Refus> { self.verifier(&device)?; self.demander("comparer", format!("{passkey:06}")).await.map(|_| ()) }
    async fn request_authorization(&self, device: ObjectPath<'_>) -> Result<(), Refus> { self.verifier(&device) }
    async fn authorize_service(&self, device: ObjectPath<'_>, uuid: String) -> Result<(), Refus> { let _ = uuid; self.verifier(&device) }
    async fn cancel(&self) { place().take(); (self.dire)(Demande { genre: "fin", code: String::new() }); }
}

/// Appareil et carte Bluetooth qui le voit, d'après son adresse ; à défaut, la première carte.
async fn trouver(c: &Connection, mac: &str) -> zbus::Result<(Option<OwnedObjectPath>, Option<OwnedObjectPath>)> {
    let l = ObjectManagerProxy::builder(c).destination(BLUEZ)?.path("/")?.build().await?.get_managed_objects().await?;
    let mut carte = None;
    for (p, i) in l {
        if i.contains_key("org.bluez.Adapter1") { carte.get_or_insert(p.clone()); }
        if let Some(d) = i.get("org.bluez.Device1") {
            if d.iter().any(|(k, v)| k.to_string() == "Address" && v.downcast_ref::<&str>().is_ok_and(|a| a.eq_ignore_ascii_case(mac))) { return Ok((Some(p), carte)); }
        }
    }
    Ok((None, carte))
}

fn texte(e: &zbus::Error) -> String {
    let n = match e { zbus::Error::MethodError(n, _, _) => n.as_str(), _ => "" };
    match n.rsplit('.').next().unwrap_or("") {
        "AuthenticationRejected" | "AuthenticationCanceled" => "association refusée",
        "AuthenticationFailed" => "code incorrect, ou association refusée par l’appareil",
        "AuthenticationTimeout" | "ConnectionAttemptFailed" | "NoReply" => "l’appareil ne répond pas : mettez-le en mode association, tout près, et réessayez",
        "InProgress" => "une association est déjà en cours",
        _ => "association refusée : mettez l’appareil en mode association et réessayez",
    }.into()
}

/// Associe l'appareil et lui fait confiance (il se reconnectera seul). `attente` : recherche s'il n'est plus en vue.
pub async fn associer(c: &Connection, mac: &str, attente: Duration, dire: Dire) -> Result<(), String> {
    let loin = || "appareil introuvable : mettez-le en mode association, tout près, et relancez la recherche".to_string();
    let ko = |_: zbus::Error| "Bluetooth indisponible".to_string();
    let (mut appareil, carte) = trouver(c, mac).await.map_err(ko)?;
    // Un appareil trouvé il y a un moment est oublié par le système : on le cherche de nouveau.
    if appareil.is_none() {
        let carte = Proxy::new(c, BLUEZ, carte.ok_or("aucune carte Bluetooth")?, "org.bluez.Adapter1").await.map_err(ko)?;
        carte.call_method("StartDiscovery", &()).await.map_err(ko)?;
        let fin = std::time::Instant::now() + attente;
        while appareil.is_none() && std::time::Instant::now() < fin { tokio::time::sleep(Duration::from_millis(500)).await; appareil = trouver(c, mac).await.map_err(ko)?.0; }
        let _ = carte.call_method("StopDiscovery", &()).await;
    }
    let appareil = appareil.ok_or_else(loin)?;
    c.object_server().at(CHEMIN, Agent { appareil: appareil.clone(), dire }).await.map_err(ko)?;
    let r = avec_agent(c, &appareil).await;
    place().take();
    let _ = c.object_server().remove::<Agent, _>(CHEMIN).await;
    r
}
async fn avec_agent(c: &Connection, appareil: &OwnedObjectPath) -> Result<(), String> {
    let ko = |_: zbus::Error| "Bluetooth indisponible".to_string();
    let chef = Proxy::new(c, BLUEZ, "/org/bluez", "org.bluez.AgentManager1").await.map_err(ko)?;
    let agent = ObjectPath::try_from(CHEMIN).expect("chemin fixe");
    chef.call_method("RegisterAgent", &(&agent, "KeyboardDisplay")).await.map_err(ko)?;
    let d = Proxy::new(c, BLUEZ, appareil.clone(), "org.bluez.Device1").await.map_err(ko)?;
    let r = match tokio::time::timeout(Duration::from_secs(90), d.call_method("Pair", &())).await {
        Ok(Ok(_)) => Ok(()),
        Ok(Err(zbus::Error::MethodError(n, _, _))) if n.as_str().ends_with(".AlreadyExists") => Ok(()),
        Ok(Err(e)) => Err(texte(&e)),
        Err(_) => { let _ = d.call_method("CancelPairing", &()).await; Err("l’appareil ne répond pas".into()) }
    };
    if r.is_ok() { let _ = d.set_property("Trusted", true).await; }
    let _ = chef.call_method("UnregisterAgent", &(&agent,)).await;
    r
}
/// La personne renonce pendant que le code est affiché.
pub async fn annuler(mac: &str) {
    repondre(None);
    let Ok(c) = Connection::system().await else { return };
    if let Ok((Some(p), _)) = trouver(&c, mac).await {
        if let Ok(d) = Proxy::new(&c, BLUEZ, p, "org.bluez.Device1").await { let _ = d.call_method("CancelPairing", &()).await; }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    /// Faux BlueZ : pose à l'agent les questions du vrai, dans l'ordre, et note ses réponses.
    struct Carte;
    #[zbus::interface(name = "org.bluez.Adapter1")]
    impl Carte { async fn start_discovery(&self, #[zbus(object_server)] s: &zbus::ObjectServer) { let _ = s.at(APPAREIL, Faux { fiable: false }).await; } async fn stop_discovery(&self) {} }
    struct Chef;
    #[zbus::interface(name = "org.bluez.AgentManager1")]
    impl Chef { async fn register_agent(&self, _a: ObjectPath<'_>, _c: String) {} async fn unregister_agent(&self, _a: ObjectPath<'_>) {} }
    struct Faux { fiable: bool }
    static VU: Mutex<Vec<String>> = Mutex::new(Vec::new());
    #[zbus::interface(name = "org.bluez.Device1")]
    impl Faux {
        async fn pair(&self, #[zbus(header)] h: zbus::message::Header<'_>, #[zbus(connection)] c: &Connection) -> zbus::fdo::Result<()> {
            let a = Proxy::new(c, h.sender().unwrap().to_owned(), CHEMIN, "org.bluez.Agent1").await?;
            let d = ObjectPath::try_from(APPAREIL).unwrap();
            let note = |s: String| VU.lock().unwrap().push(s);
            note(a.call::<_, _, u32>("RequestPasskey", &(&d,)).await?.to_string());
            note(a.call::<_, _, String>("RequestPinCode", &(&d,)).await?);
            a.call::<_, _, ()>("DisplayPasskey", &(&d, 1234u32, 0u16)).await?;
            a.call::<_, _, ()>("RequestConfirmation", &(&d, 42u32)).await?;
            note(a.call::<_, _, ()>("RequestAuthorization", &(ObjectPath::try_from("/org/bluez/hci0/dev_autre").unwrap(),)).await.is_err().to_string());
            Ok(())
        }
        async fn cancel_pairing(&self) {}
        #[zbus(property)] async fn address(&self) -> String { "AA:BB:CC:DD:EE:FF".into() }
        #[zbus(property)] async fn trusted(&self) -> bool { self.fiable }
        #[zbus(property)] async fn set_trusted(&mut self, v: bool) { self.fiable = v; }
    }
    const APPAREIL: &str = "/org/bluez/hci0/dev_AA";

    /// `dbus-run-session -- cargo test --lib -- --ignored association_avec_codes`
    #[test]
    #[ignore]
    fn association_avec_codes() {
        tauri::async_runtime::block_on(async {
            let bluez = zbus::connection::Builder::session().unwrap().name(BLUEZ).unwrap()
                .serve_at("/", zbus::fdo::ObjectManager).unwrap().serve_at("/org/bluez", Chef).unwrap().serve_at("/org/bluez/hci0", Carte).unwrap().build().await.unwrap();
            let c = Connection::session().await.unwrap();
            let vus = Arc::new(Mutex::new(Vec::new()));
            let v = vus.clone();
            // L'appareil n'est plus en vue : la recherche le retrouve.
            associer(&c, "aa:bb:cc:dd:ee:ff", Duration::from_secs(5), Box::new(move |d| {
                v.lock().unwrap().push((d.genre, d.code.clone()));
                match d.genre { "chiffres" => repondre(Some("123456".into())), "texte" => repondre(Some("0000".into())), "comparer" => repondre(Some(String::new())), _ => {} }
            })).await.unwrap();
            assert_eq!(*vus.lock().unwrap(), [("chiffres", String::new()), ("texte", String::new()), ("montrer", "001234".into()), ("comparer", "000042".into())]);
            assert_eq!(*VU.lock().unwrap(), ["123456", "0000", "true"]);
            let d = Proxy::new(&c, BLUEZ, APPAREIL, "org.bluez.Device1").await.unwrap();
            assert!(d.get_property::<bool>("Trusted").await.unwrap());
            // Un refus arrête l'association, avec une phrase claire.
            assert!(associer(&c, "AA:BB:CC:DD:EE:FF", Duration::ZERO, Box::new(|_| repondre(None))).await.is_err());
            drop(bluez);
        });
    }
}
