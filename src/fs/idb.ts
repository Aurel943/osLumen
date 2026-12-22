/** Rangement des fichiers du site dans IndexedDB : l'arbre (petit) d'un côté, les contenus de l'autre. */
import type { DirNode } from './tree';

export type Data = string | Uint8Array;
export interface FsStore {
  load(): Promise<DirNode | null>;
  save(root: DirNode): Promise<void>;
  get(id: string): Promise<Data | undefined>;
  put(id: string, data: Data): Promise<void>;
  del(ids: string[]): Promise<void>;
  keys(): Promise<string[]>;
}

let n = 0;
/** Identifiant de contenu : commence par la date (base 36), pour reconnaître les contenus récents. */
export const newId = (): string => `${Date.now().toString(36)}-${(n++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const done = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });

export async function openIdb(name = 'lumen'): Promise<FsStore> {
  const req = indexedDB.open(name, 1);
  req.onupgradeneeded = () => { req.result.createObjectStore('arbre'); req.result.createObjectStore('contenus'); };
  const db = await done(req);
  // Le navigateur ne doit pas effacer ces fichiers quand il manque de place.
  navigator.storage?.persist?.().catch(() => { /* refusé : sans conséquence */ });
  /** Écriture : terminée quand la transaction l'est (un disque plein n'apparaît qu'à ce moment-là). */
  const write = (s: string, f: (o: IDBObjectStore) => void): Promise<void> => new Promise((ok, ko) => {
    const t = db.transaction(s, 'readwrite');
    t.oncomplete = () => ok(); t.onerror = t.onabort = () => ko(t.error);
    f(t.objectStore(s));
  });
  const read = (s: string) => db.transaction(s).objectStore(s);
  return {
    load: async () => (await done(read('arbre').get('racine'))) ?? null,
    save: root => write('arbre', o => { o.put(root, 'racine'); }),
    get: id => done(read('contenus').get(id)),
    put: (id, data) => write('contenus', o => { o.put(data, id); }),
    del: ids => (ids.length ? write('contenus', o => { ids.forEach(i => o.delete(i)); }) : Promise.resolve()),
    keys: async () => (await done(read('contenus').getAllKeys())).map(String)
  };
}
