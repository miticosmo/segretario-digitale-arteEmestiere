import { describe, it, expect } from 'vitest';
import { parseNumber, parseQty } from '@/lib/domain/numbers';
import { lineCalc, totals, hardIssues } from '@/lib/domain/money';
import { catalogScope, suggestCatalog } from '@/lib/domain/catalog';
import { applyExtraction } from '@/lib/domain/merge';
import { DEFAULT_VAT_RULE } from '@/lib/domain/vat';
import { buildPrompt } from '@/lib/ai/prompt';
import { Extraction } from '@/lib/ai/schema';
import type { QuoteItem } from '@/lib/domain/types';
import { CATALOG, EMPTY, V, X } from './helpers';

const item = (o: Partial<QuoteItem>): QuoteItem => ({ id: 'a', catalogCode: null, descr: 'x', unit: 'Mq', qty: 1, priceCents: 100,
  vatRate: 22, priceSource: 'listino', evidence: '', needsCheck: false, uncertainNumber: false, ...o });

describe('numeri', () => {
  it.each([['1,5', 1.5], ['1.5', 1.5], ['1.350', 1350], ['1.350,50', 1350.5], ['12.5', 12.5], ['abc', null], ['10 mq', null]])('parseNumber(%s)', (s, n) => {
    expect(parseNumber(s)).toBe(n);
  });
  it('parseQty tollera unità nel testo', () => {
    expect(parseQty('230 mq')).toBe(230); expect(parseQty('1.350')).toBe(1350); expect(parseQty('boh')).toBeNull();
  });
});

describe('calcoli', () => {
  it('coincide con il modello Excel reale (7.362,00 + 736,20 = 8.098,20 €)', () => {
    const t = totals([item({ priceCents: 1800, qty: 294, vatRate: 10 }), item({ priceCents: 18000, qty: 4, vatRate: 10 }), item({ priceCents: 135000, qty: 1, vatRate: 10 })]);
    expect(t).toEqual({ subCents: 736200, vatCents: 73620, totalCents: 809820 });
  });
  it('voce incompleta non entra nei totali ed è segnalata', () => {
    expect(lineCalc(item({ qty: null })).ok).toBe(false);
    expect(hardIssues(item({ priceCents: null }))).toContain('manca il prezzo');
  });
});

describe('catalogo', () => {
  it('filtro tollera parole storpiate', () => {
    expect([...catalogScope('ringiere 40 metri')!]).toContain('ferro_ringhiere');
    expect([...catalogScope('pavimento in resna')!]).toContain('resina_pavimenti');
    expect(catalogScope('fare un preventivo per la signora')).toBeNull();
  });
  it('proposta per voce libera solo se la lavorazione corrisponde', () => {
    expect(suggestCatalog('Verniciatura ringhiere esterne', CATALOG)?.descrShort).toMatch(/ringhiere/i);
    expect(suggestCatalog('Pulizia finale cantiere', CATALOG)).toBeNull();
  });
});

describe('unione estrazione → stato', () => {
  it('prezzo dal listino, mai dal modello; IVA dal tipo cliente', () => {
    const r = applyExtraction(EMPTY, X([V()], { tipo_cliente: 'privato' }), CATALOG, DEFAULT_VAT_RULE);
    const it0 = r.draft.items[0]!;
    expect(it0.priceCents).toBe(CATALOG.find((c) => c.code === 'v001')!.priceCents);
    expect(it0.vatRate).toBe(10); expect(it0.needsCheck).toBe(true);
  });
  it('prezzo dettato separato e segnalato', () => {
    const r = applyExtraction(EMPTY, X([V({ prezzo_dettato: 35 })]), CATALOG, DEFAULT_VAT_RULE);
    expect(r.draft.items[0]).toMatchObject({ priceCents: 3500, priceSource: 'dettato' });
  });
  it('quantità illeggibile → domanda automatica', () => {
    const r = applyExtraction(EMPTY, X([V({ qta: 'boh' })]), CATALOG, DEFAULT_VAT_RULE);
    expect(r.draft.items[0]!.qty).toBeNull(); expect(r.draft.questions.join(' ')).toMatch(/^Quanti/);
  });
  it('voce confermata: resta se il modello la omette, cambia solo con modificata, sparisce con rimosse', () => {
    const first = applyExtraction(EMPTY, X([V(), V({ catalogo_id: 'v002' })]), CATALOG, DEFAULT_VAT_RULE).draft;
    const conf = { ...first, items: first.items.map((v) => ({ ...v, needsCheck: false })) };
    const [a, b] = conf.items;
    expect(applyExtraction(conf, X([]), CATALOG, DEFAULT_VAT_RULE).draft.items).toHaveLength(2);
    const mod = applyExtraction(conf, X([V({ id: a!.id, qta: 213, modificata: true })], { rimosse: [b!.id] }), CATALOG, DEFAULT_VAT_RULE);
    expect(mod.draft.items).toHaveLength(1); expect(mod.draft.items[0]).toMatchObject({ qty: 213, needsCheck: true });
    expect(mod.removed).toBe(1);
  });
  it('doppioni: identici uniti, misure diverse con scelta', () => {
    expect(applyExtraction(EMPTY, X([V(), V()]), CATALOG, DEFAULT_VAT_RULE).draft.items).toHaveLength(1);
    const r = applyExtraction(EMPTY, X([V({ qta: 100 }), V({ qta: 80 })]), CATALOG, DEFAULT_VAT_RULE);
    expect(r.draft.items[0]).toMatchObject({ qty: 180, mergeParts: [100, 80] });
  });
  it('dati cliente: compilati se vuoti, mai sovrascritti', () => {
    const d = { ...EMPTY, client: { ...EMPTY.client, citta: 'Poirino' } };
    const r = applyExtraction(d, X([], { cliente: { nome: 'Rossi', indirizzo: null, citta: 'Poirini', telefono: null } }), CATALOG, DEFAULT_VAT_RULE);
    expect(r.draft.client).toMatchObject({ nome: 'Rossi', citta: 'Poirino' });
  });
  it('ID di catalogo inesistente → voce libera senza prezzo', () => {
    const r = applyExtraction(EMPTY, X([V({ catalogo_id: 'v999', descr_libera: 'Noleggio piattaforma' })]), CATALOG, DEFAULT_VAT_RULE);
    expect(r.draft.items[0]).toMatchObject({ catalogCode: null, priceCents: null });
  });
});

describe('prompt e schema', () => {
  it('il prompt non contiene prezzi ed è filtrato per categoria', () => {
    const full = buildPrompt({ catalog: CATALOG, draft: EMPTY, text: 'blablabla', hasAudio: false, orgName: 'Arte e Mestiere' });
    const filt = buildPrompt({ catalog: CATALOG, draft: EMPTY, text: 'ringhiere 40 metri', hasAudio: false, orgName: 'Arte e Mestiere' });
    const lines = full.split('CATALOGO (id')[1]!.split('STATO PRECEDENTE:')[0]!.trim().split('\n').slice(1);
    expect(lines.every((l) => l.split(' | ').length >= 4 && !/storico|price|cents/i.test(l))).toBe(true);
    expect(CATALOG.some((c) => full.includes(String(c.priceCents / 100) + ' €'))).toBe(false);
    expect(filt.length).toBeLessThan(full.length * 0.6);
  });
  it('lo schema rifiuta risposte malformate', () => {
    expect(Extraction.safeParse({ voci: 'x' }).success).toBe(false);
    expect(Extraction.safeParse(X([V()])).success).toBe(true);
  });
});
