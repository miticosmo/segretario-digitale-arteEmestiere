import seed from '../../../supabase/seed/catalogo.json';
import type { CatalogItem, Unit } from './types';
import { breveOf } from './text';

const UNIT: Record<string, Unit> = { mq: 'Mq', ml: 'Ml', 'a corpo': 'A corpo', gg: 'gg', cad: 'Q.tà', pezzo: 'Pezzo' };
type SeedRow = { id: string; cat: string; unita: string; prezzo: number; min: number; max: number; n: number; descr: string; descr_breve?: string };

/** Catalogo incluso nell'app (94 voci dai preventivi reali): usato in modalità demo e come base per l'import. */
export const SEED_CATALOG: CatalogItem[] = (seed as { voci_tipo: SeedRow[] }).voci_tipo.map((v) => ({
  code: v.id, category: v.cat, unit: UNIT[v.unita] ?? 'Mq',
  descrShort: v.descr_breve ?? breveOf(v.descr), descrLong: v.descr,
  priceCents: Math.round(v.prezzo * 100), minCents: Math.round(v.min * 100), maxCents: Math.round(v.max * 100), historyCount: v.n,
}));
