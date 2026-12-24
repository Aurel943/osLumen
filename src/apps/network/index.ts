import './network.css';
import { $, esc } from '../../core/dom';
import { on } from '../../core/bus';
import { inTauri } from '../../core/env';
import { openApp, type Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { errText } from '../../system/controls';
import { DRIVES, connectShare, disconnectShare, discoverShares, shareAddress, type Drive } from '../../system/drives';

/** Partages réseau : NAS et dossiers partagés des autres ordinateurs ; une fois ouverts, ils sont dans Fichiers. */
export function initNetwork(w: Win, start?: unknown): void {
  if (!inTauri()) {
    w.body.innerHTML = '<div class="netw"><h3>Partages réseau</h3><p class="mut">Dans Lumen OS installé, cette appli ouvre les dossiers partagés d’un NAS ou d’un autre ordinateur, et les range dans Fichiers. Un site web n’a pas accès au réseau de votre maison.</p></div>';
    return;
  }
  let address = '', user = '', keep = true, creds = false, busy = false, error = '', shares: string[] | null = null, found: string[] | null = null;
  const known = () => DRIVES.filter(d => d.net && !d.tel);

  const draw = () => {
    if (!w.el.isConnected) return;
    const a = document.activeElement as HTMLInputElement | null, name = a && w.body.contains(a) ? a.name : '', pass = w.body.querySelector<HTMLInputElement>('[name=password]')?.value ?? '';
    const host = address.replace(/^smb:\/\//, '').replace(/^[\\/]+/, '').split(/[\\/]/)[0];
    w.body.innerHTML = `<div class="netw"><form>
<label>Adresse<input name="address" required placeholder="nas ou nas/photos" value="${esc(address)}" spellcheck="false" autocomplete="off"></label>
${creds ? `<label>Nom d’utilisateur<input name="user" value="${esc(user)}" spellcheck="false" autocomplete="off"></label><label>Mot de passe<input type="password" name="password" autocomplete="off"></label>` : ''}
<label class="ck"><input type="checkbox" name="keep" ${keep ? 'checked' : ''}>Se reconnecter automatiquement</label>
${error ? `<p class="ko" role="alert">${esc(error)}</p>` : ''}<button class="pri" ${busy ? 'disabled' : ''}>${busy ? 'Connexion…' : 'Se connecter'}</button></form>
${shares ? `<h3>Dossiers partagés par ${esc(host)}</h3>${shares.length ? `<div class="chips">${shares.map(s => `<button data-s="${esc(s)}" ${busy ? 'disabled' : ''}>${esc(s)}</button>`).join('')}</div>` : '<p class="mut">Aucun dossier partagé visible avec ce compte.</p>'}` : ''}
<h3>Sur votre réseau</h3>${found === null ? '<p class="mut">Recherche…</p>' : `${found.length ? `<div class="chips">${found.map(s => `<button data-h="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : '<p class="mut">Aucun appareil ne s’annonce. Saisissez son nom ou son adresse IP : elle est souvent écrite dans les réglages du NAS ou de l’ordinateur.</p>'}`}
${known().length ? `<h3>Mes partages</h3><ul>${known().map((d, i) => `<li><span><b>${esc(d.name)}</b><small class="mut">${d.mount ? 'Ouvert' : 'Fermé'}${d.user ? ` · ${esc(d.user)}` : ''}</small></span><button data-o="${i}">Ouvrir</button>${d.mount ? `<button data-c="${i}">Fermer</button>` : ''}<button data-f="${i}">Oublier</button></li>`).join('')}</ul>` : ''}</div>`;
    const p = w.body.querySelector<HTMLInputElement>('[name=password]'); if (p) p.value = pass;
    if (name) w.body.querySelector<HTMLInputElement>(`[name=${name}]`)?.focus();
  };
  const connect = async (to: string, password: string | null) => {
    busy = true; error = ''; draw();
    try {
      const r = await connectShare(to, user, password, keep);
      if (r.drive) { shares = null; openApp('files', [r.drive.seg!]); toast('Partage ouvert', `« ${r.drive.name} » est dans Fichiers.`); }
      else shares = r.shares;
      address = to;
    } catch (e) {
      const m = errText(e);
      if (/besoin|refus/.test(m)) { creds = true; error = /besoin/.test(m) ? 'Ce partage demande un nom d’utilisateur et un mot de passe : ceux du NAS ou de l’autre ordinateur.' : 'Nom d’utilisateur ou mot de passe incorrect, ou accès non autorisé.'; address = to; }
      else error = m[0].toUpperCase() + m.slice(1);
    }
    busy = false; draw();
    if (creds && error) w.body.querySelector<HTMLInputElement>(user ? '[name=password]' : '[name=user]')?.focus();
  };
  const field = (n: string) => w.body.querySelector<HTMLInputElement>(`[name=${n}]`)?.value ?? '';
  const open = (d: Drive) => { if (d.seg) { openApp('files', [d.seg]); return; } address = shareAddress(d); user = d.user ?? ''; keep = true; void connect(address, null); };

  w.body.addEventListener('submit', e => { e.preventDefault(); if (!busy) void connect(address.trim(), field('password') || null); });
  w.body.addEventListener('input', e => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'address') address = t.value; else if (t.name === 'user') user = t.value; else if (t.name === 'keep') keep = t.checked;
  });
  w.body.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    const { s, h, o, c, f } = b.dataset;
    if (s) void connect(`${address.replace(/[\\/]+$/, '')}/${s}`, field('password') || null);
    else if (h) { address = h; shares = null; void connect(h, null); }
    else if (o) open(known()[+o]);
    else if (c) disconnectShare(known()[+c], false).catch(x => toast('Fermeture impossible', errText(x), 'error'));
    else if (f) { const d = known()[+f]; ask(w.el, `Oublier « ${d.name} » ? Ses fichiers restent sur l’autre appareil.`, null, () => { disconnectShare(d, true).catch(x => toast('Action impossible', errText(x), 'error')); }); }
  });
  const off = on('fs:changed', () => { if (w.el.isConnected) { if (!$('.dlg', w.el)) draw(); } else off(); });
  draw();
  void discoverShares().catch(() => []).then(l => { found = l; draw(); });
  const d = typeof start === 'string' ? known().find(x => x.id === start) : null;
  if (d) open(d); else $<HTMLInputElement>('[name=address]', w.body).focus();
}
