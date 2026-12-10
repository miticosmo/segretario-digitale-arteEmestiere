/**
 * Punteggio di un caso e aggregazione. Si valuta la BOZZA FINALE (dopo applyExtraction e prezzi di listino):
 * è ciò che il titolare vede, non la risposta grezza del modello.
 */
import type { CatalogItem, QuoteDraft, QuoteItem } from '../src/lib/domain/types';
import { totals } from '../src/lib/domain/money';
import { vatFor, DEFAULT_VAT_RULE } from '../src/lib/domain/vat';
import { align } from './align';
import { wilson, median, bootstrapMedianCI, type Rate } from './stats';
import type { GoldenCase } from './schema';
import { countsForGate } from './schema';

const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export interface CaseScore {
  id: string; categoria: string; difficolta: string[]; fonte: string; split: string; gate: boolean;
  expected: number; proposed: number; matched: number; missing: string[]; extra: string[];
  codeChecked: number; codeOk: number;
  qtyChecked: number; qtyOk: number; qtyErrors: string[];
  askExpected: number; askCaught: number;
  invented: string[];                 // voci in più + quantità inventate + testi vietati
  dupExpected: number; dupFlagged: number;
  clientChecked: number; clientOk: number; clientErrors: string[];
  euro: { expectedCents: number; proposedCents: number; absCents: number; pct: number } | null;
  /** per il rapporto: quale voce di listino ha scelto il sistema per ogni voce attesa, e a che prezzo */
  chosen: string[];
}

/** Totale atteso con lo stesso listino: prezzo detto, altrimenti prezzo del primo codice ammesso. Null se incalcolabile. */
export function expectedTotalCents(c: GoldenCase, catalog: CatalogItem[]): number | null {
  const items: QuoteItem[] = [];
  for (const v of c.atteso.voci) {
    if (v.qta == null) return null;
    const cents = v.prezzo_dettato != null ? Math.round(v.prezzo_dettato * 100) : catalog.find((x) => x.code === v.codici_ammessi?.[0])?.priceCents;
    if (cents == null) return null;
    items.push({ id: v.descr, catalogCode: null, descr: v.descr, unit: v.unita, qty: v.qta, priceCents: cents,
      vatRate: vatFor(DEFAULT_VAT_RULE, c.atteso.tipo_cliente ?? null), priceSource: 'listino', evidence: '', needsCheck: false, uncertainNumber: false });
  }
  return totals(items).totalCents;
}

export function scoreCase(c: GoldenCase, draft: QuoteDraft, catalog: CatalogItem[]): CaseScore {
  const E = c.atteso.voci, P = draft.items;
  const a = align(E, P);
  const label = (it: QuoteItem) => `${it.descr.split(/[.;]/)[0]!.slice(0, 50)} (${it.qty ?? '—'} ${it.unit})`;
  const s: CaseScore = {
    id: c.id, categoria: c.categoria, difficolta: c.difficolta, fonte: c.fonte, split: c.split, gate: countsForGate(c),
    expected: E.length, proposed: P.length, matched: a.pairs.length,
    missing: a.missing.map((i) => E[i]!.descr), extra: a.extra.map((j) => label(P[j]!)),
    codeChecked: 0, codeOk: 0, qtyChecked: 0, qtyOk: 0, qtyErrors: [], askExpected: 0, askCaught: 0,
    invented: a.extra.map((j) => `voce in più: ${label(P[j]!)}`), dupExpected: 0, dupFlagged: 0,
    clientChecked: 0, clientOk: 0, clientErrors: [], euro: null, chosen: [],
  };
  const pairOf = new Map(a.pairs.map((x) => [x.e, x.p]));
  E.forEach((e, i) => {
    const p = pairOf.has(i) ? P[pairOf.get(i)!]! : null;
    if (e.richiede_scelta) { s.dupExpected++; if (p?.mergeParts) s.dupFlagged++; }
    if (e.qta == null) { s.askExpected++; if (p && p.qty == null) s.askCaught++; }
    if (!p) return;
    s.chosen.push(`${e.descr} → ${p.catalogCode ?? 'voce libera'} · ${p.qty ?? '—'} ${p.unit} × ${p.priceCents == null ? '—' : (p.priceCents / 100).toFixed(2) + ' €'}`);
    if (e.codici_ammessi === null) { s.codeChecked++; if (p.catalogCode == null) s.codeOk++; }
    else if (e.codici_ammessi.length) { s.codeChecked++; if (p.catalogCode && e.codici_ammessi.includes(p.catalogCode)) s.codeOk++; }
    if (e.qta != null) {
      s.qtyChecked++;
      if (p.qty != null && Math.abs(p.qty - e.qta) <= 0.01 && p.unit === e.unita) s.qtyOk++;
      else s.qtyErrors.push(`${e.descr}: attesi ${e.qta} ${e.unita}, proposti ${p.qty ?? '—'} ${p.unit}`);
    } else if (p.qty != null) s.invented.push(`quantità inventata: ${e.descr} = ${p.qty} ${p.unit} (non detta)`);
  });
  for (const v of c.atteso.vietate) for (const it of P) if (norm(it.descr).includes(norm(v))) s.invented.push(`testo vietato «${v}» in: ${label(it)}`);
  const exp = c.atteso.cliente;
  for (const k of ['nome', 'citta', 'indirizzo', 'telefono'] as const) {
    if (exp[k] == null) continue;
    s.clientChecked++;
    const got = draft.client[k] ?? '';
    const ok = k === 'telefono' ? got.replace(/\D/g, '').endsWith(exp[k]!.replace(/\D/g, '')) && got.replace(/\D/g, '').length > 5 : norm(got) === norm(exp[k]);
    if (ok) s.clientOk++; else s.clientErrors.push(`${k}: atteso «${exp[k]}», proposto «${got}»`);
  }
  if (c.atteso.tipo_cliente !== undefined) {
    s.clientChecked++;
    if (draft.clientType === c.atteso.tipo_cliente) s.clientOk++; else s.clientErrors.push(`tipo cliente: atteso ${c.atteso.tipo_cliente}, proposto ${draft.clientType}`);
  }
  const et = expectedTotalCents(c, catalog);
  if (et != null && et > 0) {
    const pt = totals(P).totalCents;
    s.euro = { expectedCents: et, proposedCents: pt, absCents: Math.abs(pt - et), pct: Math.abs(pt - et) / et };
  }
  return s;
}

export interface Aggregate {
  cases: number; items: number;
  precision: Rate; recall: Rate; f1: number | null;
  qtyExact: Rate; askCaught: Rate; catalogCode: Rate; client: Rate; duplicatesFlagged: Rate;
  inventedTotal: number; inventedCases: Rate;
  euro: { n: number; medianPct: number | null; ci: { lo: number | null; hi: number | null }; maxPct: number | null; over10: number };
  stability: Rate | null;
}

export function aggregate(scores: CaseScore[], stableFlags?: boolean[]): Aggregate {
  const sum = (f: (s: CaseScore) => number) => scores.reduce((t, s) => t + f(s), 0);
  const matched = sum((s) => s.matched), prop = sum((s) => s.proposed), exp = sum((s) => s.expected);
  const precision = wilson(matched, prop), recall = wilson(matched, exp);
  const f1 = precision.rate != null && recall.rate != null && precision.rate + recall.rate > 0 ? (2 * precision.rate * recall.rate) / (precision.rate + recall.rate) : null;
  const pcts = scores.filter((s) => s.euro).map((s) => s.euro!.pct);
  return {
    cases: scores.length, items: exp, precision, recall, f1,
    qtyExact: wilson(sum((s) => s.qtyOk), sum((s) => s.qtyChecked)),
    askCaught: wilson(sum((s) => s.askCaught), sum((s) => s.askExpected)),
    catalogCode: wilson(sum((s) => s.codeOk), sum((s) => s.codeChecked)),
    client: wilson(sum((s) => s.clientOk), sum((s) => s.clientChecked)),
    duplicatesFlagged: wilson(sum((s) => s.dupFlagged), sum((s) => s.dupExpected)),
    inventedTotal: sum((s) => s.invented.length),
    inventedCases: wilson(scores.filter((s) => s.invented.length > 0).length, scores.length),
    euro: { n: pcts.length, medianPct: median(pcts), ci: bootstrapMedianCI(pcts), maxPct: pcts.length ? Math.max(...pcts) : null, over10: pcts.filter((p) => p > 0.1).length },
    stability: stableFlags ? wilson(stableFlags.filter(Boolean).length, stableFlags.length) : null,
  };
}

/** Soglie della beta (da confermare con il titolare). Valutate solo sui casi che contano (verifica, dati veri). */
export const GATE = { inventedMax: 0, qtyExactLo: 0.90, qtyExact: 0.95, askCaught: 0.90, euroMedianPct: 0.02, euroMaxPct: 0.10, minItems: 50 } as const;

export function gate(a: Aggregate): { verdict: 'superato' | 'non superato' | 'dati insufficienti'; reasons: string[] } {
  if (a.items < GATE.minItems) return { verdict: 'dati insufficienti', reasons: [`servono almeno ${GATE.minItems} voci attese su dati veri del set di verifica (ora ${a.items})`] };
  const r: string[] = [];
  if (a.inventedTotal > GATE.inventedMax) r.push(`${a.inventedTotal} invenzioni (ammesse ${GATE.inventedMax})`);
  if ((a.qtyExact.rate ?? 0) < GATE.qtyExact || (a.qtyExact.lo ?? 0) < GATE.qtyExactLo) r.push('quantità esatte sotto soglia');
  if ((a.askCaught.rate ?? 1) < GATE.askCaught) r.push('misure mancanti intercettate sotto soglia');
  if ((a.euro.medianPct ?? 0) > GATE.euroMedianPct || (a.euro.maxPct ?? 0) > GATE.euroMaxPct) r.push('errore in euro oltre soglia');
  return { verdict: r.length ? 'non superato' : 'superato', reasons: r };
}

/** Firma normalizzata di una bozza, per misurare la stabilità tra ripetizioni. */
export function draftSignature(d: QuoteDraft): string {
  return JSON.stringify({ c: [norm(d.client.nome), norm(d.client.citta), d.clientType],
    v: d.items.map((i) => `${i.catalogCode ?? norm(i.descr).slice(0, 40)}|${i.qty ?? '-'}|${i.unit}`).sort() });
}
