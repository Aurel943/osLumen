/**
 * Fenêtres natives du Navigateur (appli de bureau) : ouvertes par Rust, suivies ici pour la barre des tâches
 * et les téléchargements. Rien dans un navigateur, où le Navigateur ouvre des onglets.
 */
import { emit } from '../core/bus';
import { inTauri } from '../core/env';
import { S } from '../settings/state';
import { adresse } from '../web/moteurs';
import { toast } from '../shell/toast';
import { openApp } from '../wm/wm';

export interface WebWin { label: string; title: string; active: boolean }

/** Fenêtres du Navigateur, dans l'ordre d'ouverture. */
export const WEB: WebWin[] = [];
let derniere = '';
export const lastWeb = (): string => derniere;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/** Ouvre une fenêtre du Navigateur : adresse ou texte à chercher, sinon la page Nouvel onglet. */
export function openWeb(texte?: string, prive = false): void {
  const url = texte?.trim() ? adresse(texte, S.search) : null;
  invoke('web_open', { url, moteur: S.search, accent: S.accent, theme: S.theme, prive })
    .catch(e => toast('Navigateur', 'La fenêtre n’a pas pu s’ouvrir : ' + String(e), 'error'));
}

export function webAction(w: WebWin, action: 'show' | 'minimize' | 'close'): void {
  if (action === 'show') derniere = w.label;
  invoke('web_window', { label: w.label, action }).catch(() => { /* déjà fermée */ });
}

export async function initWebWindows(): Promise<void> {
  if (!inTauri()) return;
  const { listen } = await import('@tauri-apps/api/event');
  const trouver = (label: string) => WEB.find(w => w.label === label);
  await listen<{ label: string; title: string }>('web:fenetre', e => {
    const { label, title } = e.payload, w = trouver(label);
    if (w) w.title = title; else { WEB.push({ label, title, active: true }); derniere = label; }
    emit('ext:change');
  });
  await listen<{ label: string; focus: boolean }>('web:focus', e => {
    const w = trouver(e.payload.label); if (!w) return;
    w.active = e.payload.focus; if (w.active) derniere = w.label;
    emit('ext:change');
  });
  await listen<string>('web:fermee', e => {
    const i = WEB.findIndex(w => w.label === e.payload); if (i < 0) return;
    WEB.splice(i, 1); emit('ext:change');
  });
  await listen<{ nom: string; chemin: string; ok: boolean; dossier: string[] | null }>('web:telecharge', e => {
    const d = e.payload, dossier = d.dossier;
    if (d.ok) toast('Téléchargement terminé', `${d.nom || 'Le fichier'} est dans le dossier ${dossier?.at(-1) ?? 'Téléchargements'}.${dossier ? ' Cliquez pour l’afficher.' : ''}`, 'notif', dossier ? () => openApp('files', dossier) : undefined);
    else toast('Téléchargement interrompu', d.nom || '', 'error');
  });
}
