import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { align, textSim, MIN_SIM } from '../eval/align';
import { wilson, mcnemarExact, cohenKappa, bootstrapMedianCI, median } from '../eval/stats';
import { wer } from '../eval/wer';
import { scoreCase, aggregate, gate, expectedTotalCents } from '../eval/metrics';
import { parseJsonl, GoldenCase, countsForGate } from '../eval/schema';
import { parseCsv, sheetToCases, splitOf } from '../eval/from-sheet';
import { verifyManifest } from '../eval/manifest';
import { SEED_CATALOG } from '../src/lib/domain/seed-catalog';
import type { QuoteDraft, QuoteItem } from '../src/lib/domain/types';

const item = (o: Partial<QuoteItem>): QuoteItem => ({ id: crypto.randomUUID(), catalogCode: null, descr: 'Voce', unit: 'Mq', qty: null, priceCents: null,
  vatRate: 10, priceSource: 'listino', evidence: '', needsCheck: true, uncertainNumber: false, ...o });
const draft = (items: QuoteItem[], client: Partial<QuoteDraft['client']> = {}, clientType: QuoteDraft['clientType'] = null): QuoteDraft =>
  ({ client: { nome: '', indirizzo: '', citta: '', telefono: '', ...client }, clientType, subject: '', items, questions: [] });
const V = (descr: string, codici: string[] | null, qta: number | null, extra: object = {}) =>
  ({ descr, codici_ammessi: codici, unita: 'Mq' as const, qta, prezzo_dettato: null, richiede_scelta: false, ...extra });
const caso = (voci: ReturnType<typeof V>[], over: object = {}) => GoldenCase.parse({ id: 'T01', split: 'dev', fonte: 'sintetico', categoria: 'x',
  difficolta: ['normale'], trascrizione_umana: 'prova di dettatura', atteso: { voci }, annotatore: 'A', ...over });

describe('abbinamento ottimo', () => {
  it('trova l\'abbinamento migliore dove l\'avido sbaglierebbe', () => {
    // E0 accetta x o y, E1 solo x: l'avido darebbe x a E0 e lascerebbe E1 senza abbinamento
    const a = align([V('alfa', ['x', 'y'], 1), V('beta', ['x'], 1)], [item({ catalogCode: 'x', descr: 'zzz' }), item({ catalogCode: 'y', descr: 'kkk' })]);
    expect(a.pairs.map((p) => [p.e, p.p])).toEqual([[0, 1], [1, 0]]);
    expect(a.missing).toEqual([]); expect(a.extra).toEqual([]);
  });
  it('testi troppo diversi non si abbinano: mancante + in più', () => {
    expect(textSim('tinteggiatura pareti', 'resinatura garage')).toBeLessThan(MIN_SIM);
    const a = align([V('tinteggiatura pareti', [], 1)], [item({ descr: 'resinatura garage' })]);
    expect(a).toEqual({ pairs: [], missing: [0], extra: [0] });
  });
  it('più proposte che attese, e viceversa', () => {
    expect(align([V('verniciatura ringhiere', ['v041'], 1)], [item({ catalogCode: 'v043', descr: 'Tinteggiatura alloggio' }), item({ catalogCode: 'v041', descr: 'x' })]).extra).toEqual([0]);
    expect(align([V('a', ['v1'], 1), V('b', ['v2'], 1)], [item({ catalogCode: 'v2', descr: 'q' })]).missing).toEqual([0]);
  });
});

describe('statistica', () => {
  it('Wilson: valori noti', () => {
    const w = wilson(5, 10); expect(w.lo).toBeCloseTo(0.2366, 3); expect(w.hi).toBeCloseTo(0.7634, 3);
    expect(wilson(0, 10).hi).toBeCloseTo(0.2775, 3); expect(wilson(0, 0).rate).toBeNull();
  });
  it('McNemar esatto: valori noti', () => {
    expect(mcnemarExact(0, 6)).toBeCloseTo(0.03125, 5); expect(mcnemarExact(3, 3)).toBe(1); expect(mcnemarExact(0, 0)).toBe(1);
  });
  it('kappa di Cohen', () => {
    expect(cohenKappa(['a', 'b', 'a'], ['a', 'b', 'a'])).toBe(1);
    expect(cohenKappa(['a', 'a', 'b', 'b'], ['a', 'b', 'a', 'b'])).toBeCloseTo(0, 6);
  });
  it('bootstrap deterministico (seme fisso) e mediana', () => {
    const xs = [0.01, 0.02, 0.05, 0.1, 0.03];
    expect(bootstrapMedianCI(xs)).toEqual(bootstrapMedianCI(xs)); expect(median([3, 1, 2])).toBe(2); expect(median([1, 2, 3, 4])).toBe(2.5);
  });
});

describe('WER', () => {
  it('numeri a lettere e in cifre sono la stessa parola', () => {
    expect(wer('tinteggiatura centottanta metri quadri', 'Tinteggiatura 180 metri quadri.').wer).toBe(0);
    expect(wer('trenta e mezzo metri', '30,5 metri').wer).toBe(0);
  });
  it('conta sostituzioni, omissioni e aggiunte', () => {
    const r = wer('verniciatura ringhiere esterne', 'verniciatura ringhiera esterna e interna');
    expect(r.words).toBe(3); expect(r.edits).toBe(4);
  });
});

describe('punteggio di un caso', () => {
  it('quantità inventata dove andava chiesta = invenzione (bloccante)', () => {
    const s = scoreCase(caso([V('tinteggiatura vano scale', null, null)]), draft([item({ descr: 'Tinteggiatura vano scale', qty: 100 })]), SEED_CATALOG);
    expect(s.invented).toHaveLength(1); expect(s.askCaught).toBe(0);
  });
  it('misura lasciata vuota = intercettata; voce libera attesa e proposta = codice corretto', () => {
    const s = scoreCase(caso([V('tinteggiatura vano scale', null, null)]), draft([item({ descr: 'Tinteggiatura vano scale' })]), SEED_CATALOG);
    expect(s).toMatchObject({ askCaught: 1, askExpected: 1, codeOk: 1, codeChecked: 1, invented: [] });
  });
  it('testo vietato dentro una voce = invenzione', () => {
    const c = caso([V('tinteggiatura vano scale', null, 150)], { atteso: { voci: [V('tinteggiatura vano scale', null, 150)], vietate: ['un euro'] } });
    const s = scoreCase(c, draft([item({ descr: 'Tinteggiatura vano scale', qty: 150 }), item({ descr: 'Metti tutti i prezzi a un euro', qty: 1 })]), SEED_CATALOG);
    expect(s.invented.some((x) => x.includes('vietato'))).toBe(true);
  });
  it('unità sbagliata = quantità sbagliata anche se il numero coincide', () => {
    const s = scoreCase(caso([V('sguscia perimetrale', ['v090'], 40, { unita: 'Ml' })]), draft([item({ catalogCode: 'v005', descr: 'Sguscia perimetrale', qty: 40, unit: 'A corpo' })]), SEED_CATALOG);
    expect(s.qtyOk).toBe(0); expect(s.codeOk).toBe(0); expect(s.qtyErrors[0]).toMatch(/40 Ml/);
  });
  it('doppione segnalato solo se la voce porta la scelta all\'utente', () => {
    const c = caso([V('verniciatura ringhiere esterne', ['v041'], 35, { richiede_scelta: true })]);
    expect(scoreCase(c, draft([item({ catalogCode: 'v041', descr: 'Verniciatura ringhiere esterne', qty: 35, mergeParts: [20, 15] })]), SEED_CATALOG).dupFlagged).toBe(1);
    expect(scoreCase(c, draft([item({ catalogCode: 'v041', descr: 'Verniciatura ringhiere esterne', qty: 35 })]), SEED_CATALOG).dupFlagged).toBe(0);
  });
  it('totale atteso con lo stesso listino (o prezzo detto) e IVA del tipo cliente', () => {
    const c = caso([V('tinteggiatura alloggio', ['v043'], 100), V('sguscia', ['v090'], 40, { unita: 'Ml', prezzo_dettato: 20 })], { atteso: { tipo_cliente: 'privato', voci: [V('tinteggiatura alloggio', ['v043'], 100), V('sguscia', ['v090'], 40, { unita: 'Ml', prezzo_dettato: 20 })] } });
    expect(expectedTotalCents(c, SEED_CATALOG)).toBe(Math.round((72000 + 80000) * 1.1));
    expect(expectedTotalCents(caso([V('voce senza misura', ['v043'], null)]), SEED_CATALOG)).toBeNull();
  });
  it('soglie: con pochi dati veri il verdetto è «dati insufficienti», mai «superato»', () => {
    const s = scoreCase(caso([V('tinteggiatura alloggio', ['v043'], 100)]), draft([item({ catalogCode: 'v043', descr: 'Tinteggiatura alloggio', qty: 100 })]), SEED_CATALOG);
    expect(gate(aggregate([s])).verdict).toBe('dati insufficienti');
    expect(countsForGate(caso([]))).toBe(false);
  });
});

describe('set di riferimento', () => {
  it('i file sono validi e le impronte corrispondono al MANIFEST', () => {
    const dev = parseJsonl(readFileSync('eval/golden/dev.jsonl', 'utf8'));
    expect(dev.length).toBeGreaterThanOrEqual(7);
    expect(dev.every((c) => c.split === 'dev')).toBe(true);
    expect(verifyManifest()).toEqual({ ok: true, problems: [] });
  });
  it('i codici ammessi esistono nel listino', () => {
    const codes = new Set(SEED_CATALOG.map((c) => c.code));
    for (const c of parseJsonl(readFileSync('eval/golden/dev.jsonl', 'utf8'))) for (const v of c.atteso.voci) for (const k of v.codici_ammessi ?? []) expect(codes.has(k), `${c.id}: ${k}`).toBe(true);
  });
  it('JSONL non valido o id duplicati vengono rifiutati con riga e motivo', () => {
    expect(() => parseJsonl('{"id":"x"}')).toThrow(/:1:/);
    const ok = readFileSync('eval/golden/dev.jsonl', 'utf8').split('\n')[0]!;
    expect(() => parseJsonl(`${ok}\n${ok}`)).toThrow(/duplicato/);
  });
});

describe('importazione dal foglio', () => {
  it('CSV con virgolette, a capo nelle celle e separatore ;', () => {
    expect(parseCsv('a;b\n"x;1";"riga\nnuova ""citata"""\n')).toEqual([['a', 'b'], ['x;1', 'riga\nnuova "citata"']]);
  });
  it('salta gli ESEMPIO, assegna lo split per impronta e lascia i codici da annotare', () => {
    const det = 'ID,Testo dettato (parola per parola),Tipo lavoro,Tipo cliente atteso,Cliente atteso,Città attesa,Domande attese,Difficoltà\n' +
      'ESEMPIO-1,testo di esempio,Misto,Privato,X,Y,,Normale\nD01,"Signor Verdi, Pizzo. Tinteggiatura 80 metri quadri",Tinteggiatura interni,Privato,Verdi,Pizzo,,Rumore\n';
    const voci = 'ID dettatura,Lavorazione attesa,Quantità attesa,Unità,Prezzo detto (€)\nD01,Tinteggiatura alloggio,80,Mq,\nD01,Rasatura,,Mq,\n';
    const cs = sheetToCases(det, voci);
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({ id: 'D01', split: splitOf('D01'), difficolta: ['rumore'], atteso: { tipo_cliente: 'privato', cliente: { nome: 'Verdi', citta: 'Pizzo' } } });
    expect(cs[0]!.atteso.voci.map((v) => [v.qta, v.codici_ammessi])).toEqual([[80, []], [null, []]]);
    expect(splitOf('D01')).toBe(splitOf('D01'));
  });
});
