/** Carte « Programmes .exe » de Paramètres › Système. */
import { esc } from '../../core/dom';
import type { ExeSupport } from '../../system/controls';
import { E, TAILLE_EXE, changerExe } from '../../system/exe';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { card, group } from './cartes';

const MOTS = 'désinstaller windows wine arm traduction ajouter';
export function exeSection(e: ExeSupport | null): string {
  if (!e || e.native) return '';
  const b = (a: string, t: string) => `<button data-exe="${a}" ${E.enCours ? 'disabled' : ''}>${t}</button>`;
  const attente = E.enCours && `<small class="mut">${E.enCours === 'installer' ? 'Installation… Quelques minutes.' : 'Retrait…'}</small>`;
  if (!e.available) return group('Programmes .exe', e.installable
    ? card('Programmes .exe', `Pas encore ajoutés. Sur ce processeur ARM, ils doivent être traduits : la plupart des applis courantes marchent, plus lentement ; les jeux 3D, rarement. ${TAILLE_EXE}.`, attente || `<span class="btns">${b('installer', 'Ajouter')}</span>`, MOTS)
    : card('Programmes .exe', esc(e.reason ?? ''), '', MOTS));
  return group('Programmes .exe',
    card('Programmes .exe', `Double-cliquez sur un fichier .exe ou .msi dans Fichiers pour l’installer ou le lancer ; il apparaît ensuite dans le menu Démarrer. La plupart des programmes fonctionnent, pas tous.${e.translated ? ' Ils sont traduits pour ce processeur ARM, donc plus lents ; prenez de préférence la version 64 bits (x64).' : ''}`,
      `<span class="btns">${b('winecfg', 'Réglages')}${b('uninstaller', 'Désinstaller…')}</span>`, MOTS),
    e.translated ? card('Retirer la prise en charge', 'Libère environ 3 Go. Vos programmes restent dans votre dossier personnel, mais ne s’ouvriront plus.', attente || `<span class="btns">${b('retirer', 'Retirer')}</span>`, MOTS) : '');
}

export function exeClick(w: Win, a: 'installer' | 'retirer', relire: () => unknown): void {
  ask(w.el, a === 'installer' ? `Ajouter les programmes .exe ? ${TAILLE_EXE}.` : 'Retirer la prise en charge des programmes .exe ? Fermez d’abord ceux qui sont ouverts.', null, () => {
    const p = changerExe(a === 'installer');
    w.refresh!();
    void p.then(() => { if (w.el.isConnected) void relire(); });
  });
}
