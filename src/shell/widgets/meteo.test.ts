// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { FRAIS_MS, chercherVilles, decrire, derniere, lire, meteo, setVille } from './meteo';

const rep = (d: unknown, ok = true) => async () => ({ ok, json: async () => d });
const OM = { current: { temperature_2m: 7.6, weather_code: 61 }, daily: { time: ['2026-12-21', '2026-12-22'], weather_code: [61, 2], temperature_2m_min: [3.2, 1.6], temperature_2m_max: [8.4, 6.5] } };

describe('météo du widget', () => {
  beforeEach(() => setVille(null));

  it('décrit les codes météo en français', () => {
    expect(decrire(0)[0]).toBe('Ensoleillé');
    expect(decrire(63)[0]).toBe('Pluie');
    expect(decrire(81)[0]).toBe('Pluie');
    expect(decrire(73)[0]).toBe('Neige');
    expect(decrire(96)[0]).toBe('Orage');
    expect(decrire(7)[0]).toBe('Inconnu');
  });

  it('lit la réponse d’Open-Meteo', () => {
    expect(lire(OM, 5)).toEqual({ t: 5, temp: 8, code: 61, jours: [{ date: '2026-12-21', code: 61, min: 3, max: 8 }, { date: '2026-12-22', code: 2, min: 2, max: 7 }] });
    expect(lire({})).toBeNull();
  });

  it('trouve des villes', async () => {
    const v = await chercherVilles('Lyon', rep({ results: [{ name: 'Lyon', admin1: 'Auvergne-Rhône-Alpes', country: 'France', latitude: 45.75, longitude: 4.85 }] }));
    expect(v).toEqual([{ name: 'Lyon', region: 'Auvergne-Rhône-Alpes, France', lat: 45.75, lon: 4.85 }]);
    expect(await chercherVilles('L', rep({}))).toEqual([]);
  });

  it('garde les prévisions récentes et les montre hors ligne', async () => {
    expect(await meteo(false, rep(OM))).toBeNull(); // aucune ville
    setVille({ name: 'Lyon', region: '', lat: 45.75, lon: 4.85 });
    const m = await meteo(false, rep(OM), 1000);
    expect(m?.temp).toBe(8);
    // Récentes : pas de nouvelle demande.
    let asked = false;
    await meteo(false, async () => { asked = true; return { ok: true, json: async () => OM }; }, 1000 + FRAIS_MS - 1);
    expect(asked).toBe(false);
    // Hors ligne : la dernière reste affichée.
    const off = await meteo(true, async () => { throw new Error('hors ligne'); }, 1000 + FRAIS_MS * 3);
    expect(off).toEqual(derniere());
  });
});
