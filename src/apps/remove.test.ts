// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

const remove = vi.fn(), removeForGood = vi.fn();
vi.mock('../fs', async () => {
  const { FsError } = await import('../fs/types');
  return { FsError, removalKind: () => 'trash', fs: () => ({ remove, removeForGood }) };
});
vi.mock('../shell/toast', () => ({ toast: vi.fn() }));
vi.mock('./undo', () => ({ undo: vi.fn(), undoLabel: () => '', undoRemove: async () => false }));
import { FsError } from '../fs/types';
import { confirmRemove } from './remove';

const attendre = () => new Promise(r => setTimeout(r, 5));
const oui = async () => { document.querySelector<HTMLFormElement>('.dlg form')!.dispatchEvent(new Event('submit', { cancelable: true })); await attendre(); };
beforeEach(() => { document.body.innerHTML = ''; remove.mockReset(); removeForGood.mockReset(); });

it('disque trop plein pour la corbeille : rien n’est supprimé pour de bon sans une deuxième question', async () => {
  remove.mockRejectedValue(new FsError('full'));
  confirmRemove(document.body, ['Documents', 'film.mkv']); await oui();
  expect(removeForGood).not.toHaveBeenCalled();
  expect(document.querySelector('.dlg p')!.textContent).toBe('Le disque est trop plein pour utiliser la corbeille. Supprimer définitivement « film.mkv » ?');
  await oui();
  expect(removeForGood).toHaveBeenCalledWith(['Documents', 'film.mkv']);
});
it('une autre erreur ne propose jamais de supprimer pour de bon', async () => {
  remove.mockRejectedValue(new FsError('denied'));
  confirmRemove(document.body, ['Documents', 'film.mkv']); await oui();
  expect(document.querySelector('.dlg')).toBeNull();
  expect(removeForGood).not.toHaveBeenCalled();
});
