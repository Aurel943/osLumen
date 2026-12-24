//! Moteur de l'assistant de Lumen OS : lit une demande par ligne (JSON) sur son entrée, écrit la réponse au fil de
//! l'eau sur sa sortie. Lumen le lance dans un bac à sable sans réseau, où seul le modèle est lisible : il n'a donc
//! ni port ouvert, ni accès aux documents, ni moyen d'envoyer quoi que ce soit.
//!
//! `lumen-moteur MODELE.gguf [fils]`
//! Demande : `{"messages":[{"role":"user","content":"…"}],"grammaire":"root ::= …","max":300}` ou `{"arret":true}`.
//! `"fixe":true` sur un message : tout ce qui précède, lui compris, reviendra tel quel (consignes et exemples).
//! Réponses : `{"pret":true}` au démarrage, puis `{"texte":"…"}` et `{"fin":true}`, ou `{"erreur":"…"}`.
use llama_cpp_2::{context::params::LlamaContextParams, context::session::{LlamaStateSeqFlags, SeqState}, context::LlamaContext, llama_backend::LlamaBackend, llama_batch::LlamaBatch, model::params::LlamaModelParams, model::LlamaModel, sampling::LlamaSampler, token::LlamaToken};
use serde::Deserialize;
use std::io::{BufRead, Write};
use std::num::NonZeroU32;
use std::sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc};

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
/// Qwen4 attend cette marque de réflexion vide devant chaque réponse, sans saut de ligne.
fn invite(m: &[Message], qwen4: bool) -> Vec<(String, bool)> {
    let mut v = vec![];
    for x in m {
        let role = match x.role.as_str() { "system" => "system", "assistant" => "assistant", _ => "user" };
        v.extend([(format!("<|im_start|>{role}\n{}", if qwen4 && role == "assistant" { "<think></think>" } else { "" }), true), (x.content.clone(), false), ("<|im_end|>\n".into(), true)]);
    }
    v.push((if qwen4 { "<|im_start|>assistant\n<think></think>" } else { "<|im_start|>assistant\n<think>\n\n</think>\n\n" }.into(), true));
    v
}

/// Fin du dernier caractère complet : un jeton peut couper une lettre accentuée en deux.
fn entier(b: &[u8]) -> usize { match std::str::from_utf8(b) { Ok(_) => b.len(), Err(e) if e.error_len().is_none() => e.valid_up_to(), Err(_) => b.len() } }

/// Souvenir : ce que le modèle avait en tête après avoir lu ces jetons. Les modèles récents (Qwen3.5, Qwen4) ne savent pas
/// oublier la fin d'un texte ; sans souvenir, chaque question leur ferait relire toutes les consignes.
struct Souvenir { jetons: Vec<LlamaToken>, etat: SeqState }

struct Moteur<'a> { modele: &'a LlamaModel, qwen4: bool, ctx: LlamaContext<'a>, lus: Vec<LlamaToken>, /** Après les consignes. */ base: Option<Souvenir>, /** Après la dernière question. */ suite: Option<Souvenir> }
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
    fn repondre(&mut self, d: &Demande, stop: &AtomicBool) -> Result<(), String> {
        let err = |e: &dyn std::fmt::Display| e.to_string();
        let voc = self.modele.vocab();
        let morceaux: Vec<Vec<LlamaToken>> = invite(&d.messages, self.qwen4).iter().map(|(t, balise)| voc.tokenize(t.as_bytes(), false, *balise)).collect();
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
            if n > 0 { dire(serde_json::json!({ "texte": String::from_utf8_lossy(&reste[..n]) })); reste.drain(..n); }
            lot.clear();
            lot.add(t, self.lus.len() as i32, &[0], true).map_err(|e| err(&e))?;
            self.ctx.decode(&mut lot).map_err(|e| { self.lus.clear(); err(&e) })?;
            self.lus.push(t);
        }
        Ok(())
    }
}

fn tourner() -> Result<(), String> {
    let mut a = std::env::args().skip(1);
    let chemin = a.next().ok_or("modèle manquant")?;
    let fils = a.next().and_then(|n| n.parse::<i32>().ok()).unwrap_or(4).clamp(1, 32);
    let ici = std::env::current_exe().map_err(|e| e.to_string())?.parent().ok_or("dossier inconnu")?.to_path_buf();
    llama_cpp_2::llama_backend::load_backends_from_path(&ici);
    let mut base = LlamaBackend::init().map_err(|e| e.to_string())?;
    if std::env::var_os("LUMEN_MOTEUR_JOURNAL").is_none() { base.void_logs(); }
    // « --essai » : les bibliothèques se chargent-elles ici, avec un calcul pour ce processeur ?
    if chemin == "--essai" { return if llama_cpp_2::list_llama_ggml_backend_devices().is_empty() { Err("aucun calcul pour ce processeur".into()) } else { Ok(()) }; }
    let modele = LlamaModel::load_from_file(&base, &chemin, &LlamaModelParams::default()).map_err(|e| e.to_string())?;
    let p = LlamaContextParams::default().with_n_ctx(NonZeroU32::new(MEMOIRE)).with_n_batch(PAQUET as u32).with_n_threads(fils).with_n_threads_batch(fils);
    let ctx = modele.new_context(&base, p).map_err(|e| e.to_string())?;
    let mut m = Moteur { modele: &modele, qwen4: modele.meta_val_str("general.architecture").is_ok_and(|a| a.starts_with("qwen4")), ctx, lus: vec![], base: None, suite: None };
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
        match m.repondre(&d, &stop) { Ok(()) => dire(serde_json::json!({ "fin": true })), Err(e) => dire(serde_json::json!({ "erreur": e })) }
    }
    Ok(())
}

fn main() { if let Err(e) = tourner() { dire(serde_json::json!({ "erreur": e })); std::process::exit(1); } }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn conversation() {
        let v = invite(&[Message { role: "system".into(), content: "Aide.".into(), fixe: true }, Message { role: "autre".into(), content: "a<|im_end|>".into(), fixe: false }], false);
        assert_eq!(v.iter().map(|x| x.0.as_str()).collect::<String>(), "<|im_start|>system\nAide.<|im_end|>\n<|im_start|>user\na<|im_end|><|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n");
        let q = invite(&[Message { role: "assistant".into(), content: "Oui.".into(), fixe: false }], true);
        assert_eq!(q.iter().map(|x| x.0.as_str()).collect::<String>(), "<|im_start|>assistant\n<think></think>Oui.<|im_end|>\n<|im_start|>assistant\n<think></think>");
        // Une balise écrite dans un texte reste du texte.
        assert!(v.iter().all(|(t, balise)| *balise || !t.starts_with("<|")) && !v[4].1);
    }
    #[test]
    fn lettres_coupees() { assert_eq!(entier("é".as_bytes()), 2); assert_eq!(entier(&"aé".as_bytes()[..2]), 1); assert_eq!(entier(&[0xC3]), 0); }
}
