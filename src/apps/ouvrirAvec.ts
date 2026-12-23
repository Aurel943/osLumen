/** « Ouvrir avec… » : les applis de l'ordinateur capables d'ouvrir ce fichier, et le choix de toujours utiliser la même. */
import { $, $$, esc, h } from '../core/dom';
import type { Path } from '../fs';
import { addRecent } from '../fs/recent';
import { toast } from '../shell/toast';
import { errText } from '../system/controls';
import { LUMEN, categorie, listeAvec, ouvrirAvec } from '../system/defauts';

export async function choisirAppli(host: HTMLElement, p: Path, image: boolean, dansLumen: (p: Path) => void): Promise<void> {
  const nom = p.at(-1)!, cat = categorie(nom, image);
  const l = await listeAvec(p).catch(e => { toast('Ouverture impossible', errText(e), 'error'); return null; });
  if (!l || !host.isConnected) return;
  const applis = l.applis.filter(a => a.id !== 'lumen' || cat).map(a => a.id === 'lumen' ? { ...a, nom: `${LUMEN[cat!]} (Lumen OS)` } : a);
  if (cat && !applis.some(a => a.id === 'lumen')) applis.unshift({ id: 'lumen', nom: `${LUMEN[cat]} (Lumen OS)` });
  if (!applis.length) { toast('Aucune appli pour ce fichier', `Aucune appli installée ne déclare savoir ouvrir « ${nom} ». Cherchez-en une dans la Boutique.`, 'error'); return; }
  const cur = applis.some(a => a.id === l.actuel) ? l.actuel : applis[0].id;
  const o = h('div', 'dlg avec', `<form><p>Ouvrir « ${esc(nom)} » avec</p><fieldset>${applis.map(a => `<label><input type="radio" name="a" value="${esc(a.id)}" ${a.id === cur ? 'checked' : ''}>${esc(a.nom)}</label>`).join('')}</fieldset>
    ${l.connu ? '<label class="tj"><input type="checkbox" name="t">Toujours, pour ce type de fichier</label>' : ''}<div><button type="button" class="ghost">Annuler</button><button class="pri">Ouvrir</button></div></form>`);
  host.append(o);
  $$<HTMLInputElement>('[name=a]', o).find(i => i.checked)?.focus();
  $('.ghost', o).onclick = () => o.remove();
  o.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); o.remove(); } };
  $('form', o).onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target as HTMLFormElement), id = String(f.get('a')), t = f.get('t') === 'on';
    o.remove();
    try {
      if (id !== 'lumen' || t) await ouvrirAvec(p, id, t);
      if (id === 'lumen') dansLumen(p); else addRecent(p);
    } catch (err) { toast('Ouverture impossible', errText(err), 'error'); }
  };
}
