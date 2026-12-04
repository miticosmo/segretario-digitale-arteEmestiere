import type { CatalogItem } from './types';

/** Modifiche dell'utente a una voce del listino incluso (si salvano solo le differenze). */
export interface CatalogEdit { priceCents?: number; descrShort?: string; descrLong?: string; active?: boolean }

/** Listino effettivo = incluso + modifiche + voci aggiunte. `onlyActive` per riconoscimento e proposte. */
export function applyCatalogEdits(base: CatalogItem[], edits: Record<string, CatalogEdit>, extra: CatalogItem[], onlyActive = false): CatalogItem[] {
  const all = [...base.map((c) => ({ ...c, ...(edits[c.code] ?? {}) })), ...extra.map((c) => ({ ...c, custom: true }))];
  return onlyActive ? all.filter((c) => c.active !== false) : all;
}
