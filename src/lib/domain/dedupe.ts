import type { QuoteItem } from './types';
import { fmtNum } from './numbers';

/** Doppioni (stessa voce di catalogo e stessa unità): mai sommati in silenzio.
 *  Una voce confermata non viene toccata; due proposte con misure diverse vengono
 *  unite con la scelta "Tieni A / Tieni B / Somma" (mergeParts). */
export function dedupe(list: QuoteItem[]): { items: QuoteItem[]; notes: string[] } {
  const out: QuoteItem[] = [], notes: string[] = [], groups = new Map<string, QuoteItem>();
  for (const v of list) {
    if (!v.catalogCode) { out.push(v); continue; }
    const k = `${v.catalogCode}|${v.unit}`, base = groups.get(k);
    if (!base) { groups.set(k, v); out.push(v); continue; }
    const qa = base.qty, qb = v.qty;
    if (qb == null || qa === qb) {
      if (base.needsCheck) base.evidence = [base.evidence, v.evidence].filter(Boolean).join(' / ');
      notes.push('doppione identico unito'); continue;
    }
    if (qa == null && base.needsCheck) { base.qty = qb; base.evidence = v.evidence || base.evidence; notes.push('doppione unito'); continue; }
    if (base.needsCheck && v.needsCheck && qa != null) {
      const sum = Math.round((qa + qb) * 100) / 100;
      base.qty = sum; base.mergeParts = [qa, qb];
      base.mergeNote = `Unite 2 voci uguali: ${fmtNum(qa)} + ${fmtNum(qb)} ${base.unit}. Stessa lavorazione detta due volte o due zone diverse?`;
      notes.push('voci uguali unite (da verificare)'); continue;
    }
    out.push(v); notes.push('possibile doppione da controllare');
  }
  return { items: out, notes: [...new Set(notes)] };
}
