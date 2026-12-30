// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const dits: string[] = [], calls: string[] = [], questions: string[] = [];
let erreur = '', support = {} as Record<string, unknown>;
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() { /* rien */ } }));
vi.mock('../core/env', () => ({ inTauri: () => true }));
vi.mock('../shell/toast', () => ({ toast: (t: string, m?: string) => dits.push(`${t} : ${m ?? ''}`), urgent: () => { /* rien */ } }));
vi.mock('../wm/dialog', () => ({ ask: (_h: unknown, q: string, _v: unknown, ok: () => void) => { questions.push(q); if (questions.length < 3) ok(); }, askSecret: vi.fn(), askSave: vi.fn() }));
vi.mock('../fs', () => ({ fs: () => ({ kind: 'tauri' }), isMediaName: () => false }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c: string, a?: { on: boolean }) => {
  if (c === 'exe_support') return support;
  calls.push(a && 'on' in a ? `${c} ${a.on}` : c);
  if (c === 'exe_support_set') { if (erreur) throw erreur; support = arm({ available: true, installable: false, firstRun: true, reason: null }); }
  return null;
} }));

const { E, changerExe } = await import('./exe');
const { exeSection } = await import('../apps/settings/exe');
const { runProgram } = await import('../apps/openFile');
const arm = (x: object) => ({ available: false, native: false, firstRun: false, translated: true, installable: true, reason: 'pas là', ...x });
type S = Parameters<typeof exeSection>[0];

beforeEach(() => { dits.length = calls.length = questions.length = 0; erreur = ''; support = arm({}); E.enCours = ''; });

describe('programmes .exe sur processeur ARM', () => {
  it('au premier double-clic, propose de les ajouter puis lance le programme', async () => {
    await runProgram(['Téléchargements', 'outil.exe']);
    await vi.waitFor(() => expect(calls).toEqual(['exe_support_set true', 'exe_run']));
    expect(questions[0]).toContain('Ajouter les programmes .exe');
    expect(questions[1]).toContain('Lancer « outil.exe »');
  });
  it('un refus ne lance rien et dit pourquoi', async () => {
    erreur = 'pas assez de place : il faut 7 Go libres';
    await runProgram(['outil.exe']);
    await vi.waitFor(() => expect(dits.at(-1)).toContain('il faut 7 Go libres'));
    expect(calls).toEqual(['exe_support_set true']);
    expect(E.enCours).toBe('');
  });
  it('une seule installation à la fois', async () => {
    E.enCours = 'installer';
    expect(await changerExe(true)).toBe(false);
    expect(calls).toEqual([]);
  });
  it('carte des Paramètres selon l’état', () => {
    expect(exeSection(support as unknown as S)).toContain('data-exe="installer"');
    expect(exeSection(arm({ available: true }) as S)).toContain('data-exe="retirer"');
    const essai = exeSection(arm({ installable: false }) as S);
    expect(essai).toContain('pas là'); expect(essai).not.toContain('data-exe');
    const pc = exeSection(arm({ available: true, translated: false }) as S);
    expect(pc).toContain('data-exe="winecfg"'); expect(pc).not.toContain('ARM');
  });
});
