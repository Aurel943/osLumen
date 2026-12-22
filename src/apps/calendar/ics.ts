/** Import et export de calendriers au format iCalendar (.ics), échangé par la plupart des agendas. */
import { addDays, dayKey, newId, parseDay, startsOn, type CalEvent } from './events';

const p2 = (n: number): string => String(n).padStart(2, '0');
const BY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

interface Prop { name: string; params: Record<string, string>; value: string }
function parseLine(l: string): Prop | null {
  // Le « : » qui sépare la valeur peut aussi être dans un paramètre entre guillemets.
  let q = false, i = 0;
  for (; i < l.length; i++) { if (l[i] === '"') q = !q; else if (l[i] === ':' && !q) break; }
  if (i >= l.length) return null;
  const [name, ...ps] = l.slice(0, i).match(/(?:"[^"]*"|[^;"])+/g) ?? [], params: Record<string, string> = {};
  if (!name) return null;
  for (const p of ps) { const k = p.indexOf('='); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/^"|"$/g, ''); }
  return { name: name.toUpperCase(), params, value: l.slice(i + 1) };
}

/** Heure affichée dans un fuseau → instant. Fuseau inconnu : celui de l'ordinateur. */
function inZone(y: number, mo: number, d: number, h: number, mi: number, tz: string): Date {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    const want = Date.UTC(y, mo - 1, d, h, mi);
    let t = want;
    for (let i = 0; i < 3; i++) {
      const v = Object.fromEntries(f.formatToParts(t).map(x => [x.type, +x.value]));
      const off = Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute) - want;
      if (!off) break;
      t -= off;
    }
    return new Date(t);
  } catch { return new Date(y, mo - 1, d, h, mi); }
}

interface When { day: string; time: string; t: number }
function parseWhen(v: string, tz?: string): When | null {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(v.trim()); if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (m[4] === undefined) return { day: dayKey(new Date(y, mo - 1, d)), time: '', t: new Date(y, mo - 1, d).getTime() };
  const at = m[7] ? new Date(Date.UTC(y, mo - 1, d, +m[4], +m[5])) : tz ? inZone(y, mo, d, +m[4], +m[5], tz) : new Date(y, mo - 1, d, +m[4], +m[5]);
  return { day: dayKey(at), time: `${p2(at.getHours())}:${p2(at.getMinutes())}`, t: at.getTime() };
}

/** Durée « -PT15M », « P1D »… en minutes ; null si illisible. */
function minutes(v: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim()); if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * (+(m[2] ?? 0) * 10080 + +(m[3] ?? 0) * 1440 + +(m[4] ?? 0) * 60 + +(m[5] ?? 0));
}
const text = (v: string): string => v.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? ' ' : c)).replace(/\s+/g, ' ').trim();

/** Applique une règle de répétition ; false si elle n'est pas prise en charge. */
function applyRule(e: CalEvent, rule: string, tz?: string): boolean {
  const r = Object.fromEntries(rule.toUpperCase().split(';').map(x => x.split('=') as [string, string]));
  const units: Record<string, CalEvent['repeat']> = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }, unit = units[r.FREQ];
  if (!unit) return false;
  const start = parseDay(e.date), dom = start.getDate(), days = r.BYDAY?.split(',').map(d => BY.indexOf(d));
  if (days && (unit !== 'week' && unit !== 'day' || days.includes(-1))) return false;
  // Le dernier jour des mois courts, tel que l'export l'écrit ; sinon, seulement le jour de départ.
  const last = r.BYSETPOS === '-1' && !!r.BYMONTHDAY && r.BYMONTHDAY.split(',').every(d => +d >= 28 && +d <= dom) && r.BYMONTHDAY.split(',').includes(String(dom));
  if ((r.BYMONTHDAY && r.BYMONTHDAY !== String(dom) && !last) || (r.BYSETPOS && !last) || (r.BYMONTH && (unit !== 'year' || r.BYMONTH !== String(start.getMonth() + 1))) || r.BYWEEKNO || r.BYYEARDAY || r.BYHOUR) return false;
  e.repeat = unit;
  if (+r.INTERVAL > 1) e.every = +r.INTERVAL;
  if (days) { if (unit === 'day' && e.every) { delete e.repeat; delete e.every; return false; } e.repeat = 'week'; e.days = days; }
  if (r.UNTIL) { const u = parseWhen(r.UNTIL, tz); if (u) e.until = u.day; }
  else if (+r.COUNT > 0) {
    let k = e.date;
    for (let n = 1, i = 0; n < +r.COUNT && i < 40_000; i++) { const x = addDays(e.date, i + 1); if (startsOn(e, x)) { n++; k = x; } }
    e.until = k;
  }
  return true;
}

export interface Imported { events: CalEvent[]; /** Séries dont la répétition n'est pas prise en charge : première date seulement. */ partial: number }

export function parseIcs(src: string): Imported {
  if (!/BEGIN:VCALENDAR/i.test(src)) throw new Error('ce fichier n’est pas un calendrier .ics');
  const lines = src.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events: CalEvent[] = [], moved: { uid: string; day: string }[] = [], stack: string[] = [];
  let ps: Prop[] = [], alarm: number | null = null, partial = 0;
  for (const l of lines) {
    const p = parseLine(l); if (!p) continue;
    if (p.name === 'BEGIN') { stack.push(p.value.trim().toUpperCase()); if (p.value.trim().toUpperCase() === 'VEVENT') { ps = []; alarm = null; } continue; }
    if (p.name === 'END') {
      const k = stack.pop(); if (k !== 'VEVENT') continue;
      const get = (n: string) => ps.find(x => x.name === n), s = get('DTSTART'), tz = s?.params.TZID, a = s && parseWhen(s.value, tz);
      const uid = get('UID')?.value.trim() || undefined, rid = get('RECURRENCE-ID'), r = rid && parseWhen(rid.value, rid.params.TZID);
      // Une occurrence déplacée ou annulée quitte sa série.
      if (r && uid) moved.push({ uid, day: r.day });
      if (!a || get('STATUS')?.value.toUpperCase() === 'CANCELLED') continue;
      const e: CalEvent = { id: newId(), date: a.day, time: a.time, title: text(get('SUMMARY')?.value ?? '').slice(0, 200) || 'Sans titre', remind: alarm };
      if (uid) e.uid = r ? `${uid}#${r.day}` : uid;
      const end = get('DTEND'), dur = get('DURATION');
      const z = end ? parseWhen(end.value, end.params.TZID)?.t : dur ? a.t + (minutes(dur.value) ?? 0) * 60_000 : undefined;
      // La fin d'une journée entière est le lendemain, non compris. Une soirée qui dépasse minuit reste sur un jour.
      if (z && z - a.t >= 86_400_000) { const to = dayKey(new Date(z - 60_000)); if (to > a.day) e.to = to; }
      const rule = get('RRULE');
      if (rule && !r && !applyRule(e, rule.value, tz)) partial++;
      const skip = ps.filter(x => x.name === 'EXDATE').flatMap(x => x.value.split(',').map(v => parseWhen(v, x.params.TZID)?.day)).filter((d): d is string => !!d);
      if (skip.length && e.repeat) e.skip = skip;
      events.push(e);
      continue;
    }
    if (stack.at(-1) === 'VEVENT') ps.push(p);
    if (stack.at(-1) === 'VALARM' && stack.at(-2) === 'VEVENT' && p.name === 'TRIGGER' && alarm === null && p.params.RELATED !== 'END') { const m = minutes(p.value); if (m !== null && m <= 0) alarm = -m; }
  }
  for (const m of moved) { const e = events.find(x => x.uid === m.uid && x.repeat); if (e) e.skip = [...(e.skip ?? []), m.day]; }
  return { events, partial };
}

/** Ajoute les événements importés ; un événement déjà importé est mis à jour, pas doublé. */
export function mergeEvents(old: CalEvent[], add: CalEvent[]): { events: CalEvent[]; added: number; updated: number } {
  const events = [...old]; let added = 0, updated = 0;
  for (const e of add) {
    const i = e.uid ? events.findIndex(x => (x.uid ?? `${x.id}@lumen-os`) === e.uid) : -1;
    if (i < 0) { events.push(e); added++; } else { events[i] = { ...e, id: events[i].id }; updated++; }
  }
  return { events, added, updated };
}

const escText = (s: string): string => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
/** Lignes de 75 octets au plus, comme le demande le format. */
function fold(l: string): string {
  const enc = new TextEncoder(); let out = '', n = 0;
  for (const c of l) { const b = enc.encode(c).length; if (n + b > 74) { out += '\r\n '; n = 1; } out += c; n += b; }
  return out;
}

export function toIcs(evs: CalEvent[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, ''), d = (k: string) => k.replace(/-/g, ''), out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lumen OS//Calendrier//FR'];
  for (const e of evs) {
    const at = (k: string) => (e.time ? `:${d(k)}T${e.time.replace(':', '')}00` : `;VALUE=DATE:${d(k)}`);
    out.push('BEGIN:VEVENT', `UID:${e.uid ?? `${e.id}@lumen-os`}`, `DTSTAMP:${stamp}`, `DTSTART${at(e.date)}`, `SUMMARY:${escText(e.title)}`);
    if (!e.time) out.push(`DTEND${at(addDays(e.to ?? e.date, 1))}`); else if (e.to) out.push(`DTEND:${d(addDays(e.to, 1))}T000000`);
    if (e.repeat) {
      const s = parseDay(e.date), day = s.getDate(), r = [`FREQ=${{ day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[e.repeat]}`];
      if (e.every) r.push(`INTERVAL=${e.every}`);
      if (e.days?.length) r.push(`BYDAY=${[...e.days].sort().map(i => BY[i]).join(',')}`);
      if (day > 28 && (e.repeat === 'month' || (e.repeat === 'year' && s.getMonth() === 1))) {
        if (e.repeat === 'year') r.push('BYMONTH=2');
        r.push(`BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',')}`, 'BYSETPOS=-1');
      }
      if (e.until) r.push(`UNTIL=${d(e.until)}${e.time ? 'T235959' : ''}`);
      out.push(`RRULE:${r.join(';')}`);
      if (e.skip?.length) out.push(`EXDATE${e.time ? '' : ';VALUE=DATE'}:${e.skip.map(k => at(k).split(':')[1]).join(',')}`);
    }
    if (e.remind != null) out.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escText(e.title)}`, `TRIGGER:-PT${e.remind}M`, 'END:VALARM');
    out.push('END:VEVENT');
  }
  return [...out, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
