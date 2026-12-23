/** Matériel (session Lumen OS) : modes d'alimentation, santé des disques, micrologiciels. */
import { on } from '../core/bus';
import { inTauri } from '../core/env';
import { store } from '../core/store';
import { S, Q } from '../settings/state';
import { apply } from '../settings/apply';
import { toast, urgent } from '../shell/toast';
import { openApp } from '../wm/wm';
import { errText, isLive, isSession } from './controls';
import { alerteDisques, ecoDue, modeVoulu, type EtatDisque, type ModeEnergie } from './regles';

export interface Disque { id: string; nom: string; taille: number; etat: EtatDisque; detail: string; temperature: number | null; heures: number | null }
export interface Micrologiciel { id: string; nom: string; actuelle: string; nouvelle: string; resume: string; urgent: boolean; redemarrage: boolean }

export const M: { modes: ModeEnergie[]; limite: string; disques: Disque[]; micro: Micrologiciel[] | null; enCours: string } = { modes: [], limite: '', disques: [], micro: null, enCours: '' };

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}
interface Energie { modes: ModeEnergie[]; actuel: ModeEnergie; limite: string }
const lire = async (): Promise<Energie | null> => { const e = await call<Energie | null>('energie_get').catch(() => null); if (e) { M.modes = e.modes; M.limite = e.limite; } return e; };

let pose = '';
/** L'ordinateur suit l'économiseur et le mode choisi. */
export async function syncEnergie(): Promise<void> {
  if (!pose) return;
  const m = modeVoulu(Q.eco, S.perf, M.modes);
  if (m === pose) return;
  pose = m;
  await call('energie_set', { mode: m }).catch(e => toast('Mode d’alimentation non changé', errText(e), 'error'));
}

export async function lireMateriel(): Promise<void> {
  if (!inTauri() || !(await isSession())) return;
  const [, d, f] = await Promise.all([lire(), call<Disque[]>('disques_sante').catch(() => []), call<Micrologiciel[] | null>('micrologiciels').catch(() => null)]);
  M.disques = d; M.micro = f;
}

export async function installerMicro(m: Micrologiciel): Promise<void> {
  M.enCours = m.id;
  try {
    await call('micrologiciel_maj', { id: m.id });
    toast('Micrologiciel prêt', m.redemarrage ? 'Il s’installera au prochain redémarrage : laissez alors l’ordinateur branché et ne l’éteignez pas.' : `${m.nom} est à jour.`);
  } catch (e) { toast('Micrologiciel non mis à jour', errText(e), 'error'); }
  M.enCours = '';
  M.micro = await call<Micrologiciel[] | null>('micrologiciels').catch(() => M.micro);
}

/** Prévient d'une panne de disque avant qu'elle n'arrive, et d'un micrologiciel à installer. */
async function surveiller(): Promise<void> {
  await lireMateriel();
  const vu = store.get<Record<string, number>>('disques', {}), l = alerteDisques(M.disques, vu, Date.now());
  for (const d of l) {
    vu[d.id] = Date.now();
    if (d.etat === 'danger') urgent('Un disque va bientôt tomber en panne', `${d.nom} : ${d.detail.toLowerCase()}. Sauvegardez vos fichiers dès maintenant, sur une clé USB ou un autre disque. Cliquez ici.`, 'alarm', () => openApp('settings', 'donnees'));
    else toast('Un disque montre des signes d’usure', `${d.nom} : ${d.detail}. Gardez une sauvegarde à jour.`, 'notif', () => openApp('settings', 'systeme'));
  }
  if (l.length) store.set('disques', vu);
  const n = M.micro?.map(m => m.id + m.nouvelle).sort().join() ?? '';
  if (n && n !== store.get('micro', '')) {
    store.set('micro', n);
    toast('Mise à jour du matériel disponible', `${M.micro!.map(m => m.nom).join(', ')}. Cliquez pour la voir.`, 'notif', () => openApp('settings', 'maj'));
  }
}

export async function initMateriel(): Promise<void> {
  if (!inTauri() || !(await isSession())) return;
  const e = await lire();
  if (e) { pose = e.actuel; Q.eco = e.actuel === 'power-saver'; apply(); }
  let seul = false, refuse = false;
  on('sys', i => {
    if (!i.battery) return;
    // Coupé à la main après une activation automatique : pas de nouvel essai avant la prochaine charge.
    if (seul && !Q.eco) { seul = false; refuse = true; }
    if (i.battery.charging) refuse = false;
    const r = ecoDue(i.battery.level, i.battery.charging, Q.eco, seul, S.ecoAuto && !refuse);
    if (r === null) return;
    Q.eco = seul = r; apply();
  });
  if (await isLive()) return;
  setTimeout(() => void surveiller(), 2 * 60_000);
  setInterval(() => void surveiller(), 6 * 3_600_000);
}
