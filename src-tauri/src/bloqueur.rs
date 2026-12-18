//! Bloqueur de publicités et de traqueurs du Navigateur.
//!
//! Les règles sont au format des « content blockers » de WebKit, compris tel quel par WebKit sur Mac
//! (WKContentRuleListStore) et par WebKitGTK sur Linux (WebKitUserContentFilterStore) : WebKit les
//! compile une fois, puis bloque les requêtes lui-même, sans ralentir les pages.

use std::sync::Arc;

/// Régies publicitaires et outils de suivi bloqués quand une page d'un autre site les charge.
const DOMAINES: &[&str] = &[
    // Publicité
    "doubleclick.net", "googlesyndication.com", "googleadservices.com", "googletagservices.com", "adservice.google.com",
    "adservice.google.fr", "amazon-adsystem.com", "adnxs.com", "adsrvr.org", "advertising.com", "criteo.com", "criteo.net",
    "taboola.com", "outbrain.com", "pubmatic.com", "rubiconproject.com", "openx.net", "casalemedia.com", "smartadserver.com",
    "adform.net", "yieldmo.com", "teads.tv", "sharethrough.com", "triplelift.com", "3lift.com", "33across.com", "indexww.com",
    "media.net", "moatads.com", "adsafeprotected.com", "doubleverify.com", "serving-sys.com", "revcontent.com", "mgid.com",
    "zemanta.com", "bidswitch.net", "contextweb.com", "spotxchange.com", "springserve.com", "lijit.com", "sovrn.com",
    "gumgum.com", "yieldlab.net", "adition.com", "ligatus.com", "smartclip.net", "adhese.com", "invibes.com", "seedtag.com",
    "onetag-sys.com", "sonobi.com", "popads.net", "popcash.net", "propellerads.com", "exoclick.com", "juicyads.com",
    "trafficjunky.net", "adcash.com", "admixer.net", "zedo.com", "an.yandex.ru", "adsco.re", "adskeeper.com", "weborama.fr",
    "weborama.com", "mediarithmics.com", "tradedoubler.com", "himediads.com", "ad.gt", "adlooxtracking.com",
    // Mesure d'audience et suivi
    "google-analytics.com", "googletagmanager.com", "hotjar.com", "hotjar.io", "mouseflow.com", "fullstory.com", "clarity.ms",
    "scorecardresearch.com", "quantserve.com", "quantcount.com", "chartbeat.com", "chartbeat.net", "nr-data.net", "segment.io",
    "segment.com", "mixpanel.com", "amplitude.com", "heapanalytics.com", "kissmetrics.com", "crazyegg.com", "appsflyer.com",
    "adjust.com", "kochava.com", "bluekai.com", "krxd.net", "exelator.com", "demdex.net", "omtrdc.net", "everesttech.net",
    "agkn.com", "rlcdn.com", "pippio.com", "tapad.com", "liadm.com", "addthis.com", "sharethis.com", "xiti.com", "ati-host.net",
    "eulerian.net", "mc.yandex.ru", "bat.bing.com", "analytics.tiktok.com", "px.ads.linkedin.com", "snap.licdn.com",
    "ads-twitter.com", "analytics.twitter.com", "ct.pinterest.com", "tr.snapchat.com", "branch.io", "statcounter.com",
    "matomo.cloud", "luckyorange.com", "inspectlet.com", "smartlook.com", "contentsquare.net", "quantummetric.com",
];

/// Adresses précises de traqueurs hébergés sur des domaines utiles (connexion Facebook, etc.).
const ADRESSES: &[&str] = &[
    r"^https?://connect\.facebook\.net/.*/fbevents\.js",
    r"^https?://(www\.)?facebook\.com/tr",
    r"^https?://t\.co/i/adsct",
    r"^https?://s\.pinimg\.com/ct/",
    r"^https?://sc-static\.net/scevent",
];

/// Emplacements de publicités masqués dans les pages.
const MASQUER: &str = ".adsbygoogle, ins.adsbygoogle, [id^=\"google_ads_iframe\"], [id^=\"div-gpt-ad\"], [data-google-query-id], \
iframe[src*=\"doubleclick.net\"], iframe[src*=\"googlesyndication.com\"], iframe[src*=\"amazon-adsystem.com\"], \
.trc_related_container, .OUTBRAIN, [id^=\"taboola-\"], amp-ad, amp-embed[type=\"taboola\"], amp-embed[type=\"outbrain\"]";

fn echapper(d: &str) -> String { d.replace('.', r"\.") }

/// Règles WebKit : blocage des domaines (requêtes venant d'un autre site), masquage des emplacements,
/// puis les sites où le bloqueur est désactivé (« ignore-previous-rules »).
pub fn regles(exceptions: &[String]) -> String {
    let mut r: Vec<serde_json::Value> = DOMAINES.iter().map(|d| serde_json::json!({
        "trigger": { "url-filter": format!(r"^[a-z]+://([^/:]+\.)?{}[/:]", echapper(d)), "load-type": ["third-party"] },
        "action": { "type": "block" }
    })).collect();
    r.extend(ADRESSES.iter().map(|a| serde_json::json!({
        "trigger": { "url-filter": a, "load-type": ["third-party"] }, "action": { "type": "block" }
    })));
    r.push(serde_json::json!({ "trigger": { "url-filter": ".*" }, "action": { "type": "css-display-none", "selector": MASQUER } }));
    let sites: Vec<String> = exceptions.iter().map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty() && s.is_ascii()).map(|s| format!("*{s}")).collect();
    if !sites.is_empty() {
        r.push(serde_json::json!({ "trigger": { "url-filter": ".*", "if-domain": sites }, "action": { "type": "ignore-previous-rules" } }));
    }
    serde_json::Value::Array(r).to_string()
}

/// Règles à appliquer : None quand le bloqueur est désactivé. La clé change avec les règles.
#[derive(Clone)]
pub struct Regles { pub cle: u64, pub json: Option<Arc<String>> }

impl Regles {
    pub fn nouvelles(actif: bool, exceptions: &[String]) -> Self {
        if !actif { return Regles { cle: 0, json: None }; }
        use std::hash::{Hash, Hasher};
        let json = regles(exceptions);
        let mut h = std::collections::hash_map::DefaultHasher::new();
        json.hash(&mut h);
        Regles { cle: h.finish() | 1, json: Some(Arc::new(json)) }
    }
}

/// Le bloqueur fonctionne sur Mac et Linux (WebKit) ; pas encore sur Windows (WebView2).
pub const DISPONIBLE: bool = cfg!(any(target_os = "macos", target_os = "linux"));

// ---------- Linux : WebKitGTK ----------

#[cfg(target_os = "linux")]
mod plateforme {
    use super::Regles;
    use std::cell::RefCell;
    use std::ffi::{c_void, CString};
    use std::path::Path;
    use webkit2gtk::glib::translate::ToGlibPtr;
    use webkit2gtk::{ffi, gio, glib, UserContentManagerExt, WebView, WebViewExt};

    struct Etat { cle: u64, filtre: *mut ffi::WebKitUserContentFilter, attente: Vec<WebView>, en_cours: Option<u64>, store: *mut ffi::WebKitUserContentFilterStore }
    thread_local!(static ETAT: RefCell<Etat> = const { RefCell::new(Etat { cle: 0, filtre: std::ptr::null_mut(), attente: Vec::new(), en_cours: None, store: std::ptr::null_mut() }) });

    unsafe fn ajouter(wv: &WebView, f: *mut ffi::WebKitUserContentFilter) {
        if let Some(m) = wv.user_content_manager() {
            m.remove_all_filters();
            ffi::webkit_user_content_manager_add_filter(m.to_glib_none().0, f);
        }
    }

    /// Applique les règles à une vue (sur le fil principal). Compile les règles au premier besoin.
    pub fn appliquer(wv: &WebView, r: &Regles, dossier: &Path) {
        let Some(json) = r.json.clone() else {
            if let Some(m) = wv.user_content_manager() { m.remove_all_filters(); }
            return;
        };
        ETAT.with(|e| {
            let mut e = e.borrow_mut();
            if e.cle == r.cle && !e.filtre.is_null() { unsafe { ajouter(wv, e.filtre) }; return; }
            e.attente.push(wv.clone());
            if e.en_cours == Some(r.cle) { return; }
            e.en_cours = Some(r.cle);
            if e.store.is_null() {
                let _ = std::fs::create_dir_all(dossier);
                let Ok(p) = CString::new(dossier.to_string_lossy().as_bytes()) else { return };
                e.store = unsafe { ffi::webkit_user_content_filter_store_new(p.as_ptr()) };
            }
            let id = CString::new(format!("lumen-{:x}", r.cle)).unwrap();
            let octets = glib::Bytes::from_owned(json.as_bytes().to_vec());
            unsafe {
                ffi::webkit_user_content_filter_store_save(e.store, id.as_ptr(), octets.to_glib_none().0, std::ptr::null_mut(), Some(compile), r.cle as usize as *mut c_void);
            }
        });
    }

    unsafe extern "C" fn compile(src: *mut glib::gobject_ffi::GObject, res: *mut gio::ffi::GAsyncResult, data: *mut c_void) {
        let cle = data as usize as u64;
        let mut err: *mut glib::ffi::GError = std::ptr::null_mut();
        let f = ffi::webkit_user_content_filter_store_save_finish(src as *mut ffi::WebKitUserContentFilterStore, res, &mut err);
        if !err.is_null() {
            let m = std::ffi::CStr::from_ptr((*err).message).to_string_lossy().into_owned();
            eprintln!("Bloqueur : règles refusées par WebKit : {m}");
            glib::ffi::g_error_free(err);
        }
        ETAT.with(|e| {
            let mut e = e.borrow_mut();
            if e.en_cours != Some(cle) { if !f.is_null() { ffi::webkit_user_content_filter_unref(f); } return; }
            e.en_cours = None;
            let attente = std::mem::take(&mut e.attente);
            if f.is_null() { return; }
            if !e.filtre.is_null() { ffi::webkit_user_content_filter_unref(e.filtre); }
            e.filtre = f;
            e.cle = cle;
            for wv in attente { ajouter(&wv, f); }
        });
    }
}

// ---------- Mac : WKContentRuleListStore ----------

#[cfg(target_os = "macos")]
mod plateforme {
    use super::Regles;
    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::MainThreadMarker;
    use objc2_foundation::{NSError, NSString};
    use objc2_web_kit::{WKContentRuleList, WKContentRuleListStore, WKWebView};
    use std::cell::RefCell;
    use std::ffi::c_void;

    struct Etat { cle: u64, liste: Option<Retained<WKContentRuleList>>, attente: Vec<Retained<WKWebView>>, en_cours: Option<u64> }
    thread_local!(static ETAT: RefCell<Etat> = const { RefCell::new(Etat { cle: 0, liste: None, attente: Vec::new(), en_cours: None }) });

    unsafe fn ajouter(wv: &WKWebView, l: &WKContentRuleList) {
        let ucc = wv.configuration().userContentController();
        ucc.removeAllContentRuleLists();
        ucc.addContentRuleList(l);
    }

    /// Applique les règles à une vue (sur le fil principal ; `vue` est le WKWebView de la page).
    pub fn appliquer(vue: *mut c_void, r: &Regles) {
        let Some(wv) = (unsafe { Retained::retain(vue as *mut WKWebView) }) else { return };
        let Some(json) = r.json.clone() else {
            unsafe { wv.configuration().userContentController().removeAllContentRuleLists() };
            return;
        };
        ETAT.with(|e| {
            let mut e = e.borrow_mut();
            if e.cle == r.cle {
                if let Some(l) = &e.liste { unsafe { ajouter(&wv, l) }; return; }
            }
            e.attente.push(wv);
            if e.en_cours == Some(r.cle) { return; }
            e.en_cours = Some(r.cle);
            let Some(mtm) = MainThreadMarker::new() else { return };
            let Some(store) = (unsafe { WKContentRuleListStore::defaultStore(mtm) }) else { return };
            let cle = r.cle;
            let id = NSString::from_str(&format!("lumen-{cle:x}"));
            let src = NSString::from_str(&json);
            let fin = RcBlock::new(move |l: *mut WKContentRuleList, err: *mut NSError| compile(cle, l, err));
            unsafe { store.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler(Some(&id), Some(&src), Some(&fin)) };
        });
    }

    fn compile(cle: u64, l: *mut WKContentRuleList, err: *mut NSError) {
        if let Some(e) = unsafe { err.as_ref() } { eprintln!("Bloqueur : règles refusées par WebKit : {}", e.localizedDescription()); }
        let liste = unsafe { Retained::retain(l) };
        ETAT.with(|e| {
            let mut e = e.borrow_mut();
            if e.en_cours != Some(cle) { return; }
            e.en_cours = None;
            let attente = std::mem::take(&mut e.attente);
            let Some(liste) = liste else { return };
            for wv in &attente { unsafe { ajouter(wv, &liste) }; }
            e.cle = cle;
            e.liste = Some(liste);
        });
    }
}

/// Applique les règles à la vue web d'une page (sans effet sur Windows).
pub fn appliquer(v: &tauri::Webview, r: Regles, _dossier: std::path::PathBuf) {
    #[cfg(target_os = "linux")]
    let _ = v.with_webview(move |pw| plateforme::appliquer(&pw.inner(), &r, &_dossier));
    #[cfg(target_os = "macos")]
    let _ = v.with_webview(move |pw| plateforme::appliquer(pw.inner(), &r));
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    let _ = (v, r);
}

/// Pages qui ne déclarent pas leur encodage : lues en UTF-8 (« é ») et non en Latin-1 (« Ã© »),
/// le réglage par défaut de WebKit. Les pages qui déclarent un encodage le gardent. Windows (WebView2) devine déjà.
pub fn utf8_par_defaut(v: &tauri::Webview) {
    #[cfg(target_os = "linux")]
    let _ = v.with_webview(|pw| {
        use webkit2gtk::{SettingsExt, WebViewExt};
        if let Some(r) = pw.inner().settings() { r.set_default_charset("utf-8"); }
    });
    #[cfg(target_os = "macos")]
    let _ = v.with_webview(|pw| unsafe {
        use objc2::runtime::NSObjectProtocol;
        let Some(wv) = objc2::rc::Retained::retain(pw.inner() as *mut objc2_web_kit::WKWebView) else { return };
        let prefs = wv.configuration().preferences();
        // Réglage interne de WebKit (celui de Safari) : utilisé seulement s'il existe.
        let sel = objc2::sel!(_setDefaultTextEncodingName:);
        if prefs.respondsToSelector(sel) {
            let nom = objc2_foundation::NSString::from_str("utf-8");
            let _: () = objc2::msg_send![&*prefs, _setDefaultTextEncodingName: &*nom];
        }
    });
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    let _ = v;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn regles_valides() {
        let j: serde_json::Value = serde_json::from_str(&regles(&[])).unwrap();
        let a = j.as_array().unwrap();
        assert!(a.len() > 100);
        assert!(a.iter().all(|r| r["trigger"]["url-filter"].is_string() && r["action"]["type"].is_string()));
        // WebKit n'accepte que de l'ASCII et pas d'alternative « | » dans les adresses.
        assert!(a.iter().all(|r| { let f = r["trigger"]["url-filter"].as_str().unwrap(); f.is_ascii() && !f.contains('|') }));
        assert!(!a.iter().any(|r| r["action"]["type"] == "ignore-previous-rules"));
        let e: serde_json::Value = serde_json::from_str(&regles(&["lemonde.fr".into(), " ".into()])).unwrap();
        let der = e.as_array().unwrap().last().unwrap().clone();
        assert_eq!(der["action"]["type"], "ignore-previous-rules");
        assert_eq!(der["trigger"]["if-domain"], serde_json::json!(["*lemonde.fr"]));
    }

    #[test]
    fn cle_selon_regles() {
        assert!(Regles::nouvelles(false, &[]).json.is_none());
        let (a, b) = (Regles::nouvelles(true, &[]), Regles::nouvelles(true, &["x.fr".into()]));
        assert_ne!(a.cle, b.cle);
        assert_eq!(a.cle, Regles::nouvelles(true, &[]).cle);
        assert_ne!(a.cle, 0);
    }
}
