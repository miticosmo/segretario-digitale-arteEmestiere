import type { CatalogItem, Unit } from './types';

/** Riga di catalog_items → CatalogItem di dominio. */
export function fromRow(r: Record<string, unknown>): CatalogItem {
  return {
    code: String(r.code), category: String(r.category), unit: r.unit as Unit,
    descrShort: String(r.descr_short), descrLong: String(r.descr_long),
    priceCents: Number(r.price_cents), minCents: r.price_min_cents as number | undefined,
    maxCents: r.price_max_cents as number | undefined, historyCount: Number(r.history_count ?? 0),
  };
}
