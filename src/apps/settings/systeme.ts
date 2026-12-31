/** Paramètres du son, de l'alimentation, du clavier, de la langue et de la sauvegarde. */
import { esc } from '../../core/dom';
import { inTauri } from '../../core/env';
import { S, loadSettings, saveS } from '../../settings/state';
import { apply } from '../../settings/apply';
import { fs, type Path } from '../../fs';
import { bytes } from '../../system/info';
import type { Win } from '../../wm/wm';
import { toast } from '../../shell/toast';
import { play } from '../../shell/sound';
import { emit } from '../../core/bus';
import { audioDevices, audioSelect, errText, isSession, isVirtuel, micSet, type Audio, sonAppli, sonsApplis, type SonAppli } from '../../system/controls';
import { KEYBOARDS, getRegion, langName, setKeyboard, setSystemRegion, type Kind, type Region } from '../../system/region';
import { DRIVES } from '../../system/drives';
import { lastInfo } from '../../system/live';
import { backupNow, downloadBackup, importBackup, isEncrypted, lastAuto, listBackups, needsPassword, restoreFiles, restoreSettings, restoredText, sansExt, setBackupPassword, type Backup } from '../../system/backup';
import type { BackupEvery } from '../../system/regles';
import { card, group, minutes, select, toggle } from './cartes';

const X: { audio: Audio | null; region: Region | null; session: boolean; vm: boolean; busy: string; list: Backup[]; pick: Path | null;
  /** Sauvegardes chiffrées ; formulaire du mot de passe ouvert ; mot de passe attendu pour cette restauration (files, set, all). */ enc: boolean; encForm: boolean; ask: string; wrong: boolean } =
  { audio: null, region: null, session: false, vm: false, busy: '', list: [], pick: null, enc: false, encForm: false, ask: '', wrong: false };

export async function sysLoad(w: Win): Promise<void> {
  const [a, g, s, l, enc, vm] = await Promise.all([audioDevices(), getRegion(), isSession(), listBackups().catch(() => []), isEncrypted(), isVirtuel()]);
  Object.assign(X, { audio: a, region: g, session: s, list: l, enc, vm });
  suivreSons(w);
  if (w.el.isConnected) w.refresh!();
}

/** Noms d'appareils audio, donnés en anglais par le système. */
export const audioName = (n: string): string => n.replace(/Built-in Audio/i, 'Son intégré').replace(/Digital Stereo \(HDMI( \d)?\)( Output)?/i, 'HDMI$1').replace(/(Analog|Digital) Stereo( Output| Input)?/i, '').replace(/Digital Microphone/i, 'micro intégré').replace(/Controller/i, '').replace(/\s+/g, ' ').trim() || n;

/** Applis qui jouent du son, relues tant que la catégorie est à l'écran. */
let sons: SonAppli[] = [], touche = 0;
function suivreSons(w: Win): void {
  if (!inTauri()) return;
  const lire = async () => {
    if (document.hidden || Date.now() - touche < 1500 || !w.body.querySelector('[data-c="son"]')) return;
    const l = await sonsApplis();
    // Un curseur qu'on est en train de déplacer ne doit pas être redessiné.
    if (Date.now() - touche < 1500 || JSON.stringify(l) === JSON.stringify(sons)) return;
    sons = l; redraw(w);
  };
  void lire();
  const t = setInterval(() => { if (w.el.isConnected) void lire(); else clearInterval(t); }, 2500);
}
const enRoute = new Map<string, number>();
/** Curseurs réglés en direct, une commande à la fois par appli. */
export function sysInput(t: HTMLInputElement): boolean {
  const nom = t.dataset.sa; if (nom === undefined) return false;
  touche = Date.now();
  const v = +t.value, libre = !enRoute.has(nom); enRoute.set(nom, v);
  const a = sons.find(x => x.nom === nom); if (a) a.niveau = v;
  if (libre) void (async () => {
    for (let vu = -1; vu !== enRoute.get(nom);) { vu = enRoute.get(nom)!; await sonAppli(nom, vu).catch(() => { /* appli fermée entre-temps */ }); }
    enRoute.delete(nom);
  })();
  return true;
}
function sonsSection(): string {
  return group('Sons de Lumen OS', card('Force des sons', 'Notifications et réglages ; les alarmes gardent toute leur force', `<input type="range" min="0" max="100" value="${S.sons}" data-r="sons" aria-label="Force des sons de Lumen OS"><span class="btns"><button data-sontest>Écouter</button></span>`, 'silence couper sons système'))
    + group('Volume par appli', ...(sons.length
      ? sons.map(a => card(esc(a.nom), a.muet ? 'Coupée' : `${a.niveau} %`, `<input type="range" min="0" max="100" value="${a.niveau}" data-sa="${esc(a.nom)}" aria-label="Volume de ${esc(a.nom)}"><span class="btns"><button data-sam="${esc(a.nom)}" aria-pressed="${a.muet}">${a.muet ? 'Réactiver' : 'Couper'}</button></span>`, 'mélangeur volume application'))
      : [card('Aucune appli ne joue de son', inTauri() ? 'Dès qu’une appli joue un son, son volume se règle ici.' : 'Dans Lumen OS installé, chaque appli qui joue un son a ici son propre volume.', '', 'mélangeur volume application')]));
}

export function soundSection(): string { return sortieSection() + sonsSection(); }
function sortieSection(): string {
  const a = X.audio, opts = (l: Audio['outputs']): [string, string][] => l.map(d => [d.id, audioName(d.name)]), cur = (l: Audio['outputs']) => l.find(d => d.current)?.id ?? '';
  const pick = (l: Audio['outputs'], label: string) => l.length ? select('audio', label, cur(l) ? opts(l) : [['', 'Choisir…'], ...opts(l)], cur(l)) : '';
  return group('Son',
    card('Volume', '', `<input type="range" min="0" max="100" value="${S.vol}" data-r="vol" aria-label="Volume">`, 'son audio'),
    a ? card('Sortie', a.outputs.length ? 'Haut-parleurs, casque, écran HDMI ou enceinte Bluetooth' : 'Aucune sortie audio trouvée', `${pick(a.outputs, 'Sortie audio')}<span class="btns"><button data-sontest>Tester</button></span>`, 'casque enceinte hdmi bluetooth haut-parleur') : '',
    a ? card('Micro', a.inputs.length ? 'Utilisé par les applis (visioconférence, enregistrement)' : 'Aucun micro trouvé', pick(a.inputs, 'Micro'), 'entrée audio') : '',
    a?.mic ? card('Niveau du micro', a.mic[1] ? 'Coupé' : `${a.mic[0]} %`, `<input type="range" min="0" max="100" value="${a.mic[0]}" data-mic aria-label="Niveau du micro"><span class="btns"><button data-micoff aria-pressed="${a.mic[1]}">${a.mic[1] ? 'Réactiver' : 'Couper'}</button></span>`) : '');
}

export function energySection(): string {
  const b = lastInfo()?.battery;
  const batt = group('Batterie', card(b ? `Batterie à ${b.level} %` : 'Batterie', b ? (b.charging ? 'En charge' : 'Sur batterie') : 'Aucune batterie, ou niveau non communiqué'), toggle('battAlert', S.battAlert, 'Alertes de batterie', 'Une notification à 20 % puis à 10 %, même en mode Ne pas déranger'));
  if (!X.session) return batt + group('Écran et veille', card('Extinction de l’écran et veille', inTauri() ? 'Elles se règlent dans les paramètres de l’ordinateur : Lumen OS s’en charge quand il est le bureau de la machine.' : 'Elles se règlent dans les paramètres de votre appareil.', '', 'mise en veille éteindre'));
  return group('Écran et veille',
    card('Éteindre l’écran', 'Jamais pendant une vidéo ou un son en cours ; une minute après le verrouillage', select('num="screenOff"', 'Éteindre l’écran', minutes([0, 2, 5, 10, 15, 30, 60]), String(S.screenOff)), 'extinction veille'),
    card('Veille, sur secteur', X.vm ? 'Dans une machine virtuelle, l’écran se verrouille et s’éteint seulement : endormie, elle ne se réveillerait pas' : 'L’ordinateur s’endort et se verrouille ; jamais pendant qu’un son est joué', select('num="sleepAc"', 'Veille sur secteur', minutes([0, 15, 30, 60, 120, 300]), String(S.sleepAc)), 'mise en veille suspendre'),
    b ? card('Veille, sur batterie', 'Plus court pour garder de l’autonomie', select('num="sleepBatt"', 'Veille sur batterie', minutes([0, 5, 10, 15, 20, 30, 60]), String(S.sleepBatt)), 'mise en veille suspendre') : '') + batt;
}

/** « 2026-12-24T18:05 », heure de l'ordinateur. */
export const heureLocale = (d = new Date()): string => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
function heureSection(g: Region): string {
  const wait = X.busy === 'heure' || X.busy === 'heure-auto' ? '<small class="mut">Patientez…</small>' : '';
  return group('Date et heure',
    g.ntp === null ? '' : wait ? card('Heure automatique', '', wait) : toggle('heure-auto', g.ntp, 'Heure automatique', g.ntp ? (g.sync ? 'Réglée par Internet, à l’heure' : 'Réglée par Internet dès que l’ordinateur est connecté') : 'L’horloge n’est plus corrigée par Internet', 'internet ntp horloge synchroniser'),
    g.ntp ? '' : card('Régler l’heure', '', wait || `<form class="pinf" data-heuref><input type="datetime-local" name="hd" value="${heureLocale()}" required aria-label="Date et heure"><button class="pri">Appliquer</button></form>`, 'horloge date manuelle'));
}

export function regionSection(): string {
  const g = X.region;
  if (!g) {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return group('Clavier, langue et heure', card('Clavier et fuseau horaire', `Ce sont ceux de votre appareil (fuseau : ${esc(tz)}). ${inTauri() ? 'Ils se règlent dans les paramètres de l’ordinateur.' : 'Dans Lumen OS installé, ils se choisissent ici.'}`, '', 'azerty qwerty heure disposition'));
  }
  const cur = S.kbd || `${g.layout}:${g.variant}`, known = KEYBOARDS.some(([k]) => k === cur);
  const langs = g.langs.map((l): [string, string] => [l, langName(l) ?? '']).filter(([, n]) => n).sort((a, b) => a[1].localeCompare(b[1], 'fr'));
  const zones = [...new Set([g.timezone, ...Intl.supportedValuesOf('timeZone')])].filter(Boolean).sort();
  const wait = (k: string) => (X.busy === k ? '<small class="mut">Patientez…</small>' : '');
  return group('Clavier',
    card('Disposition', 'S’applique tout de suite, et à chaque ouverture de votre session', select('kbd', 'Disposition du clavier', known ? KEYBOARDS : [[cur, cur.replace(/:$/, '')], ...KEYBOARDS], cur), 'azerty qwerty bépo touches'),
    card('Essayer', '', '<input type="text" data-essai placeholder="Tapez ici" aria-label="Essayer le clavier" autocomplete="off">'),
    g.system ? card('Écran de connexion', 'Utiliser aussi ce clavier avant l’ouverture de la session (mot de passe demandé)', wait('clavier') || '<span class="btns"><button data-kbdsys>Appliquer</button></span>', 'clavier') : '')
    + (g.system ? group('Langue et heure',
      card('Langue des applis', 'Pour les autres applis, à la prochaine ouverture de session. Lumen OS reste en français.', wait('langue') || select('lang', 'Langue des applis', langs.some(([l]) => l === g.lang) ? langs : [[g.lang, 'Choisir…'], ...langs], g.lang), 'français anglais langage'),
      card('Fuseau horaire', 'Pris en compte à la prochaine ouverture de session', wait('fuseau') || select('tz', 'Fuseau horaire', zones.map(z => [z, z.replace(/_/g, ' ')]), g.timezone), 'heure horloge')) + heureSection(g) : '');
}

const mdpInput = (n: string, label: string, more = '') => `<input type="password" name="${n}" placeholder="${label}" aria-label="${label}" autocomplete="off" maxlength="200" required ${more}>`;
function protectionCard(): string {
  return card('Protéger par un mot de passe', X.enc ? 'Les prochaines sauvegardes sont chiffrées. Sur un autre ordinateur, ou après une réinstallation, ce mot de passe est le seul moyen de les ouvrir : notez-le ailleurs.' : 'Chiffre les prochaines sauvegardes : une clé USB perdue ne livre pas vos fichiers. Sans ce mot de passe, personne ne pourra les ouvrir, pas même vous.',
    X.encForm ? `<form class="pinf" data-bkenc>${mdpInput('p1', 'Mot de passe', 'minlength="8"')}${mdpInput('p2', 'Confirmer')}<button type="button" data-bkp="cancel">Annuler</button><button class="pri">Enregistrer</button></form>`
      : X.busy === 'enc' ? '<small class="mut">Patientez…</small>'
        : `<span class="btns">${X.enc ? '<button data-bkp="off">Ne plus chiffrer</button>' : ''}<button data-bkp="form">${X.enc ? 'Changer…' : 'Choisir…'}</button></span>`, 'chiffrer chiffrement sécurité clé');
}
const askForm = () => `<form class="pinf" data-bkask>${mdpInput('p', X.wrong ? 'Mot de passe incorrect, réessayez' : 'Mot de passe de la sauvegarde')}<button type="button" data-bkp="cancel">Annuler</button><button class="pri">Restaurer</button></form>`;

/** Mot de passe des sauvegardes : en choisir un, ou ouvrir une sauvegarde venue d'ailleurs. */
export function sysSubmit(w: Win, f: HTMLFormElement): boolean {
  const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value;
  if ('heuref' in f.dataset) { void system(w, 'heure', v('hd')); return true; }
  if ('bkask' in f.dataset) { restore(w, X.ask, v('p')); return true; }
  if (!('bkenc' in f.dataset)) return false;
  if (v('p1') !== v('p2')) { toast('Les deux mots de passe sont différents', undefined, 'error'); return true; }
  X.encForm = false;
  protect(w, v('p1'));
  return true;
}
function protect(w: Win, mdp: string | null): void {
  X.busy = 'enc'; redraw(w);
  setBackupPassword(mdp).then(() => toast(mdp ? 'Sauvegardes protégées' : 'Sauvegardes non chiffrées', mdp ? 'Notez ce mot de passe ailleurs que sur cet ordinateur. Les anciennes sauvegardes ne changent pas.' : 'Les prochaines seront lisibles par tous ceux qui y ont accès.'), e => toast('Mot de passe refusé', errText(e), 'error'))
    .then(isEncrypted).then(e => { X.enc = e; X.busy = ''; redraw(w); });
}
function restore(w: Win, what: string, mdp?: string): void {
  const p = X.pick;
  if (!p) return;
  X.busy = 'rs'; redraw(w);
  (async () => {
    let txt = '';
    if (what !== 'set') txt = restoredText(await restoreFiles(p, mdp));
    if (what !== 'files') { await restoreSettings(p, mdp); loadSettings(); apply(); emit('events'); }
    X.ask = ''; X.wrong = false;
    toast(what === 'set' ? 'Réglages restaurés' : 'Restauration terminée', txt || undefined);
  })().catch(e => {
    if (needsPassword(e)) X.ask = what;
    else if (mdp && /pas le mot de passe/.test(errText(e))) X.wrong = true;
    else toast('Restauration impossible', errText(e), 'error');
  }).finally(() => { X.busy = ''; redraw(w); w.body.querySelector<HTMLInputElement>('[data-bkask] input')?.focus(); });
}

export function backupSection(): string {
  const app = fs().kind === 'tauri', a = lastAuto(), pick = X.pick && X.list.find(b => b.path.join('/') === X.pick!.join('/'));
  const disks: [string, string][] = [['', 'Cet ordinateur'], ...DRIVES.filter(d => d.seg).map((d): [string, string] => [d.seg!, d.name])];
  if (S.backupDisk && !disks.some(([s]) => s === S.backupDisk)) disks.push([S.backupDisk, `${S.backupDisk.replace(/^disque:/, '')} (débranché)`]);
  const when = (t: number) => new Date(t).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const where = app ? card('Emplacement', 'Sur une clé USB ou un disque externe, vos fichiers survivent à une panne de l’ordinateur. Dossier « Sauvegardes ».', select('bkdisk', 'Emplacement des sauvegardes', disks, S.backupDisk), 'clé usb disque externe') : '';
  return group('Sauvegarde',
    card('Sauvegarder maintenant', `Bureau, Documents, Images, Musique${app ? ', Vidéos' : ''} et réglages, dans une archive ${X.enc ? 'chiffrée' : '.zip'}${app ? '. Pas les téléchargements, ni les dossiers créés ailleurs' : ''}`, `<span class="btns"><button class="pri" data-bk ${X.busy ? 'disabled' : ''}>${X.busy === 'bk' ? 'Sauvegarde…' : 'Sauvegarder'}</button></span>`, 'archive copie'),
    where,
    app ? protectionCard() : '',
    app ? card('Sauvegarde automatique', S.backupEvery === 'off' ? 'Les 3 dernières sont gardées, les plus anciennes sont effacées' : `Les 3 dernières sont gardées, les plus anciennes sont effacées. ${a.last ? `Dernière : ${when(a.last)}.` : 'Première dans quelques minutes.'}`, select('bkevery', 'Sauvegarde automatique', [['off', 'Jamais'], ['day', 'Chaque jour'], ['week', 'Chaque semaine']], S.backupEvery)) : '')
    + group('Restauration', X.list.length
      ? card('Choisir une sauvegarde', 'Aucun fichier actuel n’est remplacé : s’il a changé depuis, l’ancienne version est remise à côté, avec « (sauvegarde) »', select('bkpick', 'Sauvegarde à restaurer', [['', 'Choisir…'], ...X.list.slice(0, 40).map((b): [string, string] => [b.path.join('/'), b.name + (b.on ? ` (${b.on})` : '')])], pick ? pick.path.join('/') : ''), 'récupérer fichiers perdus')
      : card('Aucune sauvegarde pour l’instant', app ? 'Celles d’un disque externe apparaissent quand il est branché.' : ''),
      pick ? card(`« ${esc(pick.name)} »`, '', X.busy === 'rs' ? '<small class="mut">Restauration…</small>' : X.ask ? askForm() : `<span class="btns"><button data-rs="files">Fichiers</button><button data-rs="set">Réglages</button><button class="pri" data-rs="all">Tout restaurer</button></span>`) : '',
      app ? '' : card('Sur cet appareil', 'Les fichiers du site restent dans ce navigateur : enregistrez une sauvegarde ailleurs pour les garder', `<span class="btns"><button data-bkimp>Ouvrir une archive…</button>${pick ? '<button data-bkdl>Enregistrer sur l’appareil</button>' : ''}</span>`, 'télécharger exporter importer'));
}

const redraw = (w: Win) => { if (w.el.isConnected) w.refresh!(); };
async function relist(w: Win): Promise<void> { X.list = await listBackups().catch(() => X.list); redraw(w); }

export function sysClick(w: Win, t: HTMLElement): boolean {
  const d = t.dataset;
  if ('sontest' in d) { play('notif'); return true; }
  if (d.sam !== undefined) { const nom = d.sam, a = sons.find(x => x.nom === nom); void sonAppli(nom, undefined, !a?.muet).then(l => { sons = l; redraw(w); }, e => { toast('Son impossible à régler', errText(e), 'error'); }); return true; }
  if (d.tg === 'heure-auto') { void system(w, 'heure-auto', X.region?.ntp ? 'non' : 'oui'); return true; }
  if ('micoff' in d && X.audio?.mic) {
    const m = !X.audio.mic[1];
    micSet(undefined, m).then(() => { X.audio!.mic![1] = m; redraw(w); }, e => toast('Micro impossible à régler', errText(e), 'error'));
    return true;
  }
  if ('kbdsys' in d && X.region) { const [k, v] = (S.kbd || `${X.region.layout}:${X.region.variant}`).split(':'); void system(w, 'clavier', k, v); return true; }
  if ('bk' in d) {
    X.busy = 'bk'; redraw(w);
    const ici = !!S.backupDisk && !DRIVES.some(x => x.seg === S.backupDisk);
    backupNow(ici ? '' : S.backupDisk).then(
      async p => {
        X.pick = p;
        const size = (await fs().details(p.slice(0, -1)).catch(() => ({} as Record<string, { size: number }>)))[p.at(-1)!]?.size;
        toast(ici ? 'Sauvegarde faite sur cet ordinateur' : 'Sauvegarde terminée', `${ici ? `« ${S.backupDisk.replace(/^disque:/, '')} » n’est pas branché. ` : ''}${sansExt(p.at(-1)!)}${size ? ` (${bytes(size)})` : ''}. Cliquez pour l’afficher.`, 'notif', ['files', p.slice(0, -1)]);
      },
      e => toast('Sauvegarde impossible', errText(e), 'error')
    ).finally(() => { X.busy = ''; void relist(w); });
    return true;
  }
  if (d.rs && X.pick) { X.wrong = false; restore(w, d.rs); return true; }
  if (d.bkp) {
    if (d.bkp === 'off') { protect(w, null); return true; }
    X.encForm = d.bkp === 'form'; X.ask = ''; X.wrong = false; redraw(w);
    w.body.querySelector<HTMLInputElement>('[data-bkenc] input')?.focus();
    return true;
  }
  if ('bkdl' in d && X.pick) { downloadBackup(X.pick).catch(e => toast('Enregistrement impossible', errText(e), 'error')); return true; }
  if ('bkimp' in d) {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = '.zip,application/zip';
    i.onchange = () => { const f = i.files?.[0]; if (f) importBackup(f).then(p => { X.pick = p; if (!/^Sauvegarde /.test(p.at(-1)!)) toast('Archive ajoutée', 'Elle est dans le dossier « Sauvegardes ».'); void relist(w); }, e => toast('Archive refusée', errText(e), 'error')); };
    i.click();
    return true;
  }
  return false;
}

async function system(w: Win, kind: Kind, value: string, extra?: string): Promise<void> {
  X.busy = kind; redraw(w);
  try {
    await setSystemRegion(kind, value, extra);
    if (kind.startsWith('heure')) X.region = await getRegion();
    toast('Réglage enregistré', kind === 'heure' ? 'L’heure de l’ordinateur est changée.' : kind === 'heure-auto' ? undefined : kind === 'clavier' ? 'Il sera utilisé sur l’écran de connexion.' : 'Il s’appliquera partout à la prochaine ouverture de session.');
    if (X.region && kind === 'langue') X.region.lang = value;
    if (X.region && kind === 'fuseau') X.region.timezone = value;
  } catch (e) { toast('Réglage impossible', errText(e), 'error'); }
  X.busy = ''; redraw(w);
}

export function sysChange(w: Win, t: HTMLInputElement | HTMLSelectElement): boolean {
  const d = t.dataset, v = t.value;
  if (d.num) { (S as unknown as Record<string, number>)[d.num] = +v; saveS(); return true; }
  if ('audio' in d) {
    if (v) audioSelect(v).then(a => { X.audio = a; redraw(w); play('tick'); }, async e => { toast('Choix impossible', errText(e), 'error'); X.audio = await audioDevices(); redraw(w); });
    return true;
  }
  if ('mic' in d) { micSet(+v).then(() => { X.audio!.mic![0] = +v; redraw(w); }, e => toast('Micro impossible à régler', errText(e), 'error')); return true; }
  if ('kbd' in d) { const old = S.kbd; setKeyboard(v).then(() => { S.kbd = v; saveS(); redraw(w); }, e => { S.kbd = old; toast('Clavier impossible à changer', errText(e), 'error'); redraw(w); }); return true; }
  if ('lang' in d) { void system(w, 'langue', v); return true; }
  if ('tz' in d) { void system(w, 'fuseau', v); return true; }
  if ('bkdisk' in d) { S.backupDisk = v; saveS(); return true; }
  if ('bkevery' in d) { S.backupEvery = v as BackupEvery; saveS(); redraw(w); return true; }
  if ('bkpick' in d) { X.pick = v ? v.split('/') : null; X.ask = ''; X.wrong = false; redraw(w); return true; }
  return false;
}
