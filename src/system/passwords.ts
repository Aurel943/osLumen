/**
 * Mots de passe : le coffre chiffré de Lumen OS (commandes vault_*, voir src-tauri/src/coffre.rs).
 * Sur le site, une démo en mémoire : rien n'est chiffré ni gardé, et rien ne doit y être saisi.
 */
import { emit } from '../core/bus';
import { inTauri } from '../core/env';

export interface VaultStatus { exists: boolean; open: boolean; account: boolean; count: number }
export interface VaultItem { id: string; site: string; user: string; note: string; t: number; reused: boolean; weak: boolean }
export interface VaultEntry { id: string; site: string; user: string; password: string; note: string }

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

const LETTERS = 'abcdefghijkmnpqrstuvwxyz', SETS = [LETTERS, LETTERS.toUpperCase().replace('O', ''), '23456789', '-_!?*+'];
/** Mot de passe au hasard : lettres sans confusion possible, chiffres et signes, au moins un de chaque. */
export function generate(length = 20): string {
  const all = SETS.join(''), max = 256 - (256 % all.length);
  for (;;) {
    const out = [...crypto.getRandomValues(new Uint8Array(length * 4))].filter(b => b < max).slice(0, length).map(b => all[b % all.length]).join('');
    if (out.length === length && SETS.every(s => [...s].some(c => out.includes(c)))) return out;
  }
}

/** « https://www.exemple.fr/connexion » → « exemple.fr » ; null si ce n'est pas un site. */
export function siteOf(s: string): string | null {
  const t = s.trim();
  if (!t) return null;
  try {
    const u = new URL(t.includes('://') ? t : `https://${t}`);
    return /^https?:$/.test(u.protocol) && u.host ? u.host.replace(/^www\./, '').replace(/\.$/, '') : null;
  } catch { return null; }
}

// ---------- Démo du site ----------
let open = true;
let demo: (VaultEntry & { t: number })[] = [
  { id: '1', site: 'exemple.fr', user: 'demo@exemple.fr', password: 'Tournesol-Bleu-42', note: '', t: Date.now() - 86_400_000 * 3 },
  { id: '2', site: 'boutique.example', user: 'demo', password: 'soleil', note: 'Compte d’essai', t: Date.now() - 86_400_000 * 40 },
  { id: '3', site: 'forum.example', user: 'demo', password: 'soleil', note: '', t: Date.now() - 86_400_000 * 90 }
];
const view = (e: (typeof demo)[number]): VaultItem => ({ id: e.id, site: e.site, user: e.user, note: e.note, t: e.t, weak: e.password.length < 10, reused: demo.some(x => x.site !== e.site && x.password === e.password) });

export const vault = {
  status: (): Promise<VaultStatus> => (inTauri() ? call('vault_status') : Promise.resolve({ exists: true, open, account: false, count: demo.length })),
  create: (password: string): Promise<void> => (inTauri() ? call('vault_create', { password }) : Promise.resolve()),
  async open(password: string): Promise<void> { if (inTauri()) await call('vault_open', { password }); else { open = true; emit('vault'); } },
  async close(): Promise<void> { if (inTauri()) await call('vault_close'); else { open = false; emit('vault'); } },
  list: (): Promise<VaultItem[]> => (inTauri() ? call('vault_list') : Promise.resolve(demo.map(view))),
  reveal: (id: string): Promise<string> => (inTauri() ? call('vault_reveal', { id }) : Promise.resolve(demo.find(e => e.id === id)?.password ?? '')),
  async save(entry: VaultEntry): Promise<void> {
    if (inTauri()) { await call('vault_save', { entry }); return; }
    const site = siteOf(entry.site);
    if (!site) throw new Error('adresse du site non reconnue');
    const e = { ...entry, site, t: Date.now() }, i = demo.findIndex(x => (entry.id ? x.id === entry.id : x.site === site && x.user === entry.user));
    if (i >= 0) demo[i] = { ...e, id: demo[i].id }; else demo.push({ ...e, id: String(Date.now()) });
    emit('vault');
  },
  async remove(ids: string[]): Promise<void> { if (inTauri()) await call('vault_remove', { ids }); else { demo = demo.filter(e => !ids.includes(e.id)); emit('vault'); } },
  import: (csv: string): Promise<number> => (inTauri() ? call('vault_import', { csv }) : Promise.reject(new Error('indisponible sur le site de démonstration'))),
  export: (): Promise<string> => (inTauri() ? call('vault_export') : Promise.reject(new Error('indisponible sur le site de démonstration')))
};

/** Appli : le Navigateur ou le verrouillage de l'écran ont changé le coffre. */
export async function initVault(openPasswords: () => void): Promise<void> {
  if (!inTauri()) return;
  const { listen } = await import('@tauri-apps/api/event');
  await listen('coffre', () => emit('vault'));
  await listen<string>('web:appli', e => { if (e.payload === 'passwords') openPasswords(); });
}
