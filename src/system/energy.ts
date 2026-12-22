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
import { idleMs, isLive, isSession, power } from './controls';
import { lastInfo } from './live';
import { batteryDue, energyDue } from './regles';

async function call(cmd: string): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke(cmd);
}

/** Extinction et veille réglables ici (session Lumen OS, hors mode essai pour la veille). */
export let energyHere = false;
let awake = Date.now(), last = Date.now(), prev = 0, offDone = false, warned = false;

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
  if (media.some(m => m.tagName === 'VIDEO')) return;
  const d = energyDue(idle, { screenOff: S.screenOff, sleepAfter: live ? 0 : batt ? S.sleepBatt : S.sleepAc, locked: isLocked(), playing: media.length > 0 });
  if (d.sleep) {
    awake = last = Date.now(); prev = 0;
    if (lockSecured() && !isLocked()) lock();
    await power('suspend').catch(e => toast('Mise en veille impossible', String((e as Error).message ?? e), 'error'));
    return;
  }
  if (d.warn && !warned && !isLocked()) { warned = true; urgent('Mise en veille dans une minute', 'Bougez la souris pour l’éviter.', null); }
  if (d.off && !offDone) { offDone = true; await call('screen_off').catch(() => { /* écran non pilotable (machine virtuelle) */ }); }
}

export async function initEnergy(): Promise<void> {
  let done = 100;
  on('sys', i => {
    if (!i.battery) return;
    const r = batteryDue(i.battery.level, i.battery.charging, done);
    done = r.done;
    if (!r.alert || !S.battAlert) return;
    if (r.alert === 10) urgent('Batterie très faible', `Il reste ${i.battery.level} % : branchez l’ordinateur et enregistrez votre travail.`, 'alarm');
    else urgent('Batterie faible', `Il reste ${i.battery.level} %.${Q.eco ? '' : ' Cliquez pour activer l’économiseur.'}`, 'notif', Q.eco ? undefined : () => { Q.eco = true; apply(); });
  });
  if (!inTauri() || !(await isSession())) return;
  energyHere = true;
  const live = await isLive();
  setInterval(() => void tick(live), 15_000);
}
