import 'server-only';
import { GoogleGenAI } from '@google/genai';
import { Extraction, geminiResponseSchema } from './schema';

const apiKey = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';

export interface ExtractCall { prompt: string; audio?: { base64: string; mimeType: string } }
export interface ExtractResult { ok: true; data: Extraction; raw: unknown; latencyMs: number; model: string }
export interface ExtractError { ok: false; error: string; raw: unknown; latencyMs: number; model: string }

/** Una chiamata a Gemini con output strutturato + validazione zod; UN solo nuovo tentativo se non valido. */
export async function extract(call: ExtractCall): Promise<ExtractResult | ExtractError> {
  if (!apiKey) throw new Error('GEMINI_API_KEY mancante (serve un progetto Cloud con fatturazione attiva).');
  const ai = new GoogleGenAI({ apiKey });
  const parts: Array<Record<string, unknown>> = [{ text: call.prompt }];
  if (call.audio) parts.push({ inlineData: { mimeType: call.audio.mimeType, data: call.audio.base64 } });
  const t0 = Date.now();
  let raw: unknown = null, lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        config: { responseMimeType: 'application/json', responseSchema: geminiResponseSchema, temperature: 0 },
      });
      raw = res.text ? JSON.parse(res.text) : null;
      const parsed = Extraction.safeParse(raw);
      if (parsed.success) return { ok: true, data: parsed.data, raw, latencyMs: Date.now() - t0, model };
      lastErr = 'schema: ' + parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ');
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  return { ok: false, error: lastErr, raw, latencyMs: Date.now() - t0, model };
}
