/** Moteur de la calculatrice, sans DOM. Touches : chiffres, ',', 'C', '±', '%', '÷', '×', '−', '+', '⌫', '='. */
export type Op = '÷' | '×' | '−' | '+';

/** Arrondi à 12 chiffres significatifs pour masquer les erreurs de virgule flottante ; non fini → « Erreur ». */
export const fmt = (x: number): string => !isFinite(x) ? 'Erreur' : String(+x.toPrecision(12));

export class Calculator {
  /** Saisie en cours (point décimal interne). */
  cur = '0';
  /** Premier opérande et opération en attente. */
  a: number | null = null;
  op: Op | null = null;
  /** La prochaine saisie de chiffre remplace cur. */
  fresh = true;
  /** Calcul complet affiché juste après « = ». */
  private done: string | null = null;

  private calc(): number {
    const a = this.a!, b = parseFloat(this.cur), op = this.op;
    return op === '+' ? a + b : op === '−' ? a - b : op === '×' ? a * b : b === 0 ? NaN : a / b;
  }

  press(k: string): void {
    this.done = null;
    if (this.cur === 'Erreur' && k !== 'C') { this.cur = '0'; this.a = null; this.op = null; this.fresh = true; }
    if (/\d/.test(k)) { if (this.fresh) { this.cur = k; this.fresh = false; } else this.cur = this.cur === '0' ? k : this.cur + k; }
    else if (k === ',') { if (this.fresh) { this.cur = '0.'; this.fresh = false; } else if (!this.cur.includes('.')) this.cur += '.'; }
    else if (k === 'C') { this.cur = '0'; this.a = null; this.op = null; this.fresh = true; }
    else if (k === '⌫') { if (!this.fresh) { this.cur = this.cur.length > 1 ? this.cur.slice(0, -1) : '0'; if (this.cur === '-') this.cur = '0'; } }
    else if (k === '±') { this.cur = fmt(-parseFloat(this.cur)); }
    else if (k === '%') { this.cur = fmt(this.a != null && this.op && '+−'.includes(this.op) ? this.a * parseFloat(this.cur) / 100 : parseFloat(this.cur) / 100); this.fresh = true; }
    else if (k.length === 1 && '÷×−+'.includes(k)) {
      if (this.op && !this.fresh) { this.a = this.calc(); this.cur = fmt(this.a); } else this.a = parseFloat(this.cur);
      this.op = k as Op; this.fresh = true;
    }
    else if (k === '=') {
      if (this.op) {
        const e = fmt(this.a!).replace('.', ',') + ' ' + this.op + ' ' + this.cur.replace('.', ',') + ' =';
        this.cur = fmt(this.calc()); this.a = null; this.op = null; this.fresh = true; this.done = e;
      }
    }
  }

  /** Grand affichage (virgule décimale). */
  get main(): string { return this.cur.replace('.', ','); }
  /** Ligne du dessus : opération en attente, ou calcul complet après « = ». */
  get expr(): string {
    if (this.done != null) return this.done;
    return this.a != null && this.op ? fmt(this.a).replace('.', ',') + ' ' + this.op : '';
  }
}
