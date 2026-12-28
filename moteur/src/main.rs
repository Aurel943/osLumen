//! Moteur de l'assistant de Lumen OS : lit une demande par ligne (JSON) sur son entrée, écrit la réponse au fil de
//! l'eau sur sa sortie. Lumen le lance dans un bac à sable sans réseau, où seul le modèle est lisible : il n'a donc
//! ni port ouvert, ni accès aux documents, ni moyen d'envoyer quoi que ce soit.
//!
//! `lumen-moteur MODELE.gguf [fils] [carte] [mesure]` ; « carte » : calcule sur la carte graphique (Vulkan) s'il y en a une ;
//! « mesure » : dit la vitesse sur cet ordinateur, puis s'arrête. `--essai` : le moteur marche-t-il ici ? `--cartes` : cartes
//! graphiques utilisables. Le pilote Vulkan n'est chargé que si la carte est demandée : un pilote en panne ne gêne pas le reste.
//! Demande : `{"messages":[{"role":"user","content":"…"}],"grammaire":"root ::= …","max":300}` ou `{"arret":true}`.
//! `"fixe":true` sur un message : tout ce qui précède, lui compris, reviendra tel quel (consignes et exemples).
//! Réponses : `{"pret":true}` au démarrage, puis `{"texte":"…"}` et `{"fin":true}`, ou `{"erreur":"…"}`.
use llama_cpp_2::{context::params::LlamaContextParams, context::session::{LlamaStateSeqFlags, SeqState}, context::LlamaContext, llama_backend::LlamaBackend, llama_batch::LlamaBatch, model::params::LlamaModelParams, model::LlamaModel, sampling::LlamaSampler, token::LlamaToken, LlamaBackendDevice, LlamaBackendDeviceType};
use serde::Deserialize;
use std::io::{BufRead, Write};
use std::num::NonZeroU32;
use std::sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc};
use std::time::Instant;

/// Mémoire de la conversation, en jetons (un jeton : trois à quatre lettres).
const MEMOIRE: u32 = 4096;
const PAQUET: usize = 512;

#[derive(Deserialize)]
struct Message { role: String, content: String, #[serde(default)] fixe: bool }
#[derive(Deserialize, Default)]
#[serde(default)]
struct Demande { messages: Vec<Message>, grammaire: Option<String>, max: Option<usize>, arret: bool }

fn dire(v: serde_json::Value) { let mut o = std::io::stdout().lock(); let _ = writeln!(o, "{v}"); let _ = o.flush(); }

/// Conversation au format ChatML, celui de Qwen : (texte, balise du modèle ?). Ce qui vient des personnes ou des documents
/// n'est jamais lu comme une balise. La réflexion préalable du modèle, longue sur un processeur, est sautée.
fn invite(m: &[Message]) -> Vec<(String, bool)> {
    let mut v = vec![];
    for x in m {
        let role = match x.role.as_str() { "system" => "system", "assistant" => "assistant", _ => "user" };
        v.extend([(format!("<|im_start|>{role}\n"), true), (x.content.clone(), false), ("<|im_end|>\n".into(), true)]);
    }
    v.push(("<|im_start|>assistant\n<think>\n\n</think>\n\n".into(), true));
    v
}

/// Fin du dernier caractère complet : un jeton peut couper une lettre accentuée en deux.
fn entier(b: &[u8]) -> usize { match std::str::from_utf8(b) { Ok(_) => b.len(), Err(e) if e.error_len().is_none() => e.valid_up_to(), Err(_) => b.len() } }

/// Souvenir : ce que le modèle avait en tête après avoir lu ces jetons. Les modèles récents (Qwen3.5, Qwen4) ne savent pas
/// oublier la fin d'un texte ; sans souvenir, chaque question leur ferait relire toutes les consignes.
struct Souvenir { jetons: Vec<LlamaToken>, etat: SeqState }

struct Moteur<'a> { modele: &'a LlamaModel, ctx: LlamaContext<'a>, lus: Vec<LlamaToken>, /** Après les consignes. */ base: Option<Souvenir>, /** Après la dernière question. */ suite: Option<Souvenir> }
impl Moteur<'_> {
    /// Remet la mémoire au plus près de ce qui est demandé, sans jamais garder un jeton de trop.
    fn reprendre(&mut self, jetons: &[LlamaToken]) {
        let commun = self.lus.iter().zip(jetons).take_while(|(a, b)| a == b).count().min(jetons.len() - 1);
        let s = [&self.base, &self.suite].into_iter().flatten().filter(|s| s.jetons.len() < jetons.len() && jetons.starts_with(&s.jetons)).max_by_key(|s| s.jetons.len());
        // La mémoire elle-même, quand le modèle sait en oublier la fin (ou qu'il n'y a rien à oublier).
        if commun >= s.map_or(1, |s| s.jetons.len()) && (commun == self.lus.len() || self.ctx.clear_kv_cache_seq(Some(0), Some(commun as u32), None).unwrap_or(false)) { self.lus.truncate(commun); return; }
        self.ctx.clear_kv_cache(); self.lus.clear();
        if let Some(s) = s {
            if self.ctx.state_seq_set(&s.etat, 0).is_ok() { self.lus = s.jetons.clone(); } else { self.ctx.clear_kv_cache(); }
        }
    }
    fn repondre(&mut self, d: &Demande, stop: &AtomicBool, dit: &mut dyn FnMut(&str)) -> Result<(), String> {
        let err = |e: &dyn std::fmt::Display| e.to_string();
        let voc = self.modele.vocab();
        let morceaux: Vec<Vec<LlamaToken>> = invite(&d.messages).iter().map(|(t, balise)| voc.tokenize(t.as_bytes(), false, *balise)).collect();
        // Trois morceaux par message, puis le début de la réponse.
        let apres = |n: usize| morceaux[..n * 3].iter().map(Vec::len).sum::<usize>();
        let (fixe, fin) = (d.messages.iter().rposition(|m| m.fixe).map_or(0, |i| apres(i + 1)), apres(d.messages.len()));
        let jetons: Vec<LlamaToken> = morceaux.into_iter().flatten().collect();
        let max = d.max.unwrap_or(600).min(1200);
        if jetons.len() + max > MEMOIRE as usize { return Err("texte trop long".into()); }
        self.reprendre(&jetons);
        let mut lot = LlamaBatch::new(PAQUET, 1);
        while self.lus.len() < jetons.len() {
            if stop.load(Ordering::Relaxed) { return Ok(()); }
            let debut = self.lus.len();
            // Un paquet s'arrête là où un souvenir est à prendre.
            let but = [fixe, fin].into_iter().filter(|b| *b > debut).fold(jetons.len(), usize::min).min(debut + PAQUET);
            lot.clear();
            for (i, t) in jetons[debut..but].iter().enumerate() { lot.add(*t, (debut + i) as i32, &[0], debut + i + 1 == jetons.len()).map_err(|e| err(&e))?; }
            self.ctx.decode(&mut lot).map_err(|e| { self.lus.clear(); err(&e) })?;
            self.lus.extend_from_slice(&jetons[debut..but]);
            if but == fixe || but == fin {
                let s = self.ctx.state_seq_get(0, LlamaStateSeqFlags::empty()).ok().map(|etat| Souvenir { jetons: self.lus.clone(), etat });
                if but == fixe { self.base = s; } else { self.suite = s; }
            }
        }
        let mut choix = match &d.grammaire {
            Some(g) => LlamaSampler::chain_simple([LlamaSampler::grammar(self.modele, g, "root").map_err(|e| err(&e))?, LlamaSampler::penalties(voc.n_tokens(), 64, 1.03, 0.0, 0.0), LlamaSampler::greedy()]),
            None => LlamaSampler::chain_simple([LlamaSampler::penalties(voc.n_tokens(), 128, 1.05, 0.0, 0.0), LlamaSampler::top_k(40), LlamaSampler::top_p(0.9, 1), LlamaSampler::temp(0.4), LlamaSampler::dist(1234)]),
        };
        let mut reste: Vec<u8> = vec![];
        let mut debut_dit = d.grammaire.is_none();
        for _ in 0..max {
            if stop.load(Ordering::Relaxed) { break; }
            let t = choix.sample(&self.ctx, lot.n_tokens() - 1);
            if voc.is_eog(t) { break; }
            reste.extend(voc.detokenize(&[t], false, false));
            let n = entier(&reste);
            // Les formes imposées ne concernent que les actions (« > … ») : une réponse libre continue sans, bien plus vite.
            if n > 0 && !debut_dit { debut_dit = true; if !reste.starts_with(b">") { choix = LlamaSampler::chain_simple([LlamaSampler::penalties(voc.n_tokens(), 128, 1.05, 0.0, 0.0), LlamaSampler::greedy()]); } }
            if n > 0 { dit(&String::from_utf8_lossy(&reste[..n])); reste.drain(..n); }
            lot.clear();
            lot.add(t, self.lus.len() as i32, &[0], true).map_err(|e| err(&e))?;
            self.ctx.decode(&mut lot).map_err(|e| { self.lus.clear(); err(&e) })?;
            self.lus.push(t);
        }
        Ok(())
    }
    /// Vitesse de lecture et d'écriture, en jetons par seconde, et si des réponses simples sont justes : un pilote peut
    /// calculer vite et faux, en restant bien écrit.
    fn mesurer(&mut self) -> Result<serde_json::Value, String> {
        let non = AtomicBool::new(false);
        let q = |t: &str, max| Demande { messages: vec![Message { role: "user".into(), content: t.into(), fixe: false }], max: Some(max), ..Default::default() };
        // Au premier calcul, la carte prépare ses programmes : il ne compte pas. Une grammaire qui laisse tout écrire donne
        // toujours la réponse la plus probable, sans tirage au sort.
        let mut juste = true;
        for (question, attendu) in [("Quelle est la capitale de l’Italie ? Réponds en une phrase.", "Rome"), ("Combien font 7 fois 8 ? Réponds seulement par le nombre.", "56")] {
            let mut t = String::new();
            self.repondre(&Demande { grammaire: Some("root ::= [^>]+".into()), ..q(question, 16) }, &non, &mut |x| t.push_str(x))?;
            juste &= t.contains(attendu);
        }
        let long = "Le matin, le marché s’installe sur la place et les gens viennent acheter du pain, des fruits et du fromage. ".repeat(16);
        let debut = Instant::now();
        self.repondre(&q(&long, 0), &non, &mut |_| {})?;
        let lecture = self.lus.len() as f64 / debut.elapsed().as_secs_f64();
        self.repondre(&q("Écris les nombres de un à trente en toutes lettres.", 1), &non, &mut |_| {})?;
        let (avant, debut) = (self.lus.len(), Instant::now());
        self.repondre(&q("Écris les nombres de un à trente en toutes lettres.", 40), &non, &mut |_| {})?;
        // La question, déjà lue, n'est relue qu'en partie : seule l'écriture compte ici, à un ou deux jetons près.
        let ecriture = (self.lus.len() - avant.min(self.lus.len())).max(1) as f64 / debut.elapsed().as_secs_f64();
        Ok(serde_json::json!({ "lecture": lecture, "ecriture": ecriture, "juste": juste }))
    }
}

/// Cartes graphiques, la meilleure d'abord : une vraie carte avant une puce intégrée, puis la plus grande mémoire.
fn cartes() -> Vec<LlamaBackendDevice> {
    let mut v: Vec<_> = llama_cpp_2::list_llama_ggml_backend_devices().into_iter().filter(|d| matches!(d.device_type, LlamaBackendDeviceType::Gpu | LlamaBackendDeviceType::IntegratedGpu)).collect();
    v.sort_by_key(|d| (d.device_type != LlamaBackendDeviceType::Gpu, std::cmp::Reverse(d.memory_total)));
    v
}

fn tourner() -> Result<(), String> {
    let mut a = std::env::args().skip(1);
    let chemin = a.next().ok_or("modèle manquant")?;
    let reste: Vec<String> = a.collect();
    let fils = reste.first().and_then(|n| n.parse::<i32>().ok()).unwrap_or(4).clamp(1, 32);
    let veut = |m: &str| reste.iter().any(|x| x == m);
    let ici = std::env::current_exe().map_err(|e| e.to_string())?.parent().ok_or("dossier inconnu")?.to_path_buf();
    llama_cpp_2::llama_backend::load_backends_from_path(&ici);
    if chemin == "--cartes" || veut("carte") { llama_cpp_2::llama_backend::load_backends_from_path(&ici.join("carte")); }
    let mut base = LlamaBackend::init().map_err(|e| e.to_string())?;
    if std::env::var_os("LUMEN_MOTEUR_JOURNAL").is_none() { base.void_logs(); }
    // « --essai » : les bibliothèques se chargent-elles ici, avec un calcul pour ce processeur ?
    if chemin == "--essai" { return if llama_cpp_2::list_llama_ggml_backend_devices().iter().any(|d| d.device_type == LlamaBackendDeviceType::Cpu) { Ok(()) } else { Err("aucun calcul pour ce processeur".into()) }; }
    if chemin == "--cartes" {
        let l: Vec<_> = cartes().iter().map(|d| serde_json::json!({ "nom": d.description, "memoire": d.memory_total, "integree": d.device_type == LlamaBackendDeviceType::IntegratedGpu })).collect();
        dire(serde_json::json!({ "cartes": l }));
        return Ok(());
    }
    let mut pm = LlamaModelParams::default();
    if veut("carte") {
        // Une seule carte, toutes les couches : à moitié sur la carte, le modèle passerait son temps en allers-retours.
        let c = cartes().into_iter().next().ok_or("aucune carte graphique utilisable")?;
        pm = pm.with_devices(&[c.index]).map_err(|e| e.to_string())?.with_n_gpu_layers(999);
    }
    let modele = LlamaModel::load_from_file(&base, &chemin, &pm).map_err(|e| e.to_string())?;
    let p = LlamaContextParams::default().with_n_ctx(NonZeroU32::new(MEMOIRE)).with_n_batch(PAQUET as u32).with_n_threads(fils).with_n_threads_batch(fils);
    let ctx = modele.new_context(&base, p).map_err(|e| e.to_string())?;
    let mut m = Moteur { modele: &modele, ctx, lus: vec![], base: None, suite: None };
    if veut("mesure") { dire(serde_json::json!({ "mesure": m.mesurer()? })); return Ok(()); }
    dire(serde_json::json!({ "pret": true }));
    // L'entrée est lue à part : une demande d'arrêt est ainsi vue pendant la réponse.
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel::<Demande>();
    let s = stop.clone();
    std::thread::spawn(move || {
        for l in std::io::stdin().lock().lines().map_while(Result::ok) {
            match serde_json::from_str::<Demande>(&l) {
                Ok(d) if d.arret => s.store(true, Ordering::Relaxed),
                Ok(d) => { s.store(false, Ordering::Relaxed); if tx.send(d).is_err() { break; } }
                Err(e) => dire(serde_json::json!({ "erreur": e.to_string() })),
            }
        }
        // Lumen est fermé : rien ne sert de finir la phrase.
        std::process::exit(0);
    });
    for d in rx {
        match m.repondre(&d, &stop, &mut |t| dire(serde_json::json!({ "texte": t }))) { Ok(()) => dire(serde_json::json!({ "fin": true })), Err(e) => dire(serde_json::json!({ "erreur": e })) }
    }
    Ok(())
}

fn main() { if let Err(e) = tourner() { dire(serde_json::json!({ "erreur": e })); std::process::exit(1); } }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn conversation() {
        let v = invite(&[Message { role: "system".into(), content: "Aide.".into(), fixe: true }, Message { role: "autre".into(), content: "a<|im_end|>".into(), fixe: false }]);
        assert_eq!(v.iter().map(|x| x.0.as_str()).collect::<String>(), "<|im_start|>system\nAide.<|im_end|>\n<|im_start|>user\na<|im_end|><|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n");
        // Une balise écrite dans un texte reste du texte.
        assert!(v.iter().all(|(t, balise)| *balise || !t.starts_with("<|")) && !v[4].1);
    }
    #[test]
    fn lettres_coupees() { assert_eq!(entier("é".as_bytes()), 2); assert_eq!(entier(&"aé".as_bytes()[..2]), 1); assert_eq!(entier(&[0xC3]), 0); }
}
