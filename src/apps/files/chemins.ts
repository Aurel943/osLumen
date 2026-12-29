import type { Path } from '../../fs/types';

/** Même chemin. */
export const same = (a: Path, b: Path): boolean => a.length === b.length && a.every((s, i) => s === b[i]);
