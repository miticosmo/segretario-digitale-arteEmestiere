/** Esecutori: estrattore locale (gratis, sempre) e Gemini (a pagamento, solo su richiesta, con tetto di chiamate). */
import { readFileSync } from 'node:fs';
import type { CatalogItem, QuoteDraft } from '../src/lib/domain/types';
import { localExtract } from '../src/lib/domain/local-extract';
import { applyExtraction } from '../src/lib/domain/merge';
import { DEFAULT_VAT_RULE } from '../src/lib/domain/vat';
import type { GoldenCase } from './schema';

export const EMPTY: QuoteDraft = { client: { nome: '', indirizzo: '', citta: '', telefono: '' }, clientType: null, subject: '', items: [], questions: [] };

export interface RunOutput { draft: QuoteDraft; transcript: string; latencyMs: number; model: string; error?: string }
export type Runner = { name: string; model: string; run: (c: GoldenCase) => Promise<RunOutput> };

export function localRunner(catalog: CatalogItem[]): Runner {
  return { name: 'locale', model: 'regole-locali', run: async (c) => {
    const t0 = performance.now();
    const ex = localExtract(c.trascrizione_umana, catalog, EMPTY);
    return { draft: applyExtraction(EMPTY, ex, catalog, DEFAULT_VAT_RULE).draft, transcript: c.trascrizione_umana, latencyMs: Math.round(performance.now() - t0), model: 'regole-locali' };
  } };
}

/** Gemini: usa gli stessi prompt e schema dell'app. Serve GEMINI_API_KEY (progetto con fatturazione) e GEMINI_MODEL fissato. */
export async function geminiRunner(catalog: CatalogItem[], audioDir: string, maxCalls: number): Promise<Runner> {
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY mancante: la valutazione con Gemini si esegue solo con la chiave del progetto a pagamento.');
  if (!process.env.GEMINI_MODEL) throw new Error('GEMINI_MODEL mancante: fissa una versione precisa del modello, la valutazione deve essere ripetibile.');
  const { extract } = await import('../src/lib/ai/gemini');
  const { buildPrompt } = await import('../src/lib/ai/prompt');
  let calls = 0;
  return { name: 'gemini', model: process.env.GEMINI_MODEL, run: async (c) => {
    if (++calls > maxCalls) throw new Error(`tetto di ${maxCalls} chiamate raggiunto (EVAL_MAX_CALLS): valutazione interrotta per non superare il budget`);
    const audio = c.audio ? { base64: readFileSync(`${audioDir}/${c.audio.file}`).toString('base64'), mimeType: c.audio.file.endsWith('.webm') ? 'audio/webm' : c.audio.file.endsWith('.wav') ? 'audio/wav' : 'audio/mp4' } : undefined;
    const prompt = buildPrompt({ catalog, draft: EMPTY, text: audio ? '' : c.trascrizione_umana, hasAudio: !!audio, orgName: 'Arte e Mestiere' });
    const res = await extract({ prompt, audio });
    if (!res.ok) return { draft: EMPTY, transcript: '', latencyMs: res.latencyMs, model: res.model, error: res.error };
    return { draft: applyExtraction(EMPTY, res.data, catalog, DEFAULT_VAT_RULE).draft, transcript: res.data.trascrizione, latencyMs: res.latencyMs, model: res.model };
  } };
}
