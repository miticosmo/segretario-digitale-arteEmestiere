import { describe, it, expect } from 'vitest';
import { totals, totalsWithDiscount } from '@/lib/domain/money';
import { newRecord, setStatus, verifyRecord, duplicate, search, clientsFrom, findClient } from '@/lib/domain/archive';
import { applyCatalogEdits } from '@/lib/domain/catalog-edit';
import { buildBackup, verifyBackup, feedbackReport } from '@/lib/domain/backup';
import type { QuoteDraft, QuoteItem } from '@/lib/domain/types';
import { CATALOG, EMPTY } from './helpers';

const item = (o: Partial<QuoteItem>): QuoteItem => ({ id: crypto.randomUUID(), catalogCode: null, descr: 'Voce', unit: 'Mq', qty: 10, priceCents: 1000,
  vatRate: 22, priceSource: 'manuale', evidence: '', needsCheck: false, uncertainNumber: false, ...o });
const draft = (o: Partial<QuoteDraft> = {}): QuoteDraft => ({ ...EMPTY, client: { nome: 'Mario Rossi', indirizzo: 'via Roma 1', citta: 'Tropea', telefono: '' },
  items: [item({ qty: 100, priceCents: 720, vatRate: 10 }), item({ qty: 25, priceCents: 3500, vatRate: 22 })], ...o });

describe('sconto', () => {
  it('senza sconto coincide con il calcolo per riga dei modelli Excel', () => {
    const d = draft(); const a = totals(d.items), b = totalsWithDiscount(d.items, null);
    expect(b).toMatchObject({ subCents: a.subCents, vatCents: a.vatCents, totalCents: a.totalCents, discountCents: 0 });
  });
  it('sconto percentuale ripartito per aliquota, centesimi esatti', () => {
    const t = totalsWithDiscount(draft().items, { kind: 'pct', value: 10 });
    expect(t.subCents).toBe(72000 + 87500); expect(t.discountCents).toBe(15950);
    expect(t.byVat.reduce((a, x) => a + (x.subCents - x.baseCents), 0)).toBe(15950);   // nessun centesimo perso
    expect(t.byVat.find((x) => x.rate === 22)!.baseCents).toBe(78750);
    expect(t.totalCents).toBe(t.baseCents + t.vatCents);
  });
  it('sconto in euro mai oltre l\'imponibile', () => {
    expect(totalsWithDiscount(draft().items, { kind: 'eur', value: 999999 }).totalCents).toBe(0);
    expect(totalsWithDiscount(draft().items, { kind: 'eur', value: 50 }).discountCents).toBe(5000);
  });
});

describe('archivio e impronta', () => {
  it('inviato → impronta valida; contenuto alterato → impronta non valida', async () => {
    const r = await setStatus(newRecord('P2026-001', draft()), 'inviato');
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/); expect(await verifyRecord(r)).toBe(true);
    const tampered = { ...r, draft: { ...r.draft, items: r.draft.items.map((v, i) => (i === 0 ? { ...v, priceCents: 1 } : v)) } };
    expect(await verifyRecord(tampered)).toBe(false);
    const acc = await setStatus(r, 'accettato'); expect(acc.hash).toBe(r.hash);          // l'impronta resta
    expect((await setStatus(r, 'bozza')).hash).toBeUndefined();
  });
  it('duplica come nuova bozza con id nuovi', () => {
    const r = newRecord('P2026-001', draft()); const d = duplicate(r, 'P2026-002');
    expect(d).toMatchObject({ status: 'bozza', number: 'P2026-002', parentId: r.id });
    expect(d.draft.items[0]!.id).not.toBe(r.draft.items[0]!.id); expect(d.draft.client.nome).toBe('Mario Rossi');
  });
  it('ricerca per cliente/città/numero e stato', async () => {
    const a = newRecord('P2026-001', draft()), b = await setStatus(newRecord('P2026-002', draft({ client: { nome: 'Condominio Le Rose', indirizzo: '', citta: 'Bra', telefono: '' } })), 'inviato');
    expect(search([a, b], 'rose', 'tutti').map((r) => r.number)).toEqual(['P2026-002']);
    expect(search([a, b], 'tropea', 'tutti')).toHaveLength(1);
    expect(search([a, b], '', 'inviato')).toHaveLength(1);
  });
  it('rubrica: un cliente per nome, dati più recenti, ricerca senza accenti', () => {
    const a = newRecord('P1', draft()); const b = newRecord('P2', draft({ client: { nome: 'mario rossi', indirizzo: '', citta: 'Tropea', telefono: '333 111' } }));
    b.updatedAt = '2999-01-01T00:00:00Z';
    const cards = clientsFrom([a, b]);
    expect(cards).toHaveLength(1); expect(cards[0]).toMatchObject({ indirizzo: 'via Roma 1', telefono: '333 111', quotes: 2 });
    expect(findClient(cards, 'MARIO  ROSSI')).toBeDefined(); expect(findClient(cards, 'ro')).toBeUndefined();
  });
});

describe('listino modificabile', () => {
  it('modifiche, voci nascoste e voci aggiunte', () => {
    const code = CATALOG[0]!.code;
    const extra = [{ ...CATALOG[1]!, code: 'u1', descrShort: 'Tinteggiatura vano scale' }];
    const all = applyCatalogEdits(CATALOG, { [code]: { priceCents: 1999, active: false } }, extra);
    expect(all.find((c) => c.code === code)).toMatchObject({ priceCents: 1999, active: false });
    expect(all.find((c) => c.code === 'u1')!.custom).toBe(true);
    expect(applyCatalogEdits(CATALOG, { [code]: { active: false } }, extra, true).some((c) => c.code === code)).toBe(false);
  });
});

describe('backup e feedback', () => {
  it('copia valida si ripristina, copia alterata no', async () => {
    const b = await buildBackup({ archivio: [{ number: 'P1' }], impostazioni: { iban: 'x' } });
    expect(await verifyBackup(JSON.parse(JSON.stringify(b)))).toMatchObject({ ok: true });
    const bad = JSON.parse(JSON.stringify(b)); bad.data.archivio[0].number = 'P9';
    expect(await verifyBackup(bad)).toMatchObject({ ok: false });
    expect(await verifyBackup({ app: 'altro' })).toMatchObject({ ok: false });
  });
  it('il rapporto feedback non porta mai campi estranei (es. dati del cliente)', () => {
    const r = feedbackReport([{ rating: 'discreto', issues: ['misure'], itemsProposed: 4, itemsCorrected: 1, fieldsCorrected: ['qty'],
      // @ts-expect-error campo estraneo intenzionale
      cliente: 'Mario Rossi' }], '0.3.0-alpha');
    expect(JSON.stringify(r)).not.toContain('Rossi'); expect(r.voti.discreto).toBe(1); expect(r.vociCorrettePct).toBe(25);
  });
});
