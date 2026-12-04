import type { QuoteItem } from './types';

export interface LineCalc { subCents: number; vatCents: number; ok: boolean }

/** Subtotale riga = prezzo × quantità, arrotondato per riga; IVA per riga. Come nei modelli Excel. */
export function lineCalc(it: Pick<QuoteItem, 'priceCents' | 'qty' | 'vatRate'>): LineCalc {
  const { priceCents: p, qty: q } = it;
  if (p == null || q == null || p < 0 || q <= 0) return { subCents: 0, vatCents: 0, ok: false };
  const subCents = Math.round(p * q);
  const vatCents = Math.round((subCents * it.vatRate) / 100);
  return { subCents, vatCents, ok: true };
}

export function totals(items: QuoteItem[]) {
  let sub = 0, vat = 0;
  for (const it of items) { const c = lineCalc(it); sub += c.subCents; vat += c.vatCents; }
  return { subCents: sub, vatCents: vat, totalCents: sub + vat };
}

/** Problemi bloccanti: senza questi risolti il preventivo non si genera. */
export function hardIssues(it: QuoteItem): string[] {
  const a: string[] = [];
  if (!it.descr.trim()) a.push('manca la descrizione');
  if (it.qty == null || it.qty <= 0) a.push('manca la quantità');
  if (it.priceCents == null || it.priceCents < 0) a.push('manca il prezzo');
  return a;
}
