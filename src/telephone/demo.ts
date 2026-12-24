/** Site de démonstration : la page du téléphone est affichée dans l'appli, et parle à sa fenêtre plutôt qu'au réseau. */
import type { Echange, Message } from './protocole';

interface Demande { tel: number; json: Message['json']; data: Uint8Array }
export function echangeDemo(): Echange {
  const attente = new Map<number, { ok: (m: Message) => void; ko: (e: Error) => void }>();
  let n = 0;
  addEventListener('message', e => {
    if (e.source !== parent) return;
    const r = e.data as { tel: number; json: Message['json']; data: Uint8Array }, a = attente.get(r.tel); if (!a) return;
    attente.delete(r.tel); if (r.json.erreur) a.ko(new Error(String(r.json.erreur))); else a.ok(r);
  });
  return (json, data = new Uint8Array()) => new Promise((ok, ko) => { attente.set(++n, { ok, ko }); parent.postMessage({ tel: n, json, data }, '*'); });
}
/** Côté appli : répond aux demandes de la page affichée dans `f`. */
export function servirDemo(f: HTMLIFrameElement, repondre: (m: Message) => Promise<Message>): () => void {
  const g = async (e: MessageEvent) => {
    const d = e.data as Demande; if (e.source !== f.contentWindow || typeof d?.tel !== 'number') return;
    const r = await repondre(d).catch((x: Error): Message => ({ json: { erreur: x.message }, data: new Uint8Array() }));
    f.contentWindow?.postMessage({ tel: d.tel, ...r }, '*');
  };
  addEventListener('message', g); return () => removeEventListener('message', g);
}
