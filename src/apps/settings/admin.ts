/** Paramètres › Administration : comptes, ouverture de session, nom, pare-feu, services, stockage, journal du système. */
import { $, esc } from '../../core/dom';
import { inTauri } from '../../core/env';
import { ask } from '../../wm/dialog';
import type { Win } from '../../wm/wm';
import { toast } from '../../shell/toast';
import { bytes } from '../../system/info';
import { errText, isLive } from '../../system/controls';
import {
  adminDo, adminInfo, adminJournal, adminServices, adminStorage, lastAdmin, loginFrom, parseRules, passwordChange, portRule, serviceName, validHost, validLogin, vitalService,
  type Account, type AdminAction, type AdminInfo, type LogEntry, type Rule, type Service, type Storage
} from '../../system/admin';
import { card, group, select } from './cartes';

type Edit = { kind: 'add' | 'pass' | 'del'; login: string } | null;
const A: { info: AdminInfo | null; ready: boolean; live: boolean; services: Service[] | null; allServices: boolean; storage: Storage | null; rules: Rule[] | null; log: LogEntry[] | null; edit: Edit; busy: string; proposed: string } =
  { info: null, ready: false, live: false, services: null, allServices: false, storage: null, rules: null, log: null, edit: null, busy: '', proposed: '' };

const redraw = (w: Win) => { if (w.el.isConnected) w.refresh!(); };

/** État chargé quand la catégorie s'affiche ; le calcul du stockage peut durer quelques secondes. */
export async function adminLoad(w: Win): Promise<void> {
  Object.assign(A, { edit: null, proposed: '', allServices: false, log: null, rules: null });
  [A.info, A.live] = await Promise.all([adminInfo(), isLive()]);
  A.ready = true; redraw(w);
  if (!A.info) return;
  A.services = await adminServices().catch(() => null); redraw(w);
  A.storage = await adminStorage().catch(() => null); redraw(w);
}

const btn = (act: string, label: string, v = '', cls = ''): string => `<button data-adm="${act}"${v ? ` data-v="${esc(v)}"` : ''}${cls ? ` class="${cls}"` : ''} ${A.busy ? 'disabled' : ''}>${label}</button>`;
const btns = (...b: string[]): string => `<span class="btns">${b.join('')}</span>`;
const field = (name: string, label: string, type = 'text', more = ''): string => `<input type="${type}" name="${name}" placeholder="${label}" aria-label="${label}" autocomplete="${type === 'password' ? 'new-password' : 'off'}" spellcheck="false" maxlength="100" ${more}>`;
const form = (kind: string, login: string, fields: string, ok: string, cls = 'pri'): string =>
  `<form class="pinf admf" data-admf="${kind}" data-v="${esc(login)}">${fields}<button type="button" data-adm="cancel">Annuler</button><button class="${cls}" ${A.busy ? 'disabled' : ''}>${A.busy ? 'Patientez…' : ok}</button></form>`;
const label = (a: Account): string => a.name || a.login;

function accountCard(a: Account, all: Account[]): string {
  const e = A.edit?.login === a.login ? A.edit.kind : '', last = lastAdmin(a, all);
  const sub = [esc(a.login), a.admin ? 'administrateur' : 'standard', a.me ? 'c’est vous' : a.online ? 'session ouverte' : ''].filter(Boolean).join(' · ');
  const control = e === 'pass' ? form('pass', a.login, (a.me ? field('old', 'Mot de passe actuel', 'password', 'required') : '') + field('p1', 'Nouveau mot de passe', 'password', 'minlength="8" required') + field('p2', 'Confirmer', 'password', 'required'), 'Enregistrer')
    : e === 'del' ? form('del', a.login, select('files', 'Fichiers du compte', [['garder', 'Garder ses fichiers de côté'], ['effacer', 'Effacer aussi ses fichiers']], 'garder', 'name="files"'), 'Supprimer', 'danger')
    : btns(btn('pass', 'Mot de passe', a.login), last ? '' : btn(a.admin ? 'noadmin' : 'admin', a.admin ? 'Retirer les droits' : 'Rendre administrateur', a.login), a.me || last ? '' : btn('del', 'Supprimer', a.login));
  return card(esc(label(a)), sub, control, 'utilisateur compte mot de passe droits administrateur');
}

export function adminSection(): string {
  const i = A.info;
  if (!i) return group('Administration', card('Administration de l’ordinateur', !A.ready ? 'Chargement…' : 'Les comptes, le pare-feu et les services se règlent dans les paramètres de l’ordinateur : Lumen OS s’en charge quand il est le bureau de la machine.', '', 'comptes pare-feu services'));
  const me = i.accounts.find(a => a.me), failed = A.services?.filter(s => s.failed) ?? [], running = A.services?.filter(s => !s.failed) ?? [], st = A.storage;
  const notes = [
    inTauri() ? '' : 'Démo : cet ordinateur est imaginaire et rien n’est changé sur votre appareil. Dans Lumen OS installé, tout est réel et le mot de passe est demandé à chaque action.',
    A.live ? 'Mode essai : ces réglages seront perdus à l’extinction. Installez Lumen OS pour les garder.' : '',
    me && !me.admin ? 'Votre compte est standard : le mot de passe d’un administrateur sera demandé.' : ''
  ].filter(Boolean).map(t => `<p class="admn mut">${t}</p>`).join('');
  const serviceCard = (s: Service) => card(esc(serviceName(s)), `${esc(s.unit.replace(/\.service$/, ''))}${s.failed ? ' · <b class="ko">en panne</b>' : ''}`, vitalService(s.unit) ? '' : btns(btn('service', A.busy === s.unit ? 'Redémarrage…' : 'Redémarrer', s.unit)), 'service');
  const time = (t: number) => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return notes + group('Comptes',
    ...i.accounts.map(a => accountCard(a, i.accounts)),
    A.edit?.kind === 'add'
      ? card('Nouveau compte', 'Il aura son propre bureau et ses propres fichiers. Un compte standard ne peut pas changer les réglages de l’ordinateur.', form('add', '', field('name', 'Prénom et nom', 'text', 'required') + field('login', 'Identifiant', 'text', 'maxlength="31" required') + select('type', 'Type de compte', [['standard', 'Standard'], ['admin', 'Administrateur']], 'standard', 'name="type"') + field('p1', 'Mot de passe', 'password', 'minlength="8" required') + field('p2', 'Confirmer', 'password', 'required'), 'Créer le compte'))
      : card('Ajouter un compte', 'Pour une autre personne qui utilise cet ordinateur', btns(btn('add', 'Ajouter')), 'utilisateur nouveau créer'))
  + group('Démarrage et nom',
    card('Ouvrir la session automatiquement', 'Le compte choisi s’ouvre au démarrage, sans passer par la liste des comptes. L’écran reste verrouillé : son mot de passe est toujours demandé.', select('auto', 'Compte ouvert automatiquement', [['-', 'Aucun compte'], ...i.accounts.map((a): [string, string] => [a.login, label(a)])], i.autologin ?? '-', A.busy ? 'disabled' : ''), 'connexion automatique login'),
    card('Nom de l’ordinateur', 'Celui que voient les autres appareils du réseau', `<form class="pinf admf" data-admf="host">${field('host', 'Nom de l’ordinateur', 'text', `value="${esc(i.hostname)}" maxlength="63" required`)}<button ${A.busy ? 'disabled' : ''}>Renommer</button></form>`, 'réseau hostname'))
  + group('Pare-feu', i.firewall === null ? card('Pare-feu', 'Il n’est pas installé. Dans le Terminal : sudo apt install ufw') : card('Pare-feu', i.firewall ? 'Actif : les connexions venues du réseau sont refusées, sauf par les ports que vous ouvrez' : '<b class="ko">Coupé</b> : les programmes de cet ordinateur sont joignables depuis le réseau', `<button class="tg ${i.firewall ? 'on' : ''}" data-adm="fw" aria-label="Pare-feu" aria-pressed="${i.firewall}" ${A.busy ? 'disabled' : ''}></button>`, 'sécurité réseau firewall ufw')
    + (A.rules === null ? card('Ports ouverts', 'Pour un serveur, un jeu ou un partage qui doit être joignable', btns(btn('rules', 'Afficher')), 'port réseau')
      : (A.rules.length ? A.rules.map(r => card(esc(r.label || r.rule), r.label ? esc(r.rule) : '', r.simple ? btns(btn('unport', 'Fermer', r.rule)) : '<small class="mut">Réglé dans le Terminal</small>', 'port')).join('') : card('Aucun port ouvert', 'C’est le réglage le plus sûr.'))
        + card('Ouvrir un port', 'Un numéro, ou une plage comme 6000-6010', `<form class="pinf admf" data-admf="port">${field('port', 'Port', 'text', 'inputmode="numeric" required')}${select('proto', 'Protocole', [['tcp', 'TCP'], ['udp', 'UDP']], 'tcp', 'name="proto"')}<button ${A.busy ? 'disabled' : ''}>Ouvrir</button></form>`, 'réseau')))
  + (A.services ? group('Services', ...failed.map(serviceCard),
    card(failed.length ? `${failed.length} service${failed.length > 1 ? 's' : ''} en panne` : 'Aucun service en panne', `${running.length} en marche`, btns(btn('services', A.allServices ? 'Masquer' : 'Tout afficher')), 'service démon'),
    ...(A.allServices ? running.map(serviceCard) : [])) : '')
  + group('Stockage', !st ? card('Calcul de la place utilisée…', '') : card(`${bytes(st.free)} libres sur ${bytes(st.total)}`, `<progress max="100" value="${Math.round((1 - st.free / st.total) * 100)}" aria-label="Disque utilisé"></progress>${st.home === null ? '' : `Votre dossier personnel : ${bytes(st.home)}`}`, '', 'disque espace place')
    + card('Nettoyer le système', `Paquets déjà installés : ${bytes(st.cache)} · journaux : ${bytes(st.logs)} · paquets inutiles : ${st.unused.length || 'aucun'}. Vos fichiers ne sont pas touchés.`, btns(btn('clean', A.busy === 'clean' ? 'Nettoyage…' : 'Nettoyer')), 'libérer de la place disque'))
  + group('Journal du système', A.log === null ? card('Erreurs depuis le démarrage', 'Celles de Linux et de ses services. Les erreurs de Lumen OS sont dans le Moniteur système.', btns(btn('log', A.busy === 'log' ? 'Lecture…' : 'Afficher')), 'erreurs log diagnostic')
    : card(A.log.length ? `${A.log.length} erreur${A.log.length > 1 ? 's' : ''} différente${A.log.length > 1 ? 's' : ''}` : 'Aucune erreur depuis le démarrage', A.log.length ? 'Quelques erreurs sont normales, même sur un ordinateur qui va bien.' : '', btns(btn('log', 'Actualiser'), A.log.length ? btn('copy', 'Copier') : ''))
      + (A.log.length ? `<ol class="admlog card-l">${A.log.map(e => `<li><small class="mut">${time(e.time)} · ${esc(e.source)}${e.count > 1 ? ` · ${e.count} fois` : ''}</small>${esc(e.text)}</li>`).join('')}</ol>` : ''));
}

/** Action en administrateur ; null si elle a échoué (l'erreur est affichée). */
async function run(w: Win, busy: string, action: AdminAction, args: string[], done: string, text = '', secret?: string): Promise<string | null> {
  A.busy = busy; redraw(w);
  try {
    const out = await adminDo(action, args, secret);
    if (done) toast(done, text || undefined);
    return out;
  } catch (e) { toast('Action non effectuée', errText(e), 'error'); return null; }
  finally { A.busy = ''; A.info = await adminInfo(); redraw(w); }
}
async function firewall(w: Win, args: string[], done = ''): Promise<boolean> {
  const out = await run(w, 'fw', 'pare-feu', args, done);
  if (out !== null) { A.rules = parseRules(out); redraw(w); }
  return out !== null;
}
const focusForm = (w: Win) => setTimeout(() => w.body.querySelector<HTMLElement>('form.admf[data-v] input,form.admf[data-v] select')?.focus(), 20);

export function adminClick(w: Win, t: HTMLElement): boolean {
  const act = t.dataset.adm, v = t.dataset.v ?? ''; if (!act) return false;
  const a = A.info?.accounts.find(x => x.login === v), who = a ? `« ${label(a)} »` : '';
  if (act === 'add' || act === 'pass' || act === 'del') { A.edit = { kind: act, login: v }; redraw(w); focusForm(w); }
  else if (act === 'cancel') { A.edit = null; redraw(w); }
  else if (act === 'admin') ask(w.el, `Rendre ${who} administrateur ? Ce compte pourra tout changer sur l’ordinateur, y compris les autres comptes.`, null, () => void run(w, act, 'compte-admin', [v, 'oui'], 'Droits accordés', 'Pris en compte à sa prochaine ouverture de session.'));
  else if (act === 'noadmin') ask(w.el, a?.me ? 'Retirer vos propres droits d’administrateur ? Un autre administrateur devra vous les rendre.' : `Retirer les droits d’administrateur de ${who} ?`, null, () => void run(w, act, 'compte-admin', [v, 'non'], 'Droits retirés', 'Pris en compte à la prochaine ouverture de session.'));
  else if (act === 'fw') {
    if (!A.info?.firewall) void firewall(w, ['activer'], 'Pare-feu activé');
    else ask(w.el, 'Couper le pare-feu ? Les programmes de cet ordinateur seront joignables depuis le réseau.', null, () => void firewall(w, ['couper'], 'Pare-feu coupé'));
  }
  else if (act === 'rules') void firewall(w, ['etat']);
  else if (act === 'unport') ask(w.el, `Fermer le port ${v} ?`, null, () => void firewall(w, ['retirer', v], 'Port fermé'));
  else if (act === 'services') { A.allServices = !A.allServices; redraw(w); }
  else if (act === 'service') {
    const s = A.services?.find(x => x.unit === v), n = s ? serviceName(s) : v;
    const go = () => void run(w, v, 'service', [v], `Service redémarré : ${n}`).then(async () => { A.services = await adminServices().catch(() => A.services); redraw(w); });
    if (s?.failed) go(); else ask(w.el, `Redémarrer « ${n} » ? Il s’arrêtera quelques secondes.`, null, go);
  }
  else if (act === 'clean') {
    const u = A.storage?.unused ?? [], list = u.slice(0, 8).join(', ') + (u.length > 8 ? ` et ${u.length - 8} autres` : '');
    ask(w.el, `Nettoyer le système ? Les paquets en cache et les journaux de plus de 14 jours seront effacés${u.length ? `, et ces paquets inutiles retirés : ${list}` : ''}. Ce n’est pas réversible.`, null, async () => {
      const before = A.storage?.free ?? 0;
      if (await run(w, 'clean', 'nettoyer', [], '') === null) return;
      A.storage = await adminStorage().catch(() => A.storage); redraw(w);
      const gain = (A.storage?.free ?? 0) - before;
      toast('Nettoyage terminé', gain > 1024 * 1024 ? `${bytes(gain)} libérés.` : 'Il n’y avait presque rien à nettoyer.');
    });
  }
  else if (act === 'log') {
    A.busy = 'log'; redraw(w);
    adminJournal().then(l => { A.log = l; }, e => toast('Journal illisible', errText(e), 'error')).finally(() => { A.busy = ''; redraw(w); });
  }
  else if (act === 'copy') navigator.clipboard.writeText((A.log ?? []).map(e => `${new Date(e.time).toISOString()} ${e.source} (${e.count}) ${e.text}`).join('\n')).then(() => toast('Journal copié'), () => toast('Copie refusée', '', 'error'));
  return true;
}

export function adminChange(w: Win, t: HTMLInputElement | HTMLSelectElement): boolean {
  if (!('auto' in t.dataset)) return false;
  void run(w, 'auto', 'connexion-auto', [t.value], 'Réglage enregistré', t.value === '-' ? 'La liste des comptes s’affichera au démarrage.' : 'Ce compte s’ouvrira au démarrage.');
  return true;
}

/** L'identifiant suit le prénom tant qu'il n'a pas été modifié à la main. */
export function adminInput(t: HTMLInputElement): void {
  const f = t.form; if (f?.dataset.admf !== 'add') return;
  const l = $<HTMLInputElement>('[name=login]', f);
  if (t.name === 'name' && (!l.value || l.value === A.proposed)) l.value = A.proposed = loginFrom(t.value, A.info?.accounts.map(a => a.login));
}

export function adminSubmit(w: Win, f: HTMLFormElement): boolean {
  const kind = f.dataset.admf; if (!kind) return false;
  const login = f.dataset.v ?? '', val = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | null)?.value ?? '';
  const bad = (title: string, text = '') => { toast(title, text, 'error'); };
  const passOk = () => val('p1').length < 8 ? (bad('Mot de passe trop court', 'Au moins 8 caractères.'), false) : val('p1') !== val('p2') ? (bad('Les deux mots de passe sont différents'), false) : true;
  if (A.busy) return true;
  // En cas d'échec, le formulaire reste ouvert avec ce qui a été tapé.
  const close = (ok: boolean) => { if (ok) { A.edit = null; redraw(w); } };
  if (kind === 'add') {
    if (!validLogin(val('login'))) bad('Identifiant refusé', 'Des lettres minuscules sans accent, des chiffres et des tirets ; une lettre d’abord.');
    else if (/[:,]/.test(val('name'))) bad('Nom refusé', 'Sans virgule ni deux-points.');
    else if (passOk()) void run(w, kind, 'compte-ajouter', [val('login'), val('type'), val('name').trim()], 'Compte créé', `${val('name').trim()} peut ouvrir sa session avec l’identifiant « ${val('login')} ».`, val('p1')).then(o => close(o !== null));
  } else if (kind === 'pass' && passOk()) {
    if (A.info?.accounts.find(a => a.login === login)?.me) {
      A.busy = kind; const [old, next] = [val('old'), val('p1')]; redraw(w);
      passwordChange(old, next).then(() => { toast('Mot de passe changé', 'Il sera demandé au prochain déverrouillage.'); return true; }, e => { bad('Mot de passe non changé', errText(e)); return false; }).then(ok => { A.busy = ''; close(ok); redraw(w); });
    } else void run(w, kind, 'mot-de-passe', [login], 'Mot de passe changé', '', val('p1')).then(o => close(o !== null));
  } else if (kind === 'del') {
    const files = val('files'), go = () => void run(w, kind, 'compte-supprimer', [login, files], '').then(o => {
      if (o !== null) toast('Compte supprimé', o.trim() ? `Ses fichiers sont gardés dans ${o.trim()}, réservé aux administrateurs.` : 'Ses fichiers ont été effacés.');
      close(o !== null);
    });
    if (files === 'effacer') ask(w.el, `Effacer définitivement tous les fichiers de « ${login} » ? Ils ne passeront pas par la corbeille.`, null, go); else go();
  } else if (kind === 'host') {
    const n = val('host').trim();
    if (!validHost(n)) bad('Nom refusé', 'Des lettres sans accent, des chiffres et des tirets, 63 au plus.');
    else if (n !== A.info?.hostname) void run(w, kind, 'nom', [n], 'Ordinateur renommé', 'Redémarrez-le pour que tous les programmes voient le nouveau nom.');
  } else if (kind === 'port') {
    const r = portRule(val('port'), val('proto'));
    if (!r) bad('Port refusé', 'Un numéro de 1 à 65535, ou une plage comme 6000-6010.');
    else { f.reset(); void firewall(w, ['autoriser', r], `Port ouvert : ${r}`); }
  }
  return true;
}
