/** Fichiers ouverts récemment ; chaque espace a les siens (settings/espaces.ts). */
import { store } from '../core/store';
import { cleRecents } from '../settings/espaces';
import type { Path } from './tree';

export const getRecent = (): Path[] => { const v = store.get<Path[]>(cleRecents(), []); return Array.isArray(v) ? v : []; };
const sauf = (p: Path): Path[] => getRecent().filter(r => r.join('/') !== p.join('/'));
export const addRecent = (p: Path): void => { store.set(cleRecents(), [p, ...sauf(p)].slice(0, 6)); };
export const removeRecent = (p: Path): void => { store.set(cleRecents(), sauf(p)); };
