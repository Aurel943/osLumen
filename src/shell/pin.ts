/** Code de verrouillage : seule une empreinte salée (SHA-256) est enregistrée, jamais le code. */
import { store } from '../core/store';

interface Pin { salt: string; hash: string }
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

async function digest(salt: string, code: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + '\u0000' + code)));
}

export const hasPin = (): boolean => !!store.get<Pin | null>('pin', null);
export const pinSupported = (): boolean => typeof crypto !== 'undefined' && !!crypto.subtle;

export async function setPin(code: string): Promise<void> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
  store.set('pin', { salt, hash: await digest(salt, code) });
}
export function clearPin(): void { store.set('pin', null); }

export async function checkPin(code: string): Promise<boolean> {
  const p = store.get<Pin | null>('pin', null);
  return !p || (await digest(p.salt, code)) === p.hash;
}
