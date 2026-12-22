import { describe, expect, it } from 'vitest';
import { lastAdmin, loginFrom, parseRules, portRule, serviceName, validHost, validLogin, vitalService, type Account } from './admin';

describe('administration', () => {
  it('propose un identifiant à partir du nom', () => {
    expect(loginFrom('Zoé Martin')).toBe('zoe');
    expect(loginFrom('Zoé', ['zoe', 'zoe2'])).toBe('zoe3');
    expect(loginFrom('Jean-Luc')).toBe('jeanluc');
    expect(loginFrom('42 !')).toBe('');
  });
  it('vérifie identifiants et noms', () => {
    expect(['ada', 'a-1'].every(validLogin)).toBe(true);
    expect(['', 'Ada', '-x', '1a', 'zoé', 'a b'].some(validLogin)).toBe(false);
    expect(validHost('Salon-2')).toBe(true);
    expect(['-a', 'a-', 'a.b', 'é', 'a'.repeat(64)].some(validHost)).toBe(false);
  });
  it('protège le dernier administrateur', () => {
    const a = (login: string, admin: boolean): Account => ({ login, name: '', admin, me: false, online: false });
    const l = [a('ada', true), a('zoe', false)];
    expect(lastAdmin(l[0], l)).toBe(true);
    expect(lastAdmin(l[1], l)).toBe(false);
    expect(lastAdmin(l[0], [...l, a('bob', true)])).toBe(false);
  });
  it('lit les règles du pare-feu', () => {
    const r = parseRules("Added user rules (see 'ufw status' for running firewall):\nufw allow 22/tcp\nufw allow OpenSSH\nufw allow 'Apache Full'\nufw allow from 192.168.1.0/24 to any port 445\nufw deny 23\n");
    expect(r.map(x => [x.rule, x.simple])).toEqual([['22/tcp', true], ['OpenSSH', true], ['Apache Full', true], ['allow from 192.168.1.0/24 to any port 445', false], ['deny 23', false]]);
    expect(parseRules('Added user rules:\n(None)\n')).toEqual([]);
  });
  it('comprend un port ou une plage', () => {
    expect(portRule('8080', 'tcp')).toBe('8080/tcp');
    expect(portRule(' 6000 - 6010 ', 'udp')).toBe('6000:6010/udp');
    expect(['0', '70000', '90-80', 'abc', '80;id'].map(p => portRule(p, 'tcp'))).toEqual([null, null, null, null, null]);
  });
  it('nomme les services en français', () => {
    expect(serviceName({ unit: 'cups.service', description: 'CUPS Scheduler', failed: false })).toBe('Impression');
    expect(serviceName({ unit: 'x.service', description: 'Truc', failed: false })).toBe('Truc');
    expect(vitalService('lightdm.service') && !vitalService('cups.service')).toBe(true);
  });
});
