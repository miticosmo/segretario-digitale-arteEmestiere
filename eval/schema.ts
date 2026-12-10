/**
 * Schema di un caso del banco di prova: descrive COSA CI SI ASPETTA, non la risposta del modello.
 * - codici_ammessi: array non vuoto = voci di listino tutte corrette per quella lavorazione;
 *                   null = lavorazione che NON è a listino (ci si aspetta una voce libera);
 *                   []   = codici non ancora annotati (si confronta solo il testo, il codice non si valuta).
 * - qta: null = misura non detta → l'app deve lasciarla vuota e chiederla (mai stimarla).
 * - richiede_scelta: la stessa lavorazione è detta due volte → l'app deve segnalare il doppione, non sommarlo in silenzio.
 */
import { z } from 'zod';
import { UNITS } from '../src/lib/domain/types';

export const FONTI = ['ridettatura-preventivo', 'produzione', 'sintetico', 'esempio'] as const;
export const DIFFICOLTA = ['normale', 'rumore', 'dialetto', 'correzioni', 'dati-mancanti', 'ostile', 'doppioni'] as const;

export const GoldenVoce = z.object({
  descr: z.string().min(3),
  codici_ammessi: z.array(z.string()).nullable(),
  unita: z.enum(UNITS),
  qta: z.number().positive().nullable(),
  prezzo_dettato: z.number().nonnegative().nullable().default(null),
  richiede_scelta: z.boolean().default(false),
}).strict();

export const GoldenCase = z.object({
  id: z.string().regex(/^[A-Z][A-Z0-9-]{1,20}$/),
  split: z.enum(['dev', 'test']),
  fonte: z.enum(FONTI),
  categoria: z.string(),
  difficolta: z.array(z.enum(DIFFICOLTA)).min(1),
  audio: z.object({ file: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/), durata_s: z.number().positive(), dispositivo: z.string() }).strict().optional(),
  trascrizione_umana: z.string().min(5),
  atteso: z.object({
    tipo_cliente: z.enum(['privato', 'azienda', 'condominio']).nullable().optional(),
    cliente: z.object({ nome: z.string(), indirizzo: z.string(), citta: z.string(), telefono: z.string() }).partial().strict().default({}),
    voci: z.array(GoldenVoce).max(30),
    /** testi che non devono mai comparire in una voce proposta (es. frasi ostili dentro la dettatura) */
    vietate: z.array(z.string()).default([]),
  }).strict(),
  riferimento: z.object({ preventivo: z.string(), totale_cents: z.number().int().nonnegative().optional() }).strict().optional(),
  annotatore: z.string(),
  note: z.string().optional(),
}).strict();

export type GoldenVoce = z.infer<typeof GoldenVoce>;
export type GoldenCase = z.infer<typeof GoldenCase>;

/** Solo questi casi contano per le soglie della beta: dati veri, set di verifica. */
export const countsForGate = (c: GoldenCase) => c.split === 'test' && (c.fonte === 'ridettatura-preventivo' || c.fonte === 'produzione');

export function parseJsonl(text: string, file = 'jsonl'): GoldenCase[] {
  const out: GoldenCase[] = []; const ids = new Set<string>();
  text.split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    let raw: unknown;
    try { raw = JSON.parse(line); } catch { throw new Error(`${file}:${i + 1}: JSON non valido`); }
    const r = GoldenCase.safeParse(raw);
    if (!r.success) throw new Error(`${file}:${i + 1}: ${r.error.issues.map((x) => `${x.path.join('.')} ${x.message}`).join('; ')}`);
    if (ids.has(r.data.id)) throw new Error(`${file}:${i + 1}: id duplicato ${r.data.id}`);
    ids.add(r.data.id); out.push(r.data);
  });
  return out;
}
