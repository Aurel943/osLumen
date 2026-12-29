// Mots de passe du Navigateur. Ce script vit dans un « monde » à part : la page partage le même document, mais ne voit
// ni ses variables, ni ses fonctions, ni ses messages. Il ne remplit rien de lui-même : Lumen le demande après un clic
// de l'utilisateur dans la barre d'adresse.
(() => {
  const dire = m => window.webkit.messageHandlers.lumen.postMessage(JSON.stringify(m));
  const visible = e => !e.disabled && e.getClientRects().length > 0;
  const champs = () => [...document.querySelectorAll('input[type=password]')].filter(visible);
  const texte = e => visible(e) && !e.readOnly && ['text', 'email', 'tel', ''].includes(e.getAttribute('type')?.toLowerCase() ?? '');
  const nouveau = e => /new-password/i.test(e.autocomplete || '');
  /** Champ de l'identifiant : celui que la page désigne, sinon le dernier champ de texte avant le mot de passe. */
  const identifiant = mdp => {
    const l = [...(mdp?.form ?? document).querySelectorAll('input')].filter(texte);
    const dit = l.find(e => /username|email/i.test(e.autocomplete || '')) ?? null;
    if (dit || !mdp) return dit;
    const avant = l.filter(e => e.compareDocumentPosition(mdp) & Node.DOCUMENT_POSITION_FOLLOWING);
    return avant.at(-1) ?? null;
  };
  // Connexion en deux temps (identifiant, puis mot de passe sur la page suivante du même site).
  let dernier = '', vu = null, t = 0;
  const regarder = () => {
    t = 0;
    const oui = champs().length > 0 || !!identifiant(null);
    if (oui !== vu) { vu = oui; dire({ k: 'champ', h: location.href, oui }); }
  };
  const bientot = () => { t ||= setTimeout(regarder, 250); };
  const envoi = () => {
    const l = champs().filter(e => e.value);
    const id = identifiant(l[0] ?? null)?.value.trim() ?? '';
    if (id) dernier = id;
    if (!l.length) return;
    // Changement de mot de passe : le nouveau compte, pas l'ancien.
    const p = l.find(nouveau) ?? (l.length > 2 ? l[1] : l[0]);
    dire({ k: 'envoi', h: location.href, u: id || dernier, p: p.value });
  };
  const ecrire = (e, v) => {
    // Comme une saisie : les pages qui surveillent leurs champs voient la nouvelle valeur.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v);
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.dispatchEvent(new Event('change', { bubbles: true }));
  };
  /** Site de ce document, écrit comme dans le coffre (sans « www. »). */
  const site = () => location.host.toLowerCase().replace(/^www\./, '').replace(/\.(?=:|$)/, '');
  globalThis.lumenRemplir = (attendu, u, p, inventer) => {
    if (site() !== attendu || !(location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) return;
    const l = champs(), nv = l.filter(nouveau);
    const cibles = inventer ? (nv.length ? nv : l) : l.filter(e => !nouveau(e)).slice(0, 1);
    if (!inventer && !cibles.length && l.length) cibles.push(l[0]);
    const id = identifiant(cibles[0] ?? null);
    if (!inventer && u && id) ecrire(id, u);
    cibles.forEach(e => ecrire(e, p));
    (cibles[0] ?? id)?.focus();
  };
  addEventListener('submit', e => { if (e.isTrusted) envoi(); }, true);
  addEventListener('keydown', e => { if (e.isTrusted && e.key === 'Enter' && e.target instanceof HTMLInputElement) envoi(); }, true);
  addEventListener('click', e => { if (e.isTrusted && e.target instanceof Element && e.target.closest('button,input[type=submit],[role=button]')) envoi(); }, true);
  const debut = () => { regarder(); new MutationObserver(bientot).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'style', 'class', 'hidden'] }); };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', debut); else debut();
})();
