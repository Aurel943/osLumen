/** Démo du site pour l'appli Sécurité : aucun fichier n'est analysé, tout est imaginaire et gardé en mémoire. */
import type { AvStatus, Item, Protections, Scan } from './security';

const none = (): Scan => ({ running: false, kind: '', total: 0, done: 0, current: '', found: [], skipped: 0, errors: 0, cancelled: false, error: null, ended: 0 });
const prot: Protections = { firewall: true, autoUpdates: false, apparmor: true, isolation: true, secureBoot: true, encrypted: false, sites: 210_000 };
const av: AvStatus = { installed: true, signatures: { version: 1, count: 3_600_000, date: Date.now() - 3_600_000 }, updating: true, watching: true, quarantine: [], scan: none() };
let timer = 0, seen = false;

export const demoSecurity = {
  state: (): { av: AvStatus; prot: Protections } => ({ av: { ...av, quarantine: [...av.quarantine] }, prot: { ...prot } }),
  protect(k: 'firewall' | 'autoUpdates', on = true): void { prot[k] = on; },
  watch(on: boolean): void { av.watching = on; },
  scan(kind: 'rapide' | 'complete', on: (s: Scan) => void): void {
    if (av.scan.running) return;
    const s = av.scan = { ...none(), running: true, kind, total: 240 };
    clearInterval(timer);
    timer = window.setInterval(() => {
      s.done += 20; s.current = `Exemples/fichier-${s.done}.txt`;
      if (s.done === 120 && !seen) { seen = true; s.found = [{ path: '/exemple', label: 'Exemples/facture.pdf.exe', threat: 'Exemple.Demo', state: 'trouve' }]; }
      if (s.done >= s.total) { clearInterval(timer); Object.assign(s, { running: false, current: '', ended: Date.now() }); }
      on({ ...s });
    }, 120);
    on({ ...s });
  },
  cancel(on: (s: Scan) => void): void { clearInterval(timer); Object.assign(av.scan, { running: false, cancelled: true, ended: Date.now() }); on({ ...av.scan }); },
  isolate(): void {
    for (const f of av.scan.found) if (f.state === 'trouve') { f.state = 'quarantaine'; av.quarantine.unshift({ id: 'demo', name: f.label.split('/').at(-1)!, path: f.label, threat: f.threat, date: Date.now(), size: 48_000 }); }
  },
  take(ids: string[]): string { const i = av.quarantine.find((x: Item) => ids.includes(x.id)); av.quarantine = av.quarantine.filter(x => !ids.includes(x.id)); return i?.path ?? ''; }
};
