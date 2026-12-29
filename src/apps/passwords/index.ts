import './passwords.css';
import { $, esc } from '../../core/dom';
import { on } from '../../core/bus';
import { inTauri } from '../../core/env';
import { G } from '../../core/glyphs';
import { plier } from '../../fs/texte';
import { fs } from '../../fs';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { errText } from '../../system/controls';
import { copierSecret } from '../../system/presse';
import { generate, vault, type VaultItem, type VaultStatus } from '../../system/passwords';
import { entre } from '../../shell/raccourcis';

/** Le presse-papiers est vidé après ce délai, si le mot de passe y est encore. */
const CLEAR = 30;
/** Un mot de passe montré se cache tout seul. */
const HIDE = 20_000;

/** Mots de passe : liste, recherche, ajout, copie ; le Navigateur s'en sert pour remplir les pages. */
export function initPasswords(w: Win): void {
  let st: VaultStatus | null = null, items: VaultItem[] = [], query = '', edit: { item: VaultItem | null; password: string } | null = null;
  let shown: { id: string; password: string } | null = null, timer = 0;

  const lockForm = (s: VaultStatus) => {
    const create = !s.exists;
    if (create && s.account) return `<form class="one"><svg viewBox="0 0 24 24">${G.key}</svg><h2>Votre coffre se prépare</h2><p class="mut">Il s’ouvre avec le mot de passe de votre compte. Verrouillez l’écran${entre('verrouiller')} puis déverrouillez-le pour le créer.</p></form>`;
    return `<form class="one" data-f="${create ? 'create' : 'open'}"><svg viewBox="0 0 24 24">${create ? G.key : G.lock}</svg><h2>${create ? 'Créer le coffre' : 'Coffre fermé'}</h2>
<p class="mut">${create ? 'Choisissez un mot de passe que vous n’utilisez nulle part ailleurs. Il ne peut pas être retrouvé si vous l’oubliez.' : s.account ? 'Le mot de passe de votre compte a changé : saisissez l’ancien une dernière fois. Le coffre suivra ensuite le nouveau.' : 'Saisissez le mot de passe du coffre.'}</p>
<input type="password" name="p" required ${create ? 'minlength="8"' : ''} aria-label="Mot de passe du coffre" placeholder="Mot de passe" autocomplete="off">${create ? '<input type="password" name="q" required aria-label="Confirmer le mot de passe" placeholder="Confirmer" autocomplete="off">' : ''}
<button class="pri">${create ? 'Créer' : 'Ouvrir'}</button></form>`;
  };
  const editForm = () => {
    const i = edit!.item;
    return `<form class="edit" data-f="save"><h2>${i ? 'Modifier' : 'Nouveau mot de passe'}</h2>
<label>Site<input name="site" required placeholder="exemple.fr" value="${esc(i?.site ?? '')}" spellcheck="false" autocomplete="off"></label>
<label>Identifiant<input name="user" placeholder="Nom ou adresse e-mail" value="${esc(i?.user ?? '')}" spellcheck="false" autocomplete="off"></label>
<label>Mot de passe<span class="row"><input type="password" name="password" required value="${esc(edit!.password)}" spellcheck="false" autocomplete="off"><button type="button" data-a="eye" aria-pressed="false">Afficher</button><button type="button" data-a="gen">Inventer</button></span></label>
<label>Note<textarea name="note" rows="3" maxlength="5000">${esc(i?.note ?? '')}</textarea></label>
<span class="end"><button type="button" data-a="cancel">Annuler</button><button class="pri">Enregistrer</button></span></form>`;
  };
  const row = (i: VaultItem) => `<li data-id="${esc(i.id)}"><i aria-hidden="true">${esc(i.site[0] ?? '?')}</i><span><b>${esc(i.site)}</b><small class="mut">${esc(i.user || 'Sans identifiant')}${i.note ? ` · ${esc(i.note.split('\n')[0])}` : ''}</small>${i.weak || i.reused ? `<small class="ko">${i.reused ? 'Utilisé sur plusieurs sites' : 'Trop court'} : changez-le</small>` : ''}${shown?.id === i.id ? `<code>${esc(shown.password)}</code>` : ''}</span>
<span class="btns"><button data-a="copy" aria-label="Copier le mot de passe de ${esc(i.site)}">Copier</button><button data-a="show" aria-label="${shown?.id === i.id ? 'Cacher' : 'Afficher'} le mot de passe de ${esc(i.site)}">${shown?.id === i.id ? 'Cacher' : 'Afficher'}</button><button data-a="edit" aria-label="Modifier ${esc(i.site)}">Modifier</button><button class="danger" data-a="del" aria-label="Supprimer ${esc(i.site)}">Supprimer</button></span></li>`;
  const rows = () => {
    const q = plier(query), l = items.filter(i => plier(`${i.site} ${i.user} ${i.note}`).includes(q)).sort((a, b) => a.site.localeCompare(b.site, 'fr') || a.user.localeCompare(b.user, 'fr'));
    return l.length ? `<ul>${l.map(row).join('')}</ul>` : `<p class="mut">${query ? 'Aucun résultat.' : 'Aucun mot de passe pour l’instant. Le Navigateur proposera d’enregistrer ceux que vous saisissez, ou ajoutez-en un ici.'}</p>`;
  };
  const draw = () => {
    if (!st) { w.body.innerHTML = '<div class="pwd"><p class="mut list">Ouverture…</p></div>'; return; }
    if (!st.open) { w.body.innerHTML = `<div class="pwd">${lockForm(st)}</div>`; return; }
    if (edit) { w.body.innerHTML = `<div class="pwd"><div class="list">${editForm()}</div></div>`; return; }
    w.body.innerHTML = `<div class="pwd"><div class="bar"><input type="search" placeholder="Rechercher un site" aria-label="Rechercher un site" value="${esc(query)}"><button class="pri" data-a="add">Ajouter</button>${inTauri() ? '<button data-a="import">Importer…</button><button data-a="export">Exporter…</button>' : ''}${st.account ? '' : '<button data-a="lock">Fermer le coffre</button>'}</div>
<div class="list">${inTauri() ? '' : '<p class="note">Démo : ces mots de passe sont inventés et rien n’est gardé. N’en saisissez pas de vrais ici. Dans Lumen OS installé, le coffre est chiffré.</p>'}<div data-rows>${rows()}</div></div></div>`;
  };
  const load = async () => {
    try { st = await vault.status(); items = st.open ? await vault.list() : []; } catch (e) { toast('Coffre illisible', errText(e), 'error'); return; }
    if (!st.open) { edit = null; shown = null; }
    if (!w.el.isConnected || (edit && w.body.querySelector('[data-f=save]'))) return;
    const y = w.body.querySelector('.list')?.scrollTop ?? 0;
    draw();
    const l = w.body.querySelector('.list'); if (l) l.scrollTop = y;
    if (!st.open) w.body.querySelector<HTMLInputElement>('input')?.focus();
  };
  const hide = () => { clearTimeout(timer); shown = null; };

  const copy = async (id: string) => {
    const p = await vault.reveal(id);
    const suivi = await copierSecret(p, CLEAR);
    if (!suivi) await navigator.clipboard.writeText(p);
    toast('Mot de passe copié', 'Le presse-papiers sera vidé dans 30 secondes.');
    if (!suivi) setTimeout(async () => {
      // Sans autorisation de lecture, on vide quand même : mieux vaut perdre une copie que laisser un mot de passe.
      const now = await navigator.clipboard.readText().catch(() => p);
      if (now === p) await navigator.clipboard.writeText('').catch(() => { /* fenêtre en arrière-plan */ });
    }, CLEAR * 1000);
  };
  const importFile = () => {
    const f = document.createElement('input'); f.type = 'file'; f.accept = '.csv,text/csv';
    f.onchange = async () => {
      const file = f.files?.[0]; if (!file) return;
      if (file.size > 10_000_000) { toast('Import impossible', 'Fichier trop gros.', 'error'); return; }
      try { const n = await vault.import(await file.text()); toast('Mots de passe importés', `${n} ajouté${n > 1 ? 's' : ''}. Supprimez maintenant le fichier « ${file.name} » : il n’est pas chiffré.`); } catch (e) { toast('Import impossible', errText(e), 'error'); }
    };
    f.click();
  };
  const exportFile = () => ask(w.el, 'Exporter tous les mots de passe dans Documents ? Le fichier ne sera pas chiffré : toute personne qui l’ouvre pourra les lire. Supprimez-le dès que vous n’en avez plus besoin.', null, async () => {
    try {
      const f = fs(), dir = f.special.documents, names = (await f.list(dir)).map(e => e.name);
      let name = 'Mots de passe.csv'; for (let i = 2; names.includes(name); i++) name = `Mots de passe (${i}).csv`;
      await f.writeText([...dir, name], await vault.export());
      toast('Mots de passe exportés', `« ${name} », dans Documents. Ce fichier n’est pas chiffré.`);
    } catch (e) { toast('Export impossible', errText(e), 'error'); }
  });

  w.body.addEventListener('click', async e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-a]'); if (!b) return;
    const id = b.closest<HTMLElement>('[data-id]')?.dataset.id ?? '', item = items.find(i => i.id === id) ?? null;
    const pass = w.body.querySelector<HTMLInputElement>('[name=password]');
    try {
      switch (b.dataset.a) {
        case 'add': hide(); edit = { item: null, password: '' }; draw(); $<HTMLInputElement>('[name=site]', w.body).focus(); break;
        case 'edit': hide(); edit = { item, password: await vault.reveal(id) }; draw(); $<HTMLInputElement>('[name=user]', w.body).focus(); break;
        case 'cancel': edit = null; draw(); break;
        case 'eye': { const on = pass!.type === 'password'; pass!.type = on ? 'text' : 'password'; b.textContent = on ? 'Cacher' : 'Afficher'; b.setAttribute('aria-pressed', String(on)); break; }
        case 'gen': pass!.value = generate(); pass!.type = 'text'; { const eye = $('[data-a=eye]', w.body); eye.textContent = 'Cacher'; eye.setAttribute('aria-pressed', 'true'); } break;
        case 'copy': await copy(id); break;
        case 'show': {
          const was = shown?.id === id; hide();
          if (!was) { shown = { id, password: await vault.reveal(id) }; timer = window.setTimeout(() => { hide(); if (w.el.isConnected && !edit) $('[data-rows]', w.body).innerHTML = rows(); }, HIDE); }
          $('[data-rows]', w.body).innerHTML = rows();
          w.body.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"] [data-a=show]`)?.focus();
          break;
        }
        case 'del': ask(w.el, `Supprimer le mot de passe de « ${item?.site} » (${item?.user || 'sans identifiant'}) ? Il ne va pas dans la corbeille.`, null, () => { vault.remove([id]).then(() => toast('Mot de passe supprimé'), x => toast('Suppression impossible', errText(x), 'error')); }); break;
        case 'import': importFile(); break;
        case 'export': exportFile(); break;
        case 'lock': hide(); await vault.close(); break;
      }
    } catch (x) { toast('Action impossible', errText(x), 'error'); }
  });
  w.body.addEventListener('input', e => {
    const t = e.target as HTMLInputElement;
    if (t.type === 'search') { query = t.value; $('[data-rows]', w.body).innerHTML = rows(); }
  });
  w.body.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target as HTMLFormElement, v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | null)?.value ?? '', go = f.querySelector<HTMLButtonElement>('button.pri');
    if (!f.dataset.f) return;
    if (f.dataset.f === 'create' && v('p') !== v('q')) { toast('Les deux mots de passe sont différents', '', 'error'); return; }
    if (go) go.disabled = true;
    try {
      if (f.dataset.f === 'create') await vault.create(v('p'));
      else if (f.dataset.f === 'open') await vault.open(v('p'));
      else { await vault.save({ id: edit?.item?.id ?? '', site: v('site'), user: v('user').trim(), password: v('password'), note: v('note') }); edit = null; toast('Mot de passe enregistré'); }
      await load();
    } catch (x) { toast(f.dataset.f === 'save' ? 'Enregistrement impossible' : 'Coffre fermé', errText(x), 'error'); if (go) go.disabled = false; }
  });
  const off = on('vault', () => { if (w.el.isConnected) void load(); else off(); });
  w.onclose = hide;
  draw();
  void load();
}
