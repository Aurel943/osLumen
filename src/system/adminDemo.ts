/** Démo du site pour Paramètres › Administration : un ordinateur imaginaire, gardé en mémoire. */
import type { AdminAction, AdminInfo, LogEntry, Service, Storage } from './admin';
import { S } from '../settings/state';

const GO = 1024 ** 3, MO = 1024 ** 2;
let rules = ['22/tcp'];
const info: AdminInfo = { accounts: [{ login: 'demo', name: '', admin: true, me: true, online: true }, { login: 'zoe', name: 'Zoé', admin: false, me: false, online: false }], autologin: 'demo', hostname: 'lumen-demo', firewall: true };
const services: Service[] = [{ unit: 'cups.service', description: '', failed: true }, ...['NetworkManager', 'bluetooth', 'cron', 'lightdm', 'udisks2'].map(u => ({ unit: `${u}.service`, description: '', failed: false }))];
const store: Storage = { total: 64 * GO, free: 38 * GO, home: 9 * GO, cache: 640 * MO, logs: 210 * MO, unused: ['linux-image-ancien', 'libexemple2'] };

export const demoAdmin = {
  info: (): AdminInfo => ({ ...info, accounts: info.accounts.map(a => ({ ...a, name: a.me ? S.user : a.name })) }),
  services: (): Service[] => services.map(s => ({ ...s })),
  storage: (): Storage => ({ ...store }),
  journal: (): LogEntry[] => [{ time: Date.now() - 600_000, source: 'cupsd', text: 'Exemple : imprimante introuvable', count: 3 }, { time: Date.now() - 3_600_000, source: 'kernel', text: 'Exemple : périphérique USB débranché trop tôt', count: 1 }],
  async act(action: AdminAction, a: string[]): Promise<string> {
    const u = info.accounts.find(x => x.login === a[0]);
    switch (action) {
      case 'compte-ajouter': if (u) throw new Error(`l’identifiant « ${a[0]} » est déjà pris`); info.accounts.push({ login: a[0], name: a[2], admin: a[1] === 'admin', me: false, online: false }); break;
      case 'compte-admin': if (u) u.admin = a[1] === 'oui'; break;
      case 'compte-supprimer': info.accounts = info.accounts.filter(x => x !== u); if (info.autologin === a[0]) info.autologin = null; return a[1] === 'garder' ? `/home/comptes-supprimes/${a[0]}\n` : '';
      case 'connexion-auto': info.autologin = a[0] === '-' ? null : a[0]; break;
      case 'nom': info.hostname = a[0]; break;
      case 'pare-feu':
        if (a[0] === 'activer' || a[0] === 'couper') info.firewall = a[0] === 'activer';
        if (a[0] === 'autoriser' && !rules.includes(a[1])) rules.push(a[1]);
        if (a[0] === 'retirer') rules = rules.filter(r => r !== a[1]);
        return rules.map(r => `ufw allow ${r}\n`).join('');
      case 'service': { const s = services.find(x => x.unit === a[0]); if (s) s.failed = false; break; }
      case 'nettoyer': store.free += store.cache + 180 * MO; store.cache = 0; store.logs = 30 * MO; store.unused = []; break;
      case 'mot-de-passe': break;
    }
    return '';
  }
};
