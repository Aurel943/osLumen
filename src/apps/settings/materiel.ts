/** Cartes du matériel : mode d'alimentation, santé des disques, micrologiciels. */
import { esc } from '../../core/dom';
import { S, Q, saveS } from '../../settings/state';
import { apply } from '../../settings/apply';
import { bytes } from '../../system/info';
import { lastInfo } from '../../system/live';
import { M, installerMicro, lireMateriel } from '../../system/materiel';
import { modeVoulu, type EtatDisque } from '../../system/regles';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { card, group, toggle } from './cartes';

export async function matLoad(w: Win): Promise<void> { await lireMateriel(); if (w.el.isConnected) w.refresh!(); }

const MODES: Record<string, string> = { 'power-saver': 'Économie', balanced: 'Équilibré', performance: 'Performances' };
export function powerSection(): string {
  if (!M.modes.length) return '';
  const cur = modeVoulu(Q.eco, S.perf, M.modes);
  const bride = cur === 'performance' && M.limite ? (M.limite === 'lap-detected' ? ' Bridé pour l’instant : l’ordinateur semble posé sur vos genoux.' : ' Bridé pour l’instant : l’ordinateur a trop chaud.') : '';
  return group('Mode d’alimentation',
    card('Mode', `Économie prolonge la batterie, Performances donne toute la puissance.${bride}`, `<div class="seg" role="group" aria-label="Mode d’alimentation">${M.modes.map(m => `<button data-pm="${m}" class="${m === cur ? 'on' : ''}" aria-pressed="${m === cur}">${MODES[m] ?? esc(m)}</button>`).join('')}</div>`, 'économiseur batterie autonomie puissance processeur vitesse ventilateur'),
    lastInfo()?.battery ? toggle('ecoAuto', S.ecoAuto, 'Économiseur automatique', 'Activé à 20 % de batterie, coupé dès que l’ordinateur est branché', 'autonomie') : '');
}

const ETATS: Record<EtatDisque, string> = { bon: 'Bon état', usure: 'À surveiller', danger: 'Panne proche', inconnu: 'État inconnu' };
const duree = (h: number) => (h < 48 ? `${h} h de marche` : h < 24 * 700 ? `${Math.round(h / 24)} jours de marche` : `${(h / 8766).toFixed(1).replace('.', ',')} ans de marche`);
export function disksSection(): string {
  return group('Santé des disques', ...M.disques.map(d => card(`${esc(d.nom)} (${bytes(d.taille)})`,
    esc([d.detail, d.temperature !== null ? `${d.temperature} °C` : '', d.heures !== null ? duree(d.heures) : ''].filter(Boolean).join(' · ')) + (d.etat === 'danger' ? '<br><b>Sauvegardez vos fichiers sur un autre disque sans attendre.</b>' : ''),
    d.etat === 'danger' ? '<span class="btns"><button class="pri" data-cat="donnees">Sauvegarder…</button></span>' : `<small class="etat ${d.etat}">${ETATS[d.etat]}</small>`, 'smart ssd panne usure')));
}

export function firmwareSection(): string {
  if (!M.micro) return '';
  return group('Matériel', ...(M.micro.length ? M.micro.map(m => card(`${esc(m.nom)}, version ${esc(m.nouvelle)}`,
    `${m.urgent ? 'Importante : corrige une faille ou un défaut grave. ' : ''}Installée : ${esc(m.actuelle)}.${m.resume ? ' ' + esc(m.resume) : ''}`,
    M.enCours === m.id ? '<small class="mut">Installation… Laissez l’ordinateur allumé.</small>' : `<span class="btns"><button data-fw="${esc(m.id)}" ${M.enCours ? 'disabled' : ''}>Installer</button></span>`, 'micrologiciel firmware bios uefi'))
    : [card('Micrologiciels', 'Carte mère, disques, station d’accueil : tout est à jour, ou leur fabricant ne publie pas ses mises à jour ici.', '', 'firmware bios uefi')]));
}

export function matClick(w: Win, t: HTMLElement): boolean {
  const d = t.dataset;
  if (d.pm) { Q.eco = d.pm === 'power-saver'; if (!Q.eco) { S.perf = d.pm === 'performance'; saveS(); } apply(); w.refresh!(); return true; }
  if (d.tg === 'ecoAuto') { S.ecoAuto = !S.ecoAuto; saveS(); w.refresh!(); return true; }
  const m = d.fw && M.micro?.find(x => x.id === d.fw);
  if (m) {
    ask(w.el, `Mettre à jour « ${m.nom} » ? Branchez l’ordinateur et ne l’éteignez pas pendant l’opération.`, null, () => { const p = installerMicro(m); w.refresh!(); void p.then(() => { if (w.el.isConnected) w.refresh!(); }); });
    return true;
  }
  return false;
}
