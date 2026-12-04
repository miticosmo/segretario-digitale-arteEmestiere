import type { Discount, QuoteItem } from './types';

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

export interface Totals { subCents: number; discountCents: number; baseCents: number; vatCents: number; totalCents: number;
  byVat: Array<{ rate: number; subCents: number; baseCents: number; vatCents: number }> }

/** Totali con sconto facoltativo. Senza sconto coincide con totals() (IVA per riga, come nei modelli Excel).
 *  Con sconto: lo sconto si ripartisce tra le aliquote in proporzione all'imponibile (resti al più grande),
 *  poi l'IVA si calcola per aliquota sull'imponibile scontato. Tutto in centesimi interi. */
export function totalsWithDiscount(items: QuoteItem[], discount?: Discount | null): Totals {
  const groups = new Map<number, { sub: number; lineVat: number }>();
  for (const it of items) {
    const c = lineCalc(it); if (!c.ok) continue;
    const g = groups.get(it.vatRate) ?? { sub: 0, lineVat: 0 }; g.sub += c.subCents; g.lineVat += c.vatCents; groups.set(it.vatRate, g);
  }
  const rates = [...groups.keys()].sort((a, b) => b - a);
  const sub = rates.reduce((a, r) => a + groups.get(r)!.sub, 0);
  let disc = 0;
  if (discount && discount.value > 0 && sub > 0) {
    disc = discount.kind === 'pct' ? Math.round((sub * Math.min(discount.value, 100)) / 100) : Math.min(Math.round(discount.value * 100), sub);
  }
  // ripartizione proporzionale dello sconto (metodo dei resti maggiori)
  const share = rates.map((r) => { const exact = sub ? (disc * groups.get(r)!.sub) / sub : 0; return { r, fl: Math.floor(exact), rem: exact - Math.floor(exact) }; });
  let left = disc - share.reduce((a, x) => a + x.fl, 0);
  [...share].sort((a, b) => b.rem - a.rem).forEach((x) => { if (left > 0) { x.fl++; left--; } });
  const byVat = rates.map((r) => {
    const g = groups.get(r)!, d = share.find((x) => x.r === r)!.fl, base = g.sub - d;
    return { rate: r, subCents: g.sub, baseCents: base, vatCents: disc ? Math.round((base * r) / 100) : g.lineVat };
  });
  const vat = byVat.reduce((a, x) => a + x.vatCents, 0);
  return { subCents: sub, discountCents: disc, baseCents: sub - disc, vatCents: vat, totalCents: sub - disc + vat, byVat };
}
