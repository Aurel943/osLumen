// Site hors ligne : écrit dist/sw.js à partir de offline/sw.js, avec la liste de tous les fichiers du site
// (sauf les pages propres à l'appli de bureau) et une version qui change avec eux.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Fichiers du dossier public/, copiés tels quels dans dist/. */
const publicFiles = (dir = 'public') => readdirSync(dir).flatMap(f => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? publicFiles(p) : [relative('public', p).split('\\').join('/')];
});

/** Liste des fichiers à garder pour le mode hors ligne, triée. */
export function precacheList(bundleFiles, pub) {
  const appOnly = f => /^(barre|fond)\.html$/.test(f) || /^assets\/(barre|fond)-/.test(f);
  // Les pages HTML ne sont pas encore dans la liste de Vite à ce moment-là.
  return [...new Set(['./', 'telephone.html', ...bundleFiles, ...pub])].filter(f => !f.endsWith('.map') && f !== 'index.html' && f !== 'sw.js' && !appOnly(f)).sort();
}

export function offline() {
  return {
    name: 'lumen-hors-ligne',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = precacheList(Object.keys(bundle), publicFiles());
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync('offline/sw.js', 'utf8').replace('__VERSION__', JSON.stringify(version)).replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    }
  };
}
