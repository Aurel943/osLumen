/** Applications installées sur l'ordinateur (appli de bureau seulement ; liste vide dans un navigateur). */
import { inTauri } from '../core/env';
import { esc } from '../core/dom';
import { emit } from '../core/bus';

export interface Installed {
  /** Nom fixe de l'appli (son fichier .desktop) : ce que gardent la barre et le bureau. */
  cle: string;
  name: string;
  /** Nom que l'appli dit donner à ses fenêtres, ou vide. */
  wm: string;
  /** Programme lancé, ou vide. */
  prog: string;
  /** Porte le même nom qu'une autre appli : absente du menu. */
  double: boolean;
  /** Peut s'ouvrir en fenêtre protégée. */
  protegeable?: boolean;
}

let toutes: Installed[] = [], sig = '', at = 0, enCours: Promise<void> | null = null;
/** Icône de chaque appli demandée ; vide tant qu'on l'attend, ou si l'appli n'en a pas. */
const icones = new Map<string, string>();

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

function relire(): Promise<void> {
  return enCours ??= invoke<Installed[]>('list_apps').then(l => {
    at = Date.now();
    const s = JSON.stringify(l);
    if (s === sig) return;
    sig = s; toutes = l; emit('applis');
  }, () => { /* on garde la liste d'avant */ }).finally(() => { enCours = null; });
}

/** Applis à montrer dans le menu Démarrer. */
export async function installedApps(): Promise<Installed[]> {
  if (!inTauri()) return [];
  if (Date.now() - at > 60_000) await relire();
  return toutes.filter(a => !a.double);
}
/** Une appli vient d'être installée ou retirée : la liste, la barre et le bureau se mettent à jour. */
export function forgetInstalled(): void {
  at = 0; if (!inTauri()) return;
  for (const [c, i] of icones) if (!i) icones.delete(c);
  void relire();
}

export const appliInstallee = (cle: string): Installed | undefined => toutes.find(a => a.cle === cle);
export const launchInstalled = (cle: string): Promise<void> => invoke('launch_app', { cle });

let voulues: string[] = [];
/** Icône d'une appli installée. Pas encore lue : vide, puis l'événement « applis » prévient quand elle est là. */
export function iconeInstallee(cle: string): string {
  const i = icones.get(cle);
  if (i !== undefined || !inTauri()) return i ?? '';
  icones.set(cle, '');
  // Toutes les icônes demandées par un même affichage arrivent en une fois.
  if (!voulues.length) setTimeout(() => {
    const cles = voulues; voulues = [];
    invoke<Record<string, string>>('app_icons', { cles }).then(r => {
      const l = Object.entries(r); if (!l.length) return;
      l.forEach(([c, u]) => icones.set(c, u)); emit('applis');
    }, () => { cles.forEach(c => icones.delete(c)); });
  });
  voulues.push(cle);
  return '';
}

const net = (s: string): string => s.trim().toLowerCase().replace(/\.exe$/, '');
/** Fenêtres dont le nom ne dit pas l'appli : boîtes de dialogue et accueil de LibreOffice. */
const ALIAS: Record<string, string> = { soffice: 'libreoffice-startcenter' };
/**
 * Appli à laquelle appartient une fenêtre, d'après le nom que celle-ci donne au système (WM_CLASS). Du plus sûr au
 * moins sûr ; quand plusieurs applis conviennent autant, celle que `prefere` désigne, et sinon aucune plutôt qu'une fausse.
 */
export function trouverAppli(classe: string, l: Installed[], prefere: (cle: string) => boolean = () => false): Installed | null {
  const n = net(classe), c = ALIAS[n] ?? n; if (!c) return null;
  const essais: ((a: Installed) => boolean)[] = [
    a => net(a.wm) === c,
    a => a.cle.toLowerCase() === c,
    a => !a.wm && a.prog === c,
    a => a.cle.toLowerCase().split('.').at(-1) === c,
  ];
  for (const f of essais) {
    const v = l.filter(f), p = v.filter(a => prefere(a.cle)), menu = v.filter(a => !a.double);
    const r = v.length === 1 ? v[0] : p.length === 1 ? p[0] : menu.length === 1 ? menu[0] : null;
    if (r) return r;
  }
  return null;
}
/** Appli d'une fenêtre, parmi celles de l'ordinateur. */
export const appliDeClasse = (classe: string, prefere?: (cle: string) => boolean): Installed | null => trouverAppli(classe, toutes, prefere);

/** Tuile d'icône générique : initiale du nom, couleur tirée du nom. */
export function letterIco(name: string, s: number): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const ch = esc((name.trim()[0] || '?').toUpperCase());
  return `<span class="ico" style="--c:hsl(${h % 360} 45% 48%);width:${s}px;height:${s}px"><svg viewBox="0 0 24 24"><text x="12" y="18.2" text-anchor="middle" font-size="17" font-weight="700" fill="#fff" stroke="none">${ch}</text></svg></span>`;
}
