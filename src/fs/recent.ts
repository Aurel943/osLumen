import { store } from '../core/store';
import type { Path } from './tree';

let recent: Path[] = store.get<Path[]>('recent', []);

export const getRecent = (): Path[] => recent;
export function addRecent(p: Path): void {
  recent = [p, ...recent.filter(r => r.join('/') !== p.join('/'))].slice(0, 6);
  store.set('recent', recent);
}
export function resetRecent(): void { recent = []; }
