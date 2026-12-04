import { readFileSync } from 'node:fs';
import type { CatalogItem, QuoteDraft, Unit } from '@/lib/domain/types';
import { breveOf } from '@/lib/domain/text';
import type { Extraction } from '@/lib/ai/schema';

const UNIT: Record<string, Unit> = { mq: 'Mq', ml: 'Ml', 'a corpo': 'A corpo', gg: 'gg', cad: 'Q.tà', pezzo: 'Pezzo' };
const raw = JSON.parse(readFileSync('supabase/seed/catalogo.json', 'utf8')) as { voci_tipo: Array<Record<string, any>> };
export const CATALOG: CatalogItem[] = raw.voci_tipo.map((v) => ({
  code: v.id, category: v.cat, unit: UNIT[v.unita] ?? 'Mq', descrShort: breveOf(v.descr), descrLong: v.descr,
  priceCents: Math.round(v.prezzo * 100), minCents: Math.round(v.min * 100), maxCents: Math.round(v.max * 100), historyCount: v.n,
}));
export const EMPTY: QuoteDraft = { client: { nome: '', indirizzo: '', citta: '', telefono: '' }, clientType: null, subject: '', items: [], questions: [] };

type V = Extraction['voci'][number];
export const V = (o: Partial<V> = {}): V => ({ id: null, catalogo_id: 'v001', descr_libera: null, unita: 'Mq', qta: 100,
  numero_incerto: false, prezzo_dettato: null, evidenza: 'x', confermata: false, modificata: false, ...o });
export const X = (voci: V[], o: Partial<Extraction> = {}): Extraction => ({ trascrizione: '', oggetto: null, tipo_cliente: null,
  cliente: { nome: null, indirizzo: null, citta: null, telefono: null }, voci, rimosse: [], domande: [], ...o });
