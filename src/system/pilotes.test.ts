// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sys = { etat: null as unknown, rend: null as string | null, erreur: '', calls: [] as unknown[] };
const dits: string[] = [];
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() { /* rien */ } }));
vi.mock('../core/env', () => ({ inTauri: () => true }));
vi.mock('../shell/toast', () => ({ toast: (t: string, m: string) => dits.push(`${t} : ${m}`), urgent: () => { /* rien */ } }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c: string, a?: { action: string }) => {
  if (c === 'session_info') return { isSession: true, live: false };
  if (c === 'pilotes_etat') return sys.etat;
  if (c === 'pilotes_action') { sys.calls.push(a!.action); if (sys.erreur) throw sys.erreur; return sys.rend; }
  return null;
} }));

const { P, changerPilote, surveillerPilotes } = await import('./pilotes');
const { pilotesSection } = await import('../apps/settings/pilotes');
const wifi = { id: '0000:02:00.0', nom: 'MEDIATEK MT7925 <b>', genre: 'reseau', pilote: '', marche: false };
const carte = { id: '0000:01:00.0', nom: 'NVIDIA GeForce', genre: 'affichage', pilote: 'nouveau', marche: true };
const etat = (x: object) => ({ appareils: [carte], nvidia: null, recents: false, redemarrer: false, modifiable: true, ...x });

beforeEach(() => { localStorage.clear(); dits.length = 0; sys.calls = []; sys.rend = null; sys.erreur = ''; P.code = ''; P.change = false; P.etat = null; });

describe('pilotes', () => {
  it('prévient une seule fois d’un appareil sans pilote', async () => {
    sys.etat = etat({ appareils: [carte, wifi] });
    await surveillerPilotes(); await surveillerPilotes();
    expect(dits).toHaveLength(1);
    expect(dits[0]).toContain('MT7925');
    const h = pilotesSection();
    expect(h).toContain('Aucun pilote trouvé');
    expect(h).not.toContain('<b>');
    expect(h).toContain('data-pil="recents"');
  });
  it('ne dit rien quand tout marche', async () => {
    sys.etat = etat({});
    await surveillerPilotes();
    expect(dits).toHaveLength(0);
    expect(pilotesSection()).toContain('Toutes ont leur pilote');
    expect(pilotesSection()).not.toContain('NVIDIA');
  });
  it('donne le code à taper quand le démarrage sécurisé le demande', async () => {
    sys.rend = '01234567'; sys.etat = etat({ nvidia: 'cle' });
    await changerPilote('nvidia');
    expect(sys.calls).toEqual(['nvidia']);
    expect(pilotesSection()).toContain('01234567');
    expect(pilotesSection()).not.toContain('data-pil="recents"');
  });
  it('dit pourquoi une installation a échoué', async () => {
    sys.erreur = 'pas de connexion Internet'; sys.etat = etat({ nvidia: '' });
    await changerPilote('nvidia');
    expect(dits[0]).toContain('pas de connexion Internet');
    expect(P.enCours).toBe('');
    expect(pilotesSection()).toContain('data-pil="nvidia"');
  });
  it('ne propose pas le pilote NVIDIA avec les pilotes récents', async () => {
    sys.etat = etat({ nvidia: '', recents: true });
    await surveillerPilotes();
    expect(pilotesSection()).not.toContain('data-pil');
  });
  it('en mode essai, aucun bouton', async () => {
    sys.etat = etat({ appareils: [carte, wifi], nvidia: '', modifiable: false });
    await surveillerPilotes();
    expect(pilotesSection()).toContain('MT7925');
    expect(pilotesSection()).not.toContain('data-pil');
  });
});
