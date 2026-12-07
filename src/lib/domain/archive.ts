import type { Client, ClientType, QuoteDraft, QuoteStatus } from './types';
import { totalsWithDiscount } from './money';
import { canonical, sha256 } from './hash';

/** Un preventivo dell'archivio. In prova vive nel browser; nella versione completa è la tabella quotes. */
export interface QuoteRecord {
  id: string;
  number: string;
  status: QuoteStatus;
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
  hash?: string;            // SHA-256 del contenuto al momento dell'invio
  parentId?: string;        // se duplicato/nuova versione di un altro
  draft: QuoteDraft;
}

const now = () => new Date().toISOString();
const newId = () => globalThis.crypto.randomUUID();
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function newRecord(number: string, draft: QuoteDraft): QuoteRecord {
  const t = now(); return { id: newId(), number, status: 'bozza', createdAt: t, updatedAt: t, draft };
}

/** Contenuto su cui si calcola il codice di controllo: numero, cliente, voci, sconto, note (non stato né date).
 *  LIMITE: impronta senza chiave, salvata accanto ai dati. Rileva modifiche accidentali o ingenue, non una manomissione
 *  deliberata (chi altera i dati può ricalcolarla). La garanzia vera arriva con il registro lato server (revisione, punto 5). */
const signed = (r: QuoteRecord) => canonical({ number: r.number, client: r.draft.client, clientType: r.draft.clientType, subject: r.draft.subject,
  items: r.draft.items.map(({ id, catalogCode, descr, unit, qty, priceCents, vatRate }) => ({ id, catalogCode, descr, unit, qty, priceCents, vatRate })),
  discount: r.draft.discount ?? null, notes: r.draft.notes ?? '' });

/** Cambio di stato. Passando a "inviato" si calcola l'impronta; tornare a "bozza" la rimuove (il contenuto torna modificabile). */
export async function setStatus(r: QuoteRecord, status: QuoteStatus): Promise<QuoteRecord> {
  const t = now();
  if (status === 'bozza') { const { hash: _h, sentAt: _s, ...rest } = r; return { ...rest, status, updatedAt: t }; }
  if (r.status === 'bozza') return { ...r, status, updatedAt: t, sentAt: t, hash: await sha256(signed(r)) };
  return { ...r, status, updatedAt: t };
}

/** true = il contenuto è identico a quando è stato inviato. */
export async function verifyRecord(r: QuoteRecord): Promise<boolean | null> {
  if (!r.hash) return null;
  return (await sha256(signed(r))) === r.hash;
}

/** Copia come nuova bozza (lavoro simile o nuova versione di un preventivo inviato). */
export function duplicate(r: QuoteRecord, number: string): QuoteRecord {
  const d: QuoteDraft = { ...structuredClone(r.draft), questions: [],
    items: r.draft.items.map((v) => ({ ...v, id: newId(), needsCheck: false, mergeParts: undefined, mergeNote: undefined })) };
  return { ...newRecord(number, d), parentId: r.id };
}

export function summary(r: QuoteRecord) {
  const t = totalsWithDiscount(r.draft.items, r.draft.discount);
  return { cliente: r.draft.client.nome || '(senza nome)', voci: r.draft.items.length, totaleCents: t.totalCents };
}

export function search(records: QuoteRecord[], q: string, status: QuoteStatus | 'tutti'): QuoteRecord[] {
  const n = norm(q);
  return records
    .filter((r) => status === 'tutti' || r.status === status)
    .filter((r) => !n || norm([r.number, r.draft.client.nome, r.draft.client.citta, r.draft.client.indirizzo, r.draft.subject].join(' ')).includes(n))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export interface ClientCard extends Client { clientType: ClientType | null; lastUsed: string; quotes: number }

/** Rubrica ricavata dall'archivio: un cliente per nome, con i dati più recenti non vuoti. */
export function clientsFrom(records: QuoteRecord[]): ClientCard[] {
  const map = new Map<string, ClientCard>();
  for (const r of [...records].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))) {
    const c = r.draft.client; const k = norm(c.nome); if (!k) continue;
    const prev = map.get(k);
    map.set(k, { nome: c.nome.trim(), indirizzo: c.indirizzo || prev?.indirizzo || '', citta: c.citta || prev?.citta || '',
      telefono: c.telefono || prev?.telefono || '', clientType: r.draft.clientType ?? prev?.clientType ?? null,
      lastUsed: r.updatedAt, quotes: (prev?.quotes ?? 0) + 1 });
  }
  return [...map.values()].sort((a, b) => b.lastUsed.localeCompare(a.lastUsed));
}

/** Cliente della rubrica con lo stesso nome (senza accenti/maiuscole), per completare i campi vuoti. */
export function findClient(cards: ClientCard[], nome: string): ClientCard | undefined {
  const k = norm(nome); return k.length >= 3 ? cards.find((c) => norm(c.nome) === k) : undefined;
}
