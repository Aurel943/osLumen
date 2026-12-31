import { describe, expect, it } from 'vitest';
import { QR_MAX, courriel, entendu, juger, jugerVeille, rapport, resume, revenu, veilleConnue, type Etat, type Faits, type Ligne, type Materiel } from './juger';

const mat = (x: Partial<Materiel> = {}): Materiel => ({ modele: 'LENOVO ThinkPad T14', bios: 'N34ET', portable: true, virtuel: '', processeur: 'x86_64', noyau: '6.12.117+deb13-amd64', uefi: true, version: 90, pave: true, tactile: false, usb: [], rendu: true, batterie: 91, veille: { possible: true, mode: 's2idle' }, demarrage: 'a', ...x });
const faits = (x: Partial<Faits> = {}): Faits => ({
  mat: mat(), pilotes: { appareils: [{ id: '0', nom: 'Intel Iris Xe', genre: 'affichage', pilote: 'i915', marche: true }, { id: '1', nom: 'Intel AX211', genre: 'reseau', pilote: 'iwlwifi', marche: true }], nvidia: null, recents: false, redemarrer: false, modifiable: true },
  radios: { wifi: true, ssid: 'Maison-Secrete', bluetooth: true, canToggleWifi: true, canScan: true, backend: 'NetworkManager' },
  reseaux: [{ ssid: 'Maison-Secrete', signal: 78, secure: true, active: true, known: true }, { ssid: 'Voisin', signal: 30, secure: true, active: false, known: false }],
  cable: false, disques: [], batterie: { level: 80, charging: true }, luminosite: 60, ecran: '1920 × 1080', images: 60, carte: null, logiciel: false, cpu: 'Intel Core i5', memoire: '16 Go', essai: false, ...x
});
const etats = (f: Faits) => Object.fromEntries(juger(f).map(l => [l.id, l.etat]));
const detail = (f: Faits, id: string) => juger(f).find(l => l.id === id)?.detail ?? '';

describe('tester mon ordinateur', () => {
  it('tout va bien sur un portable reconnu', () => {
    expect(etats(faits())).toEqual({ pilotes: 'ok', carte: 'ok', ecran: 'ok', wifi: 'ok', bluetooth: 'ok', pave: 'ok', batterie: 'ok' });
    expect(detail(faits(), 'wifi')).toBe('2 réseaux trouvés. Connecté, signal à 78 %.');
  });
  it('nomme les appareils sans pilote, sans crier à la panne pour un lecteur d’empreintes', () => {
    const f = faits({ mat: mat({ usb: [{ nom: 'Goodix', genre: 'autre' }] }) });
    expect(etats(f).pilotes).toBe('ok'); expect(detail(f, 'pilotes')).toContain('peut être normal : Goodix');
    expect(juger(faits({ mat: mat({ usb: [{ nom: '802.11ac NIC', genre: 'reseau' }] }) }))[0]).toMatchObject({ etat: 'ko', detail: 'Sans pilote : 802.11ac NIC.' });
  });
  it('distingue Wi-Fi absent, éteint, sourd et pas connecté', () => {
    const r = faits().radios!, w = (x: Partial<Faits>) => etats(faits(x)).wifi;
    expect(w({ radios: { ...r, wifi: null } })).toBe('ko');
    expect(w({ radios: { ...r, wifi: null }, mat: mat({ portable: false }) })).toBe('rien');
    expect(w({ radios: { ...r, wifi: null }, mat: mat({ virtuel: 'qemu' }) })).toBe('rien');
    expect(w({ radios: { ...r, wifi: false } })).toBe('faire');
    expect(w({ reseaux: [] })).toBe('avt');
    expect(w({ radios: { ...r, ssid: null }, reseaux: [{ ...faits().reseaux![1] }] })).toBe('faire');
  });
  it('juge la carte graphique, sauf dans une machine virtuelle', () => {
    expect(etats(faits({ mat: mat({ rendu: false }) })).carte).toBe('ko');
    expect(etats(faits({ logiciel: true })).carte).toBe('ko');
    expect(etats(faits({ images: 14 })).carte).toBe('avt');
    expect(etats(faits({ images: 30 })).carte).toBe('ok');
    expect(etats(faits({ logiciel: true, images: 12, mat: mat({ virtuel: 'kvm' }) })).carte).toBe('rien');
  });
  it('batterie usée, pavé absent, luminosité fixe', () => {
    const e = etats(faits({ mat: mat({ batterie: 41, pave: false }), luminosite: null }));
    expect(e).toMatchObject({ batterie: 'avt', pave: 'avt', ecran: 'avt' });
    expect(etats(faits({ batterie: null })).batterie).toBe('avt');
    expect(etats(faits({ batterie: null, mat: mat({ portable: false }) }))).not.toHaveProperty('batterie');
  });
  it('sur le site, ne montre que ce qu’un navigateur voit', () => {
    expect(etats(faits({ mat: null, pilotes: null, radios: null, batterie: null, luminosite: null, carte: 'ANGLE (Intel)' }))).toEqual({ carte: 'ok', ecran: 'ok' });
  });
  it('reconnaît une voix, un bruit de fond et un micro muet', () => {
    const fond = Array(20).fill(.12);
    expect(entendu([...fond, .4, .5, .55, .5, .45])).toBe('oui');
    expect(entendu(fond)).toBe('faible');
    // Souffle constant et fort : ce n'est pas une voix.
    expect(entendu(Array(30).fill(.5))).toBe('faible');
    expect(entendu(Array(30).fill(0))).toBe('silence');
    expect(entendu([.9, .8, .7])).toBe('silence');
  });
  it('compare avant et après la veille', () => {
    const a = { wifi: true, sorties: 2, cameras: 1 };
    expect(jugerVeille({ duree: 31, profond: true }, a, a)).toEqual({ id: 'veille', etat: 'ok', detail: 'Endormi 31 s, puis réveillé. Tout est revenu.' });
    expect(jugerVeille({ duree: 31, profond: null }, a, { ...a, wifi: false, sorties: 0 }).detail).toContain('Pas revenu : le Wi-Fi, le son.');
    expect(jugerVeille({ duree: 31, profond: false }, a, a).etat).toBe('avt');
    expect(jugerVeille({ duree: 6, profond: false }, a, a).etat).toBe('ok');
    expect(revenu({ ...a, wifi: false }, { ...a, wifi: false })).toBe(true);
  });
  it('reconnaît une veille dont l’ordinateur n’est pas revenu', () => {
    const ok: Ligne = { id: 'veille', etat: 'ok', detail: 'Tout est revenu.' }, non = { possible: false, mode: '' };
    expect(veilleConnue(mat(), 'ancien-demarrage', ok)?.etat).toBe('ko');
    expect(veilleConnue(mat(), 'a', ok)).toBeUndefined();
    expect(veilleConnue(mat(), '', ok)).toBe(ok);
    const sans = veilleConnue(mat({ veille: non }), '', undefined);
    expect(sans?.etat).toBe('ko');
    expect(veilleConnue(mat(), '', sans)).toBeUndefined();
    // Machine virtuelle : même après un essai fait par une ancienne version, qui l'a figée.
    const vm = veilleConnue(mat({ virtuel: 'qemu' }), 'ancien-demarrage', { id: 'veille', etat: 'ko', detail: 'Pas réveillé.' });
    expect(vm?.etat).toBe('rien'); expect(veilleConnue(mat(), '', vm)).toBeUndefined();
  });
  it('résume', () => {
    const l = (...e: Etat[]): Ligne[] => e.map(etat => ({ id: 'son', etat, detail: '' }));
    expect(resume(l('ok', 'avt', 'ko'))).toEqual({ etat: 'ko', titre: '2 points à regarder' });
    expect(resume(l('ok', 'faire'))).toEqual({ etat: 'cours', titre: 'Encore 1 essai à faire' });
    expect(resume(l('ok', 'rien')).etat).toBe('ok');
  });
  it('le rapport dit l’essentiel, sans nom de réseau', () => {
    const f = faits(), t = rapport(f, juger(f), ' Le ventilateur souffle. ', new Date(2026, 11, 30));
    expect(t).toContain('Ordinateur : LENOVO ThinkPad T14 (portable)');
    expect(t).toContain('Intel AX211 [iwlwifi]');
    expect(t).toContain('[OK] Wi-Fi : 2 réseaux trouvés');
    expect(t).toMatch(/Remarques : Le ventilateur souffle\.$/);
    expect(t).not.toMatch(/Maison|Voisin/);
  });
  it('le lien du QR code reste assez court et garde les pannes', () => {
    const f = faits(), court = courriel(rapport(f, juger(f), '', new Date(2026, 11, 30)));
    expect(court).toMatch(/^mailto:\?subject=Test%20Lumen%20OS&body=/);
    expect(decodeURIComponent(court)).toContain("test de l'ordinateur");
    const long: Ligne[] = [...juger(f).map(l => ({ ...l, detail: 'é'.repeat(300) })), { id: 'son', etat: 'ko', detail: 'Rien entendu.' }];
    const c = courriel(rapport(f, long, 'œ×’ '.repeat(150), new Date()));
    expect(c.length).toBeLessThanOrEqual(QR_MAX);
    expect(() => decodeURIComponent(c)).not.toThrow();
    expect(decodeURIComponent(c)).toContain('[PANNE] Son : Rien entendu.');
  });
});
