/** Page ouverte sur le téléphone après avoir lu le QR code de l'appli Téléphone : envoyer et recevoir, rien à installer. */
import './page.css';
import { $, esc, h } from '../core/dom';
import { Coupe, MORCEAU, lireCle, parReseau, type Echange } from './protocole';
import { echangeDemo } from './demo';

const P = $('#p');
const LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#ff7a59"/><path d="M6 15a6 6 0 0 1 12 0M4.5 18h15M12 5.5v1.8M6.2 8l1.2 1.2M17.8 8l-1.2 1.2" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/></svg>';
/** Nom simple de l'appareil : aucun navigateur ne donne le modèle exact d'un iPhone. */
function appareil(ua = navigator.userAgent): string {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  const m = /Android [^;)]*; ([^;)]+)/.exec(ua)?.[1]?.replace(/ Build.*/, '').trim();
  return /Android/.test(ua) ? (m && m !== 'K' ? m.slice(0, 40) : 'Téléphone Android') : 'Appareil';
}
const taille = (n: number): string => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} Ko` : n < 1e9 ? `${(n / 1e6).toLocaleString('fr', { maximumFractionDigits: 1 })} Mo` : `${(n / 1e9).toLocaleString('fr', { maximumFractionDigits: 2 })} Go`);
const lien = (t: string): string | null => (/^https?:\/\/\S+$/i.test(t.trim()) ? t.trim() : null);

const cle = lireCle(location.hash.slice(1));
const demo = location.hash === '#demo' && parent !== window;
if (demo || cle) void commencer(demo ? echangeDemo() : parReseau(cle!)); else fin('Adresse incomplète', 'Scannez à nouveau le QR code affiché par l’appli Téléphone de Lumen OS.');

function fin(titre: string, texte: string): void { P.innerHTML = `<div class="fin">${LOGO.replace('<svg', '<svg width="64"')}<h1>${esc(titre)}</h1><p class="vide">${esc(texte)}</p></div>`; }

async function commencer(ech: Echange): Promise<void> {
  P.innerHTML = `<header>${LOGO}<div><h1>Lumen OS</h1><p role="status">Connexion…</p></div></header>
<div class="gros"><label class="b"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="10" r="1.6"/><path d="m4 17 5-4.5 3.5 3 3-2.5 4.5 4"/></svg>Photos et vidéos<input class="vh" type="file" accept="image/*,video/*" multiple></label>
<label class="b"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5M12.5 18v-6M10 14.5l2.5-2.5 2.5 2.5"/></svg>Fichiers<input class="vh" type="file" multiple></label></div>
<form><textarea rows="1" aria-label="Texte ou lien à envoyer" placeholder="Texte ou lien à envoyer"></textarea><button>Envoyer</button></form>
<section hidden><h2>De l’ordinateur</h2><ul id="recu"></ul></section>
<section hidden><h2>Envoyés</h2><ul id="env"></ul></section>
<p class="note">Gardez cette page ouverte pendant un envoi. Tout passe par votre réseau, chiffré, sans compte ni nuage.</p>`;
  const dit = $('header p', P), R = $('#recu', P), E = $('#env', P), T = $<HTMLTextAreaElement>('textarea', P);
  const montrer = (u: HTMLElement, li: HTMLElement) => { u.closest('section')!.hidden = false; u.prepend(li); };
  let termine = false;
  const coupe = () => { if (termine) return; termine = true; fin('Connexion terminée', 'L’appli Téléphone a été fermée sur l’ordinateur, ou le téléphone a quitté le Wi-Fi. Scannez à nouveau le QR code pour continuer.'); };
  const rate = (e: unknown, li?: HTMLElement) => { if (e instanceof Coupe) { coupe(); return; } if (li) { li.classList.add('rate'); $('small', li).textContent = `Échec : ${e instanceof Error ? e.message : String(e)}`; li.querySelector('progress')?.remove(); } };

  try {
    const { json } = await ech({ op: 'bonjour', nom: appareil() });
    $('h1', P).textContent = String(json.nom); dit.textContent = 'Connecté'; dit.className = 'ok';
  } catch (e) { if (e instanceof Coupe) coupe(); else fin('Connexion impossible', e instanceof Error ? e.message : String(e)); return; }

  // Envois : l'un après l'autre, pour que chacun avance vraiment.
  let file: Promise<void> = Promise.resolve();
  const envoyer = (f: File) => {
    const li = h('li', '', `<b>${esc(f.name)}</b><small>En attente · ${taille(f.size)}</small><progress max="1" value="0"></progress>`); montrer(E, li);
    file = file.then(async () => {
      if (termine) return;
      let id: unknown;
      try {
        ({ json: { id } } = await ech({ op: 'debut', nom: f.name, taille: f.size, date: f.lastModified }));
        for (let pos = 0; pos < f.size; pos += MORCEAU) {
          const data = new Uint8Array(await f.slice(pos, pos + MORCEAU).arrayBuffer());
          await ech({ op: 'morceau', id, pos }, data);
          const fait = pos + data.length;
          $<HTMLProgressElement>('progress', li).value = fait / f.size; $('small', li).textContent = `${taille(fait)} sur ${taille(f.size)}`;
        }
        await ech({ op: 'fin', id });
        $('progress', li).remove(); $('small', li).textContent = `Envoyé · ${taille(f.size)}`;
      } catch (e) { if (id !== undefined && !(e instanceof Coupe)) void ech({ op: 'abandon', id }).catch(() => {}); rate(e, li); }
    });
  };
  P.addEventListener('change', e => { const i = e.target as HTMLInputElement; if (i.type !== 'file') return; [...i.files ?? []].forEach(envoyer); i.value = ''; });
  $('form', P).onsubmit = async e => {
    e.preventDefault(); const texte = T.value.trim(); if (!texte) return;
    T.value = '';
    const li = h('li', '', `<b>${esc(texte.length > 120 ? texte.slice(0, 120) + '…' : texte)}</b><small>Envoi…</small>`); montrer(E, li);
    try { await ech({ op: 'texte', texte }); $('small', li).textContent = 'Envoyé'; } catch (x) { rate(x, li); T.value ||= texte; }
  };

  const copier = (t: string, b: HTMLElement) => {
    // L'adresse locale est en http : le presse-papiers moderne n'y est pas offert, l'ancien l'est.
    const z = h('textarea', 'vh'); z.value = t; document.body.append(z); z.select();
    const ok = document.execCommand('copy'); z.remove(); b.textContent = ok ? 'Copié' : 'Appui long sur le texte'; setTimeout(() => { b.textContent = 'Copier'; }, 1800);
  };
  const recevoir = async (f: { id: number; nom: string; taille: number }, li: HTMLElement, b: HTMLButtonElement) => {
    b.remove(); const pr = h('progress'); pr.max = 1; li.append(pr);
    const bouts: Uint8Array[] = [];
    try {
      for (let pos = 0; pos < f.taille;) {
        const { data } = await ech({ op: 'lire', id: f.id, pos });
        if (!data.length) throw new Error('le fichier a changé sur l’ordinateur');
        bouts.push(data.slice()); pos += data.length; pr.value = pos / f.taille;
      }
      const type = /\.(jpe?g|png|gif|webp|svg)$/i.exec(f.nom)?.[1].toLowerCase().replace(/^jpg$/, 'jpeg').replace('svg', 'svg+xml');
      const url = URL.createObjectURL(new Blob(bouts as BlobPart[], { type: type ? `image/${type}` : 'application/octet-stream' }));
      pr.remove(); const a = h('a'); a.href = url; a.download = f.nom; a.textContent = 'Enregistrer'; li.append(a); a.click();
      if (type && type !== 'svg+xml') { const i = h('img'); i.src = url; i.alt = f.nom; li.append(i); $('small', li).textContent = 'Appui long sur l’image pour la mettre dans vos photos'; }
    } catch (e) { rate(e, li); }
  };
  for (let depuis = 0; !termine;) {
    try {
      const { json } = await ech({ op: 'attendre', depuis });
      for (const m of json.messages as ({ n: number; texte: string } | { n: number; fichier: { id: number; nom: string; taille: number } })[]) {
        depuis = m.n + 1;
        if ('texte' in m) {
          const u = lien(m.texte), li = h('li', 'txt', `<p>${esc(m.texte)}</p><div><button type="button">Copier</button>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Ouvrir</a>` : ''}</div>`);
          $('button', li).onclick = e => copier(m.texte, e.currentTarget as HTMLElement); montrer(R, li);
        } else {
          const li = h('li', '', `<b>${esc(m.fichier.nom)}</b><small>${taille(m.fichier.taille)}</small><button type="button">Recevoir</button>`), b = $<HTMLButtonElement>('button', li);
          b.onclick = () => void recevoir(m.fichier, li, b); montrer(R, li);
        }
      }
    } catch (e) { if (e instanceof Coupe) coupe(); else await new Promise(ok => setTimeout(ok, 2000)); }
  }
}
