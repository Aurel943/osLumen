/** Met une liste affichée en accord avec son contenu sans la reconstruire : seuls les éléments ajoutés, modifiés ou retirés touchent la page. */

export interface Piece {
  /** Identifiant, unique dans la liste. */
  cle: string;
  /** Tout ce dont dépend `html` : tant qu'elle ne change pas, l'élément reste en place. */
  marque: string;
  /** Un seul élément. */
  html: () => string;
}

/** Suit le contenu de `racine`, que rien d'autre ne doit remplir ; la fonction renvoyée pose une liste et donne les éléments créés. */
export function accorder(racine: HTMLElement): (l: Piece[]) => HTMLElement[] {
  let pose = new Map<string, { marque: string; el: HTMLElement }>();
  return l => {
    const neuves = l.filter(p => pose.get(p.cle)?.marque !== p.marque), t = document.createElement('template');
    t.innerHTML = neuves.map(p => p.html()).join('');
    const els = [...t.content.children] as HTMLElement[], suite: typeof pose = new Map();
    let n = 0;
    for (const p of l) suite.set(p.cle, neuves[n] === p ? { marque: p.marque, el: els[n++] } : pose.get(p.cle)!);
    if (neuves.length === l.length) racine.replaceChildren(t.content);
    else {
      for (const [k, x] of pose) if (suite.get(k)?.el !== x.el) x.el.remove();
      let ici = racine.firstElementChild;
      for (const { el } of suite.values()) {
        // Un élément parti plus loin est retiré, plutôt que de déplacer tous ceux qui le suivent.
        if (ici && ici !== el && ici.nextElementSibling === el) { const x = ici; ici = el; x.remove(); }
        if (ici === el) ici = el.nextElementSibling; else racine.insertBefore(el, ici);
      }
    }
    pose = suite;
    return els;
  };
}
