import { describe, expect, it } from 'vitest';
import { checks, type AvStatus, type Protections } from './security';

const J = 86_400_000, now = 1000 * J;
const scan = { running: false, kind: '' as const, total: 0, done: 0, current: '', found: [], skipped: 0, errors: 0, cancelled: false, error: null, ended: 0 };
const av = (o: Partial<AvStatus> = {}): AvStatus => ({ installed: true, signatures: { version: 1, count: 3_600_000, date: now - J / 2 }, updating: true, watching: true, quarantine: [], scan, ...o });
const prot = (o: Partial<Protections> = {}): Protections => ({ firewall: true, autoUpdates: true, apparmor: true, isolation: true, secureBoot: true, encrypted: true, sites: 200_000, ...o });
const bad = (a: AvStatus | null, p: Protections | null, lock = true) => checks(a, p, now, lock).filter(c => c.ok === false).map(c => c.id);

describe('état de sécurité', () => {
  it('tout va bien : aucun point, aucune action', () => {
    const l = checks(av(), prot(), now);
    expect(l.every(c => c.ok && !c.action)).toBe(true);
    expect(l[0].text).toContain('signatures du jour');
  });
  it('antivirus absent, sans signatures, périmé ou sans surveillance', () => {
    expect(checks(av({ installed: false }), null, now)[0]).toMatchObject({ ok: false, action: 'Installer' });
    expect(checks(av({ signatures: null }), null, now)[0]).toMatchObject({ ok: false, action: 'Télécharger' });
    expect(checks(av({ signatures: { version: 1, count: 1, date: now - 8 * J } }), null, now)[0]).toMatchObject({ ok: false, action: 'Mettre à jour' });
    expect(checks(av({ signatures: { version: 1, count: 1, date: now - 7 * J } }), null, now)[0].ok).toBe(true);
    expect(checks(av({ signatures: null }), null, now, true, true)[0]).toMatchObject({ ok: null });
    expect(bad(av({ watching: false }), prot())).toEqual(['watch']);
  });
  it('protections coupées ou absentes', () => {
    expect(bad(av(), prot({ firewall: null, autoUpdates: null, isolation: false, apparmor: false }), false)).toEqual(['fw', 'auto', 'lock', 'iso', 'aa']);
    expect(checks(null, prot({ firewall: null }), now).find(c => c.id === 'fw')!.action).toBeUndefined();
  });
  it('sites dangereux : bloqués, liste en attente ou protection coupée', () => {
    expect(bad(av(), prot({ sites: 0 }))).toEqual([]);
    expect(bad(av(), prot({ sites: null }))).toEqual(['sites']);
  });
  it('chiffrement et démarrage sécurisé informent sans alarmer', () => {
    expect(bad(av(), prot({ secureBoot: false, encrypted: false }))).toEqual([]);
    expect(checks(av(), prot({ secureBoot: null, encrypted: null }), now).some(c => c.id === 'sb' || c.id === 'enc')).toBe(false);
  });
});
