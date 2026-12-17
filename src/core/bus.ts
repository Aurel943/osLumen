import type { SysInfo } from '../system/info';

/** Bus d'événements minimal entre modules, pour éviter les imports circulaires. */
export interface Events {
  /** Nouvelle mesure des infos système (toutes les 2 s). */
  'sys': [SysInfo];
  /** Le système de fichiers a changé et vient d'être enregistré. */
  'fs:changed': [];
  /** Les fenêtres ont changé (ouverture, focus, réduction, fermeture). */
  'wm:change': [];
  /** Une appli va s'ouvrir : les panneaux du shell se ferment. */
  'wm:opening': [];
  /** Une notification vient d'être ajoutée. */
  'notif': [];
  /** L'état des mises à jour a changé (recherche, installation). */
  'updates': [];
  /** Les fenêtres des autres applis ont changé (session Lumen OS sur Linux). */
  'ext:change': [];
}
type Any = (...a: never[]) => void;
const L = new Map<keyof Events, Any[]>();

export function on<K extends keyof Events>(ev: K, f: (...a: Events[K]) => void): void {
  const fs = L.get(ev) ?? [];
  fs.push(f as Any);
  L.set(ev, fs);
}
export function emit<K extends keyof Events>(ev: K, ...a: Events[K]): void {
  L.get(ev)?.forEach(f => (f as (...x: Events[K]) => void)(...a));
}
