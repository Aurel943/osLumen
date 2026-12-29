import { $, $$, h } from '../core/dom';
import { clean } from '../fs/tree';

/** Boutons « OK » qui effacent ou ferment quelque chose : en rouge. */
const DANGER = /^(Supprimer|Effacer|Vider|Abandonner|Désinstaller|Oublier|Arrêter|Éteindre|Nettoyer|Retirer|Couper|Réinitialiser)$/;
/** Verbe qui commence la question (« Supprimer « a » ? ») : c'est lui que porte le bouton, plus clair qu'un « OK ». */
export function verbe(msg: string): string {
  if (/^Tout réinitialiser/.test(msg)) return 'Réinitialiser';
  const m = /^(\p{Lu}\p{L}+(?:er|ir|dre|tre))(?=[\s,?])/u.exec(msg);
  return m && msg.includes('?') ? m[1] : 'OK';
}

/**
 * Donne le clavier à la boîte tout de suite : ce qu'on tape aussitôt n'est pas perdu ni mélangé à la sélection.
 * Ouverte par Entrée ou Espace, un instant plus tard : sinon la même frappe validerait déjà la question.
 */
export function donnerClavier(f: () => void): void {
  const e = window.event as KeyboardEvent | undefined;
  if (e?.type.startsWith('key') && (e.key === 'Enter' || e.key === ' ')) setTimeout(f, 20); else f();
}

/** Tab reste dans la boîte, Échap appelle `fermer`, et le clavier revient ensuite où il était. */
export function poser(o: HTMLElement, host: HTMLElement, fermer: () => void): void {
  const avant = document.activeElement as HTMLElement | null;
  if (host === document.body) o.style.cssText = 'position:fixed;z-index:9500';
  const f = $('form', o);
  f.setAttribute('role', 'alertdialog'); f.setAttribute('aria-modal', 'true');
  o.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); return; }
    if (e.key === 'Tab') {
      const l = $$<HTMLElement>('input:not([hidden]),button:not([tabindex="-1"]),select,summary,[tabindex="0"]', o), i = l.indexOf(document.activeElement as HTMLElement), n = (i + (e.shiftKey ? -1 : 1) + l.length) % l.length;
      e.preventDefault(); l[n]?.focus();
    }
    // Les raccourcis de la fenêtre (Suppr, Ctrl + V…) ne doivent pas agir derrière la question.
    if (!e.altKey && !/^(F11|PrintScreen)$/.test(e.key)) e.stopPropagation();
  });
  const mo = new MutationObserver(() => {
    if (o.isConnected) return;
    mo.disconnect();
    if (avant?.isConnected && (!document.activeElement || document.activeElement === document.body)) avant.focus({ preventScroll: true });
  });
  mo.observe(host, { childList: true });
  // Écran verrouillé : la question attend derrière, sans prendre le clavier au mot de passe.
  if (host === document.body && host.classList.contains('verrouille')) o.inert = true;
  host.append(o);
  // Dès maintenant, même si le bouton n'est choisi qu'un instant plus tard : Échap ne part jamais dans la fenêtre d'en dessous.
  f.tabIndex = -1; f.style.outline = 'none'; f.focus({ preventScroll: true });
}

/**
 * Boîte de dialogue intégrée (pas d'alert/prompt) posée sur host. Échap annule.
 * Avec val (texte), demande une saisie nettoyée par clean() ; sans val, simple confirmation.
 * onCancel est appelé si l'on choisit Annuler. Renvoie la boîte (pour la fermer d'office, par exemple après un délai).
 * Le bouton porte le verbe de la question, ou `ok` s'il est donné.
 */
export function ask(host: HTMLElement, msg: string, val: string | null, cb: (v: string) => void, onCancel?: () => void, ok = verbe(msg)): HTMLElement {
  const o = h('div', 'dlg', `<form><p></p>${val != null ? '<input aria-label="Valeur">' : ''}<div><button type="button" class="ghost">Annuler</button><button class="pri"></button></div></form>`);
  $('p', o).textContent = msg;
  const b = $('.pri', o); b.textContent = ok; b.classList.toggle('danger', DANGER.test(ok));
  const inp = $<HTMLInputElement>('input', o); if (inp) { inp.value = val!; inp.setAttribute('aria-label', msg); }
  const annuler = () => { o.remove(); onCancel && onCancel(); };
  poser(o, host, annuler);
  donnerClavier(() => {
    (inp || b).focus();
    // Nom de fichier : l'extension reste en dehors de la sélection, comme on tape souvent seulement le nom.
    if (inp) { const p = val!.lastIndexOf('.'); if (p > 0 && val!.length - p <= 9 && !/\s/.test(val!.slice(p))) inp.setSelectionRange(0, p); else inp.select(); }
  });
  $('.ghost', o).onclick = annuler;
  $('form', o).onsubmit = e => {
    e.preventDefault();
    const v = inp ? clean(inp.value) : '';
    if (inp && !v) return;
    o.remove(); cb(v);
  };
  return o;
}

/** Demande un mot de passe : jamais montré, ni modifié, ni gardé. */
export function askSecret(host: HTMLElement, msg: string, cb: (v: string) => void, onCancel: () => void): void {
  const o = h('div', 'dlg', '<form><p></p><input type="password" autocomplete="off" aria-label="Mot de passe" placeholder="Mot de passe"><div><button type="button" class="ghost">Annuler</button><button class="pri">Ouvrir</button></div></form>');
  $('p', o).textContent = msg;
  const inp = $<HTMLInputElement>('input', o), annuler = () => { o.remove(); onCancel(); };
  poser(o, host, annuler);
  donnerClavier(() => inp.focus());
  $('.ghost', o).onclick = annuler;
  $('form', o).onsubmit = e => { e.preventDefault(); if (!inp.value) return; o.remove(); cb(inp.value); };
}

/** Fermeture d'un document modifié : enregistrer, fermer sans enregistrer, ou revenir au document. */
export function askSave(host: HTMLElement, msg: string, save: () => void, drop: () => void): void {
  if ($('.dlg', host)) return;
  const o = h('div', 'dlg', '<form><p></p><div><button type="button" class="ghost" data-non>Annuler</button><button type="button" class="ghost" data-sans>Ne pas enregistrer</button><button class="pri">Enregistrer</button></div></form>');
  $('p', o).textContent = msg;
  poser(o, host, () => o.remove());
  donnerClavier(() => $('.pri', o).focus());
  $('[data-non]', o).onclick = () => o.remove();
  $('[data-sans]', o).onclick = () => { o.remove(); drop(); };
  $('form', o).onsubmit = e => { e.preventDefault(); o.remove(); save(); };
}
