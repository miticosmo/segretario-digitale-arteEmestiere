import { NextResponse } from 'next/server';
import { z } from 'zod';
import { currentMember } from '@/lib/supabase/server';
import { buildPrompt, PROMPT_VERSION } from '@/lib/ai/prompt';
import { extract } from '@/lib/ai/gemini';
import { applyExtraction } from '@/lib/domain/merge';
import { fromRow } from '@/lib/domain/catalog-db';
import { DEFAULT_VAT_RULE, type VatRule } from '@/lib/domain/vat';
import { UNITS, CLIENT_TYPES } from '@/lib/domain/types';
import { LIMITS, checkContentLength, parseDraftField, checkAudio, quotaFromEnv, quotaDecision, type GuardError } from '@/lib/server/request-guards';

export const runtime = 'nodejs';
export const maxDuration = 60;                    // Netlify: limite sincrono di 60 s (Gemini + un nuovo tentativo)
const fail = (g: GuardError) => NextResponse.json({ error: g.error }, { status: g.status });

const Draft = z.object({
  client: z.object({ nome: z.string(), indirizzo: z.string(), citta: z.string(), telefono: z.string() }),
  clientType: z.enum(CLIENT_TYPES).nullable(),
  subject: z.string().max(200),
  questions: z.array(z.string()).max(8),
  discount: z.object({ kind: z.enum(['pct', 'eur']), value: z.number().min(0).max(1_000_000) }).nullable().optional(),
  notes: z.string().max(2000).optional(),
  items: z.array(z.object({
    id: z.string(), catalogCode: z.string().nullable(), descr: z.string().max(2000), unit: z.enum(UNITS),
    qty: z.number().nullable(), priceCents: z.number().int().nullable(),
    vatRate: z.union([z.literal(22), z.literal(10), z.literal(4), z.literal(0)]),
    priceSource: z.enum(['listino', 'dettato', 'manuale']), evidence: z.string(), needsCheck: z.boolean(),
    uncertainNumber: z.boolean(), mergeNote: z.string().optional(), mergeParts: z.tuple([z.number(), z.number()]).optional(),
  })).max(40),
});

/**
 * POST multipart: draft (JSON), text (facoltativo), audio (facoltativo). L'audio NON viene salvato.
 * Ordine dei controlli: dimensione → login → tetto giornaliero → contenuto. Ogni rifiuto è un 4xx/5xx esplicito.
 */
export async function POST(req: Request) {
  const tooBig = checkContentLength(req.headers.get('content-length'));
  if (tooBig) return fail(tooBig);

  const me = await currentMember();
  if (!me) return NextResponse.json({ error: 'non autenticato' }, { status: 401 });

  // Tetto di spesa: conteggio dal database (funzione ai_usage, migrazione 0002). Se non disponibile si nega.
  const { data: usageRows, error: usageErr } = await me.sb.rpc('ai_usage', { p_org: me.orgId, p_hours: 24 });
  const usage = !usageErr && Array.isArray(usageRows) && usageRows[0] ? (usageRows[0] as { org_count: number; user_count: number }) : null;
  const overQuota = quotaDecision(usage, quotaFromEnv(process.env));
  if (overQuota) return fail(overQuota);

  let form: FormData;
  try { form = await req.formData(); } catch { return NextResponse.json({ error: 'richiesta non valida' }, { status: 400 }); }

  const draftRaw = parseDraftField(form.get('draft'));
  if (!draftRaw.ok) return fail(draftRaw);
  const draftParsed = Draft.safeParse(draftRaw.value);
  if (!draftParsed.success) return NextResponse.json({ error: 'stato non valido' }, { status: 400 });

  const textField = form.get('text');
  const text = (typeof textField === 'string' ? textField : '').slice(0, LIMITS.textChars);

  const audioCheck = checkAudio(form.get('audio'));
  if (!audioCheck.ok) return fail(audioCheck);
  let audio: { base64: string; mimeType: string } | undefined;
  if (audioCheck.file) {
    const mime = (audioCheck.file.type.split(';')[0] ?? '').trim().toLowerCase();
    audio = { base64: Buffer.from(await audioCheck.file.arrayBuffer()).toString('base64'), mimeType: mime };
  }
  if (!audio && !text.trim()) return NextResponse.json({ error: 'nessuna dettatura' }, { status: 400 });

  const { data: rows, error: catErr } = await me.sb.from('catalog_items').select('*').eq('org_id', me.orgId).eq('active', true);
  if (catErr || !rows) return NextResponse.json({ error: 'catalogo non disponibile' }, { status: 500 });
  const catalog = rows.map(fromRow);
  const vat = { ...DEFAULT_VAT_RULE, ...((me.org.settings?.iva ?? {}) as Partial<VatRule>) };

  const prompt = buildPrompt({ catalog, draft: draftParsed.data, text, hasAudio: !!audio, orgName: me.org.name });
  const res = await extract({ prompt, audio });

  // Audit: ogni estrazione resta tracciata (banco di prova automatico). Niente audio, solo testo.
  const { error: logErr } = await me.sb.from('extraction_runs').insert({
    org_id: me.orgId, user_id: me.user.id, transcript: res.ok ? res.data.trascrizione || text : text,
    raw_response: res.raw as object, valid: res.ok, error: res.ok ? null : res.error,
    prompt_version: PROMPT_VERSION, model: res.model, latency_ms: res.latencyMs,
  });
  // Il registro è anche il contatore del tetto: se non si scrive, non si restituisce il risultato.
  if (logErr) { console.error('[estrai] registro non scritto', { org: me.orgId, code: logErr.code }); return NextResponse.json({ error: 'Servizio momentaneamente non disponibile: riprova tra poco.' }, { status: 503 }); }

  if (!res.ok) return NextResponse.json({ error: 'risposta non leggibile, riprova' }, { status: 502 });
  const merged = applyExtraction(draftParsed.data, res.data, catalog, vat);
  return NextResponse.json({ ...merged, transcript: res.data.trascrizione });
}
