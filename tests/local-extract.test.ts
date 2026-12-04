import { describe, it, expect } from 'vitest';
import { itWordToNumber, normalizeNumbers, localExtract } from '@/lib/domain/local-extract';
import { applyExtraction } from '@/lib/domain/merge';
import { DEFAULT_VAT_RULE } from '@/lib/domain/vat';
import { CATALOG, EMPTY } from './helpers';

describe('numeri a lettere', () => {
  it.each([['centottanta', 180], ['duecentotrenta', 230], ['venticinque', 25], ['ventitré', 23], ['trentuno', 31],
    ['quarantotto', 48], ['dodici', 12], ['mille', 1000], ['milleduecento', 1200], ['duemilacinquecento', 2500], ['cento', 100]])('%s = %d', (w, n) => {
    expect(itWordToNumber(w)).toBe(n);
  });
  it('parole normali non diventano numeri', () => {
    expect(itWordToNumber('cancello')).toBeNull(); expect(itWordToNumber('centro')).toBeNull(); expect(itWordToNumber('settore')).toBeNull();
  });
  it('frase intera, "e mezzo" e "un" solo davanti a unità', () => {
    expect(normalizeNumbers('trenta e mezzo metri quadri')).toBe('30,5 metri quadri');
    expect(normalizeNumbers('una ripresa di fondo e un giorno di piattaforma')).toBe('una ripresa di fondo e 1 giorno di piattaforma');
  });
});

describe('estrazione locale', () => {
  const T = 'Cliente privato, signora Bianchi, via Roma 12, Alba. Tinteggiatura alloggio soffitti e pareti centottanta metri quadri. Verniciatura ringhiere esterne venticinque metri quadri a 35 euro.';
  it('cliente, lavorazioni, misure e prezzo dettato', () => {
    const x = localExtract(T, CATALOG, EMPTY);
    expect(x.tipo_cliente).toBe('privato');
    expect(x.cliente).toMatchObject({ nome: 'Bianchi', indirizzo: 'via Roma 12', citta: 'Alba' });
    expect(x.voci).toHaveLength(2);
    expect(x.voci[0]).toMatchObject({ qta: 180, numero_incerto: false });
    expect(CATALOG.find((c) => c.code === x.voci[0]!.catalogo_id)?.descrShort).toMatch(/tinteggiatura/i);
    expect(x.voci[1]).toMatchObject({ qta: 25, prezzo_dettato: 35 });
  });
  it('misura mancante → domanda, mai stimata', () => {
    const x = localExtract('Condominio Le Rose, Bra. Tinteggiatura vano scale.', CATALOG, EMPTY);
    expect(x.cliente).toMatchObject({ nome: 'Condominio Le Rose', citta: 'Bra' });
    expect(x.tipo_cliente).toBe('condominio');
    expect(x.voci).toHaveLength(1);                                   // "Condominio Le Rose" non è una lavorazione
    expect(x.voci[0]!.evidenza).toMatch(/vano scale/i);
    expect(x.voci[0]!.qta).toBeNull(); expect(x.domande[0]).toMatch(/^Quanti/);
  });
  it('voce fuori dalle parole chiave ma con prezzo o unità detti', () => {
    const x = localExtract('Pulizia finale a 150 euro a corpo. Telefono 333 1234567.', CATALOG, EMPTY);
    expect(x.voci).toHaveLength(1); expect(x.voci[0]).toMatchObject({ prezzo_dettato: 150, unita: 'A corpo' });
    expect(x.cliente.telefono).toBe('3331234567');
  });
  it('dettatura a più riprese: le proposte restano, le confermate non si toccano', () => {
    const V = DEFAULT_VAT_RULE;
    const a = applyExtraction(EMPTY, localExtract('Verniciatura ringhiere esterne 40 metri quadri', CATALOG, EMPTY), CATALOG, V).draft;
    const b = applyExtraction(a, localExtract('Tinteggiatura alloggio 100 metri quadri', CATALOG, a), CATALOG, V).draft;
    expect(b.items).toHaveLength(2);                                  // la prima proposta non sparisce
    const conf = { ...b, items: b.items.map((v) => ({ ...v, needsCheck: false })) };
    const r = applyExtraction(conf, localExtract('Togli le ringhiere', CATALOG, conf), CATALOG, V);
    expect(r.removed).toBe(1); expect(r.draft.items).toHaveLength(1);
    const c = applyExtraction(r.draft, localExtract('anzi 120', CATALOG, r.draft), CATALOG, V);
    expect(c.changed).toBe(1); expect(c.draft.items[0]!.qty).toBe(120);
    expect(localExtract('Tinteggiatura alloggio 180, anzi 210 metri quadri', CATALOG, EMPTY).voci[0]!.qta).toBe(210);
  });
  it('frasi senza lavorazioni non producono voci', () => {
    expect(localExtract('Buongiorno, oggi piove e domani vediamo.', CATALOG, EMPTY).voci).toHaveLength(0);
  });
});

import { similarPrices } from '@/lib/domain/catalog';
describe('voci fuori listino', () => {
  it('propone prezzi di riferimento dalla stessa lavorazione e unità', () => {
    const s = similarPrices('Tinteggiatura vano scale', 'Mq', CATALOG)!;
    expect(s.examples.length).toBeGreaterThan(0);
    expect(s.examples.every((c) => c.unit === 'Mq')).toBe(true);
    expect(s.minCents).toBeLessThanOrEqual(s.medianCents); expect(s.medianCents).toBeLessThanOrEqual(s.maxCents);
  });
  it('nessun riferimento se la lavorazione non esiste', () => {
    expect(similarPrices('Pulizia finale', 'A corpo', CATALOG)).toBeNull();
  });
});
