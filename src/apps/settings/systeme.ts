/** Paramètres du son, de l'alimentation, du clavier, de la langue et de la sauvegarde. */
import { esc } from '../../core/dom';
import { inTauri } from '../../core/env';
import { S, loadSettings, saveS } from '../../settings/state';
import { apply } from '../../settings/apply';
import { fs, type Path } from '../../fs';
import { bytes } from '../../system/info';
import type { Win } from '../../wm/wm';
import { openApp } from '../../wm/wm';
import { toast } from '../../shell/toast';
import { play } from '../../shell/sound';
import { emit } from '../../core/bus';
import { audioDevices, audioSelect, errText, isSession, micSet, type Audio } from '../../system/controls';
import { KEYBOARDS, getRegion, langName, setKeyboard, setSystemRegion, type Region } from '../../system/region';
import { DRIVES } from '../../system/drives';
import { lastInfo } from '../../system/live';
import { backupNow, downloadBackup, importBackup, lastAuto, listBackups, restoreFiles, restoreSettings, restoredText, type Backup } from '../../system/backup';
import type { BackupEvery } from '../../system/regles';
import { card, group, minutes, select, toggle } from './cartes';

const X: { audio: Audio | null; region: Region | null; session: boolean; busy: string; list: Backup[]; pick: Path | null } =
  { audio: null, region: null, session: false, busy: '', list: [], pick: null };

export async function sysLoad(w: Win): Promise<void> {
  const [a, g, s, l] = await Promise.all([audioDevices(), getRegion(), isSession(), listBackups().catch(() => [])]);
  Object.assign(X, { audio: a, region: g, session: s, list: l });
  if (w.el.isConnected) w.refresh!();
}

/** Noms d'appareils audio, donnés en anglais par le système. */
export const audioName = (n: string): string => n.replace(/Built-in Audio/i, 'Son intégré').replace(/Digital Stereo \(HDMI( \d)?\)( Output)?/i, 'HDMI$1').replace(/(Analog|Digital) Stereo( Output| Input)?/i, '').replace(/Digital Microphone/i, 'micro intégré').replace(/Controller/i, '').replace(/\s+/g, ' ').trim() || n;

export function soundSection(): string {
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
    card('Veille, sur secteur', 'L’ordinateur s’endort et se verrouille ; jamais pendant qu’un son est joué', select('num="sleepAc"', 'Veille sur secteur', minutes([0, 15, 30, 60, 120, 300]), String(S.sleepAc)), 'mise en veille suspendre'),
    b ? card('Veille, sur batterie', 'Plus court pour garder de l’autonomie', select('num="sleepBatt"', 'Veille sur batterie', minutes([0, 5, 10, 15, 20, 30, 60]), String(S.sleepBatt)), 'mise en veille suspendre') : '') + batt;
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
      card('Fuseau horaire', 'Pris en compte à la prochaine ouverture de session', wait('fuseau') || select('tz', 'Fuseau horaire', zones.map(z => [z, z.replace(/_/g, ' ')]), g.timezone), 'heure horloge')) : '');
}

export function backupSection(): string {
  const app = fs().kind === 'tauri', a = lastAuto(), pick = X.pick && X.list.find(b => b.path.join('/') === X.pick!.join('/'));
  const disks: [string, string][] = [['', 'Cet ordinateur'], ...DRIVES.filter(d => d.seg).map((d): [string, string] => [d.seg!, d.name])];
  if (S.backupDisk && !disks.some(([s]) => s === S.backupDisk)) disks.push([S.backupDisk, `${S.backupDisk.replace(/^disque:/, '')} (débranché)`]);
  const when = (t: number) => new Date(t).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const where = app ? card('Emplacement', 'Sur une clé USB ou un disque externe, vos fichiers survivent à une panne de l’ordinateur. Dossier « Sauvegardes ».', select('bkdisk', 'Emplacement des sauvegardes', disks, S.backupDisk), 'clé usb disque externe') : '';
  return group('Sauvegarde',
    card('Sauvegarder maintenant', 'Bureau, Documents, Images, Musique et réglages, dans une archive .zip', `<span class="btns"><button class="pri" data-bk ${X.busy ? 'disabled' : ''}>${X.busy === 'bk' ? 'Sauvegarde…' : 'Sauvegarder'}</button></span>`, 'archive copie'),
    where,
    app ? card('Sauvegarde automatique', S.backupEvery === 'off' ? 'Les 3 dernières sont gardées, les plus anciennes sont effacées' : `Les 3 dernières sont gardées, les plus anciennes sont effacées. ${a.last ? `Dernière : ${when(a.last)}.` : 'Première dans quelques minutes.'}`, select('bkevery', 'Sauvegarde automatique', [['off', 'Jamais'], ['day', 'Chaque jour'], ['week', 'Chaque semaine']], S.backupEvery)) : '')
    + group('Restauration', X.list.length
      ? card('Choisir une sauvegarde', 'Aucun fichier actuel n’est remplacé : s’il a changé depuis, l’ancienne version est remise à côté, avec « (sauvegarde) »', select('bkpick', 'Sauvegarde à restaurer', [['', 'Choisir…'], ...X.list.slice(0, 40).map((b): [string, string] => [b.path.join('/'), b.name + (b.on ? ` (${b.on})` : '')])], pick ? pick.path.join('/') : ''), 'récupérer fichiers perdus')
      : card('Aucune sauvegarde pour l’instant', app ? 'Celles d’un disque externe apparaissent quand il est branché.' : ''),
      pick ? card(`« ${esc(pick.name)} »`, '', X.busy === 'rs' ? '<small class="mut">Restauration…</small>' : `<span class="btns"><button data-rs="files">Fichiers</button><button data-rs="set">Réglages</button><button class="pri" data-rs="all">Tout restaurer</button></span>`) : '',
      app ? '' : card('Sur cet appareil', 'Les fichiers du site restent dans ce navigateur : enregistrez une sauvegarde ailleurs pour les garder', `<span class="btns"><button data-bkimp>Ouvrir une archive…</button>${pick ? '<button data-bkdl>Enregistrer sur l’appareil</button>' : ''}</span>`, 'télécharger exporter importer'));
}

const redraw = (w: Win) => { if (w.el.isConnected) w.refresh!(); };
async function relist(w: Win): Promise<void> { X.list = await listBackups().catch(() => X.list); redraw(w); }

export function sysClick(w: Win, t: HTMLElement): boolean {
  const d = t.dataset;
  if ('sontest' in d) { play('notif'); return true; }
  if ('micoff' in d && X.audio?.mic) {
    const m = !X.audio.mic[1];
    micSet(undefined, m).then(() => { X.audio!.mic![1] = m; redraw(w); }, e => toast('Micro impossible à régler', errText(e), 'error'));
    return true;
  }
  if ('kbdsys' in d && X.region) { const [k, v] = (S.kbd || `${X.region.layout}:${X.region.variant}`).split(':'); void system(w, 'clavier', k, v); return true; }
  if ('bk' in d) {
    X.busy = 'bk'; redraw(w);
    backupNow(S.backupDisk && DRIVES.some(x => x.seg === S.backupDisk) ? S.backupDisk : '').then(
      async p => {
        X.pick = p;
        const size = (await fs().details(p.slice(0, -1)).catch(() => ({} as Record<string, { size: number }>)))[p.at(-1)!]?.size;
        toast('Sauvegarde terminée', `${p.at(-1)!.replace(/\.zip$/, '')}${size ? ` (${bytes(size)})` : ''}. Cliquez pour l’afficher.`, 'notif', () => openApp('files', p.slice(0, -1)));
      },
      e => toast('Sauvegarde impossible', errText(e), 'error')
    ).finally(() => { X.busy = ''; void relist(w); });
    return true;
  }
  if (d.rs && X.pick) {
    const p = X.pick, files = d.rs !== 'set', set = d.rs !== 'files';
    X.busy = 'rs'; redraw(w);
    (async () => {
      let txt = '';
      if (files) txt = restoredText(await restoreFiles(p));
      if (set) { await restoreSettings(p); loadSettings(); apply(); emit('events'); }
      toast(files ? 'Restauration terminée' : 'Réglages restaurés', txt || undefined);
    })().catch(e => toast('Restauration impossible', errText(e), 'error')).finally(() => { X.busy = ''; redraw(w); });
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

async function system(w: Win, kind: 'langue' | 'fuseau' | 'clavier', value: string, extra?: string): Promise<void> {
  X.busy = kind; redraw(w);
  try {
    await setSystemRegion(kind, value, extra);
    toast('Réglage enregistré', kind === 'clavier' ? 'Il sera utilisé sur l’écran de connexion.' : 'Il s’appliquera partout à la prochaine ouverture de session.');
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
  if ('bkpick' in d) { X.pick = v ? v.split('/') : null; redraw(w); return true; }
  return false;
}
