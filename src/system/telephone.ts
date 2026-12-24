/** Lien avec un téléphone : serveur de l'appli (`telephone.rs`), ou téléphone imaginaire affiché dans l'appli sur le site. */
import { inTauri } from '../core/env';
import { freeName, fs, isImageName, isMediaName, isAudioName, type Path } from '../fs';
import { nomRefuse } from '../fs/texte';
import type { Message } from '../telephone/protocole';

/** Ce qui arrive du téléphone, ou l'avancée d'un fichier. */
export type Nouvelle =
  | { t: 'arrive'; nom: string }
  | { t: 'texte'; texte: string }
  | { t: 'avance'; sens: 'recu' | 'envoye'; id: number; nom: string; fait: number; taille: number }
  | { t: 'recu'; id: number; nom: string; taille: number; chemin: Path | null }
  | { t: 'rate'; id: number; nom: string };
export interface Lien {
  /** Adresse du QR code ; null sur le site. */
  url: string | null; ip: string; ouvert: boolean;
  /** Site : répond à la page du téléphone. */
  repondre?: (m: Message) => Promise<Message>;
  texte(t: string): Promise<void>;
  fichier(p: Path): Promise<void>;
  fin(): Promise<void>;
}
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> { const { invoke } = await import('@tauri-apps/api/core'); return invoke<T>(cmd, args); }
export const adresse = (): Promise<string | null> => call('phone_ip');

export async function relier(dire: (n: Nouvelle) => void): Promise<Lien> {
  if (!inTauri()) return demo(dire);
  const { listen } = await import('@tauri-apps/api/event');
  const stop = await listen<Nouvelle>('phone', e => dire(e.payload));
  try {
    const d = await call<{ url: string; ip: string; ouvert: boolean }>('phone_start');
    return { ...d, texte: texte => call('phone_text', { texte }), fichier: p => call('phone_file', { path: p.join('/') }), fin: async () => { stop(); await call('phone_stop'); } };
  } catch (e) { stop(); throw e; }
}

/** Même comportement que `telephone.rs`, en mémoire. */
export function demo(dire: (n: Nouvelle) => void): Lien {
  const messages: Record<string, unknown>[] = [], offres: { nom: string; b: Uint8Array }[] = [], envois = new Map<number, { nom: string; taille: number; b: Uint8Array; pos: number }>();
  let n = 0, reveil: (() => void)[] = [], fini = false;
  const vide = new Uint8Array(), message = (m: Record<string, unknown>) => { messages.push({ ...m, n: messages.length }); reveil.forEach(f => f()); reveil = []; };
  const repondre = async ({ json: j, data }: Message): Promise<Message> => {
    const id = Number(j.id), e = envois.get(id), ok = (json: Message['json'] = {}, d = vide): Message => ({ json, data: d });
    if (fini) throw new Error('connexion terminée');
    switch (j.op) {
      case 'bonjour': dire({ t: 'arrive', nom: String(j.nom) }); return ok({ nom: 'Votre ordinateur' });
      case 'texte': dire({ t: 'texte', texte: String(j.texte) }); return ok();
      case 'attendre': if (messages.length <= Number(j.depuis)) await new Promise<void>(r => { reveil.push(r); setTimeout(r, 20_000); }); return ok({ messages: messages.slice(Number(j.depuis)) });
      case 'debut': envois.set(n, { nom: String(j.nom), taille: Number(j.taille), b: new Uint8Array(Number(j.taille)), pos: 0 }); return ok({ id: n++ });
      case 'morceau': if (!e) throw new Error('envoi inconnu'); e.b.set(data, Number(j.pos)); e.pos = Number(j.pos) + data.length; dire({ t: 'avance', sens: 'recu', id, nom: e.nom, fait: e.pos, taille: e.taille }); return ok();
      case 'fin': {
        if (!e || e.pos !== e.taille) throw new Error('fichier incomplet');
        envois.delete(id);
        const f = fs(), image = isImageName(e.nom) || (isMediaName(e.nom) && !isAudioName(e.nom)), dir = image ? [...f.special.pictures, 'Téléphone'] : ['Téléchargements'];
        if (!(await f.stat(dir))) await f.mkdir(dir);
        const nom = nomRefuse(e.nom) ? 'fichier' : e.nom.normalize('NFC'), i = nom.lastIndexOf('.'), libre = (await f.stat([...dir, nom])) ? await freeName(dir, i > 0 ? nom.slice(0, i) : nom, i > 0 ? nom.slice(i) : '') : nom;
        await f.writeBytes([...dir, libre], e.b);
        dire({ t: 'recu', id, nom: libre, taille: e.taille, chemin: [...dir, libre] }); return ok();
      }
      case 'abandon': if (e) { envois.delete(id); dire({ t: 'rate', id, nom: e.nom }); } return ok();
      case 'lire': { const o = offres[id], pos = Number(j.pos), d = o.b.slice(pos, pos + (1 << 20)); dire({ t: 'avance', sens: 'envoye', id, nom: o.nom, fait: pos + d.length, taille: o.b.length }); return ok({}, d); }
      default: throw new Error('demande inconnue');
    }
  };
  return {
    url: null, ip: '', ouvert: true, repondre,
    texte: async texte => message({ texte }),
    fichier: async p => {
      const e = await fs().stat(p); if (!e) throw new Error('introuvable');
      if (e.dir) throw new Error('un dossier ne s’envoie pas tel quel : compressez-le d’abord');
      const b = await fs().readBytes(p), id = offres.push({ nom: e.name, b }) - 1;
      dire({ t: 'avance', sens: 'envoye', id, nom: e.name, fait: 0, taille: b.length }); message({ fichier: { id, nom: e.name, taille: b.length } });
    },
    fin: async () => { fini = true; reveil.forEach(f => f()); }
  };
}
