/**
 * Extinction de l'écran, veille automatique (session Lumen OS) et alertes de batterie (partout où elle est connue).
 * L'inactivité est mesurée dans toutes les applis ; une vidéo en cours empêche l'extinction et la veille.
 */
import { on } from '../core/bus';
import { inTauri } from '../core/env';
import { S, Q } from '../settings/state';
import { apply } from '../settings/apply';
import { toast, urgent } from '../shell/toast';
import { isLocked, lock, lockSecured } from '../shell/session';
import { depuis } from './enregistrement';
import { idleMs, isLive, isSession, power } from './controls';
import { lastInfo } from './live';
import { bytes } from './info';
import { batteryDue, energyDue, placeDue } from './regles';

async function call<T = void>(cmd: string): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd);
}

/** Extinction et veille réglables ici (session Lumen OS, hors mode essai pour la veille). */
export let energyHere = false;
/** `awake` : dernier réveil ou dernière vidéo ; `heard` : dernier son connu, qui ne retarde que la veille. */
let awake = Date.now(), heard = Date.now(), last = Date.now(), prev = 0, offDone = false, warned = false;

async function tick(live: boolean): Promise<void> {
  const now = Date.now();
  // Horloge qui saute : l'ordinateur sort de veille ; le compteur d'inactivité de l'écran, lui, n'a pas bougé.
  if (now - last > 75_000) awake = now;
  last = now;
  const raw = await idleMs(); if (raw === null) return;
  const idle = Math.min(raw, now - awake), b = lastInfo()?.battery, batt = !!b && !b.charging;
  if (idle < prev) offDone = warned = false;
  prev = idle;
  const media = [...document.querySelectorAll<HTMLMediaElement>('video,audio')].filter(m => !m.paused);
  if (depuis || media.some(m => m.tagName === 'VIDEO')) { awake = heard = now; return; }
  if (media.length) heard = now;
  const state = { screenOff: S.screenOff, sleepAfter: live ? 0 : batt ? S.sleepBatt : S.sleepAc, locked: isLocked(), playing: media.length > 0 };
  const d = { ...energyDue(Math.min(idle, now - heard), state), off: energyDue(idle, state).off };
  if (!d.off && !d.warn && !d.sleep) return;
  // Film ou appel dans une autre appli : Lumen OS ne voit pas l'image, mais le son en cours suffit à rester éveillé.
  if (await call<boolean>('audio_busy').catch(() => false)) {
    heard = now; d.warn = d.sleep = false;
    if (!isLocked() && !media.length) { awake = now; d.off = false; }
  }
  if (d.sleep) {
    awake = last = Date.now(); prev = 0;
    if (lockSecured() && !isLocked()) lock();
    await power('suspend').catch(e => toast('Mise en veille impossible', String((e as Error).message ?? e), 'error'));
    return;
  }
  if (d.warn && !warned && !isLocked()) { warned = true; urgent('Mise en veille dans une minute', 'Bougez la souris pour l’éviter.', null); }
  if (d.off && !offDone) { offDone = true; await call('screen_off').catch(() => { /* écran non pilotable (machine virtuelle) */ }); }
}

/** Prévient avant que le disque soit plein : plus rien ne pourrait alors être enregistré. */
function surveillerPlace(): void {
  let dit = 0;
  on('sys', i => {
    // Tant que l'écran est verrouillé, l'alerte passerait inaperçue.
    if (!i.diskTotal || i.diskFree === null || isLocked()) return;
    const r = placeDue(i.diskFree, i.diskTotal, dit);
    dit = r.dit;
    const reste = `Il reste ${bytes(i.diskFree)}.`;
    if (r.alert === 2) urgent('Disque plein', `${reste} Videz la corbeille ou supprimez de gros fichiers : vos documents ne pourront bientôt plus être enregistrés.`, 'error', ['settings', 'admin']);
    else if (r.alert) toast('Disque presque plein', `${reste} Cliquez pour voir ce qui prend de la place.`, 'notif', ['settings', 'admin']);
  });
}

export async function initEnergy(): Promise<void> {
  if (inTauri()) surveillerPlace();
  let done = 100;
  on('sys', i => {
    if (!i.battery) return;
    const r = batteryDue(i.battery.level, i.battery.charging, done);
    done = r.done;
    if (!r.alert || !S.battAlert) return;
    if (r.alert === 10) urgent('Batterie très faible', `Il reste ${i.battery.level} % : branchez l’ordinateur et enregistrez votre travail.`, 'alarm');
    const eco = Q.eco || (energyHere && S.ecoAuto);
    if (r.alert !== 10) urgent('Batterie faible', `Il reste ${i.battery.level} %.${eco ? ' L’économiseur est activé.' : ' Cliquez pour activer l’économiseur.'}`, 'notif', eco ? undefined : () => { Q.eco = true; apply(); });
  });
  if (!inTauri() || !(await isSession())) return;
  energyHere = true;
  const live = await isLive();
  setInterval(() => void tick(live), 15_000);
}
