/** Formater une clé USB ou un disque externe : tout est effacé, le nom du disque est redit avant. */
import './proprietes.css';
import { $, esc, h } from '../core/dom';
import { errText } from '../system/controls';
import { DRIVES, formatDrive, type Drive } from '../system/drives';
import { bytes } from '../system/info';
import { toast } from '../shell/toast';
import { openApp } from '../wm/wm';
import { donnerClavier, poser } from '../wm/dialog';

/** Raison de refuser un nom, ou '' (mêmes règles que `etiquette`, drives_cmd.rs). */
export function nomRefuse(nom: string, genre: string): string {
  const n = nom.trim();
  if (!n) return 'Donnez un nom au disque.';
  if ([...n].length > 11) return '11 caractères au plus.';
  if (!(genre === 'vfat' ? /^[A-Za-z0-9 _][A-Za-z0-9 _-]*$/ : /^[\p{L}\p{N} _][\p{L}\p{N} _-]*$/u).test(n)) return genre === 'vfat' ? 'Lettres sans accent, chiffres, espace, - et _ seulement.' : 'Lettres, chiffres, espace, - et _ seulement.';
  return '';
}

export function formater(host: HTMLElement, d: Drive): void {
  if ($('.dlg', host)) return;
  const parts = DRIVES.filter(x => x.disk === d.disk && x.usable), taille = Math.max(d.size, ...parts.map(x => x.size));
  const o = h('div', 'dlg', `<form class="prop"><header><p><b>Formater « ${esc(d.name)} » (${bytes(taille)}) ?</b></p></header>
<p class="mut" id="fmt-a">Tout ce que contient ${parts.length > 1 ? `ce disque, ses ${parts.length} parties comprises (${esc(parts.map(x => x.name).join(', '))}),` : 'ce disque'} sera effacé, sans retour possible.</p>
<dl><dt><label for="fmt-n">Nom</label></dt><dd><input id="fmt-n" maxlength="11" value="${esc((d.usable ? d.name : 'LUMEN').slice(0, 11))}" autocomplete="off" spellcheck="false"></dd>
<dt><label for="fmt-g">Format</label></dt><dd><select id="fmt-g"><option value="exfat">exFAT : ordinateurs récents, gros fichiers</option><option value="vfat">FAT32 : anciens appareils, 4 Go au plus par fichier</option></select></dd></dl>
<p role="alert" class="fmt-e"></p><div><button type="button" data-non>Annuler</button><button class="pri danger">Tout effacer</button></div></form>`);
  let occupe = false;
  const fermer = () => { if (!occupe) o.remove(); }, nom = $<HTMLInputElement>('#fmt-n', o), genre = $<HTMLSelectElement>('#fmt-g', o), dire = $('.fmt-e', o);
  poser(o, host, fermer);
  $('[data-non]', o).onclick = fermer;
  $('form', o).onsubmit = async e => {
    e.preventDefault(); if (occupe) return;
    dire.textContent = nomRefuse(nom.value, genre.value); if (dire.textContent) { nom.focus(); return; }
    occupe = true; o.querySelectorAll<HTMLButtonElement>('button').forEach(b => { b.disabled = true; }); $('.pri', o).textContent = 'Formatage…';
    try {
      const n = await formatDrive(d, nom.value.trim(), genre.value);
      toast('Disque formaté', `« ${n.name} » est prêt : cliquez pour l’ouvrir.`, 'notif', () => openApp('files', [n.seg!]));
    } catch (x) { toast('Formatage impossible', errText(x), 'error'); }
    occupe = false; fermer();
  };
  // Entrée ne doit pas tout effacer par surprise : le clavier va d'abord au nom, et « Annuler » reste à portée.
  donnerClavier(() => { nom.focus(); nom.select(); });
}
