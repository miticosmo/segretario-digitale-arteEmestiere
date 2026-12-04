import type { CatalogItem, QuoteDraft, QuoteItem, Unit } from './types';
import { UNITS, CLIENT_TYPES } from './types';
import type { Extraction } from '../ai/schema';
import { parseQty } from './numbers';
import { breveOf } from './text';
import { dedupe } from './dedupe';
import { type VatRule, vatFor } from './vat';

const SPOKEN: Record<Unit, string> = { Mq: 'metri quadri', Ml: 'metri lineari', 'A corpo': 'a corpo', gg: 'giorni', 'Q.tà': 'pezzi', Pezzo: 'pezzi' };
const newId = () => globalThis.crypto.randomUUID();
const asUnit = (u: string, fb: Unit): Unit => (UNITS as readonly string[]).includes(u) ? (u as Unit) : fb;

/** Voce del modello → voce dell'app. Prezzo: dettato (da verificare) oppure listino; MAI dal modello. */
function toItem(x: Extraction['voci'][number], catalog: Map<string, CatalogItem>) {
  const c = x.catalogo_id ? catalog.get(x.catalogo_id) : undefined;
  const descr = c ? c.descrLong : (x.descr_libera ?? '').slice(0, 800);
  if (!descr.trim()) return null;
  const q = parseQty(x.qta), pd = parseQty(x.prezzo_dettato);
  const unreadable = x.qta != null && x.qta !== '' && (q == null || q <= 0);
  const unit = c ? c.unit : asUnit(x.unita, 'Mq');
  const item: Omit<QuoteItem, 'id' | 'vatRate'> = {
    catalogCode: c ? c.code : null, descr, unit,
    qty: q != null && q > 0 ? q : null,
    priceCents: pd != null && pd >= 0 ? Math.round(pd * 100) : c ? c.priceCents : null,
    priceSource: pd != null && pd >= 0 ? 'dettato' : 'listino',
    evidence: (x.evidenza ?? '').slice(0, 200), needsCheck: true, uncertainNumber: x.numero_incerto === true,
  };
  return { item, unreadable };
}

export interface MergeResult { draft: QuoteDraft; added: number; changed: number; removed: number; notes: string[] }

/** Applica un'estrazione allo stato: voci confermate intoccabili salvo correzione esplicita,
 *  proposte non confermate sostituite, doppioni gestiti, domande automatiche per misure illeggibili. */
export function applyExtraction(draft: QuoteDraft, ex: Extraction, catalogList: CatalogItem[], vat: VatRule): MergeResult {
  const catalog = new Map(catalogList.map((c) => [c.code, c]));
  const byId = new Map(draft.items.map((v) => [v.id, v]));
  const removedIds = new Set(ex.rimosse);
  const clientType = ex.tipo_cliente && (CLIENT_TYPES as readonly string[]).includes(ex.tipo_cliente) ? ex.tipo_cliente : draft.clientType;
  const autoQ: string[] = [];
  const ask = (it: { unit: Unit; descr: string }) => autoQ.push(`Quanti ${SPOKEN[it.unit]} di ${breveOf(it.descr).toLowerCase()}?`);

  const next: QuoteItem[] = [];
  for (const v of draft.items) if (!v.needsCheck && !removedIds.has(v.id)) next.push({ ...v });
  const nextById = new Map(next.map((v) => [v.id, v]));
  let added = 0, changed = 0;
  const seen = new Set<string>();
  for (const x of ex.voci) {
    const prev = x.id ? byId.get(x.id) : undefined;
    if (prev && !prev.needsCheck) {                                  // voce confermata
      const cur = nextById.get(prev.id);
      if (!cur || seen.has(prev.id)) continue; seen.add(prev.id);
      if (x.modificata === true) { const r = toItem(x, catalog); if (r) { if (r.unreadable) ask(r.item); Object.assign(cur, r.item); changed++; } }
      continue;
    }
    if (prev && removedIds.has(prev.id)) continue;
    const r = toItem(x, catalog); if (!r) continue;
    if (r.unreadable) ask(r.item);
    next.push({ ...r.item, id: newId(), vatRate: prev ? prev.vatRate : vatFor(vat, clientType) }); added++;
  }
  const removed = [...removedIds].filter((id) => byId.has(id)).length;
  const dd = dedupe(next);
  const client = { ...draft.client };
  (['nome', 'indirizzo', 'citta', 'telefono'] as const).forEach((k) => {
    const val = ex.cliente[k]; if (val && val.trim() && !client[k].trim()) client[k] = val.trim().slice(0, 120);
  });
  return {
    draft: { ...draft, client, clientType, subject: draft.subject || (ex.oggetto ?? '').slice(0, 200),
      items: dd.items, questions: [...new Set([...ex.domande.map((d) => d.trim()).filter(Boolean), ...autoQ])].slice(0, 6) },
    added, changed, removed, notes: dd.notes,
  };
}
