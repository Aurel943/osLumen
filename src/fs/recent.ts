import { store } from '../core/store';
import type { Path } from './tree';

/** Lu au premier usage : le stockage (localStorage ou fichier de config) est prêt à ce moment-là. */
let recent: Path[] | null = null;
const cur = (): Path[] => (recent ??= store.get<Path[]>('recent', []));

export const getRecent = (): Path[] => cur();
export function addRecent(p: Path): void {
  recent = [p, ...cur().filter(r => r.join('/') !== p.join('/'))].slice(0, 6);
  store.set('recent', recent);
}
export function removeRecent(p: Path): void { recent = cur().filter(r => r.join('/') !== p.join('/')); store.set('recent', recent); }
export function resetRecent(): void { recent = []; }
