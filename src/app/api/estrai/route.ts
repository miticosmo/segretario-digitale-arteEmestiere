import { NextResponse } from 'next/server';
import { z } from 'zod';
import { currentMember } from '@/lib/supabase/server';
import { buildPrompt, PROMPT_VERSION } from '@/lib/ai/prompt';
import { extract } from '@/lib/ai/gemini';
import { applyExtraction } from '@/lib/domain/merge';
import { fromRow } from '@/lib/domain/catalog-db';
import { DEFAULT_VAT_RULE, type VatRule } from '@/lib/domain/vat';
import { UNITS, CLIENT_TYPES } from '@/lib/domain/types';

export const runtime = 'nodejs';
const MAX_AUDIO = 10 * 1024 * 1024;              // 10 MB ≈ alcuni minuti di audio compresso
const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/aac'];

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

/** POST multipart: draft (JSON), text (facoltativo), audio (facoltativo). L'audio NON viene salvato. */
export async function POST(req: Request) {
  const me = await currentMember();
  if (!me) return NextResponse.json({ error: 'non autenticato' }, { status: 401 });

  const form = await req.formData();
  const draftParsed = Draft.safeParse(JSON.parse(String(form.get('draft') ?? '{}')));
  if (!draftParsed.success) return NextResponse.json({ error: 'stato non valido' }, { status: 400 });
  const text = String(form.get('text') ?? '').slice(0, 8000);
  const file = form.get('audio');
  let audio: { base64: string; mimeType: string } | undefined;
  if (file instanceof File && file.size > 0) {
    const mime = file.type.split(';')[0] ?? '';
    if (!AUDIO_TYPES.includes(mime) || file.size > MAX_AUDIO) return NextResponse.json({ error: 'audio non valido o troppo lungo' }, { status: 400 });
    audio = { base64: Buffer.from(await file.arrayBuffer()).toString('base64'), mimeType: mime };
  }
  if (!audio && !text.trim()) return NextResponse.json({ error: 'nessuna dettatura' }, { status: 400 });

  const { data: rows, error: catErr } = await me.sb.from('catalog_items').select('*').eq('org_id', me.orgId).eq('active', true);
  if (catErr || !rows) return NextResponse.json({ error: 'catalogo non disponibile' }, { status: 500 });
  const catalog = rows.map(fromRow);
  const vat = { ...DEFAULT_VAT_RULE, ...((me.org.settings?.iva ?? {}) as Partial<VatRule>) };

  const prompt = buildPrompt({ catalog, draft: draftParsed.data, text, hasAudio: !!audio, orgName: me.org.name });
  const res = await extract({ prompt, audio });

  // Audit: ogni estrazione resta tracciata (banco di prova automatico). Niente audio, solo testo.
  await me.sb.from('extraction_runs').insert({
    org_id: me.orgId, user_id: me.user.id, transcript: res.ok ? res.data.trascrizione || text : text,
    raw_response: res.raw as object, valid: res.ok, error: res.ok ? null : res.error,
    prompt_version: PROMPT_VERSION, model: res.model, latency_ms: res.latencyMs,
  });

  if (!res.ok) return NextResponse.json({ error: 'risposta non leggibile, riprova' }, { status: 502 });
  const merged = applyExtraction(draftParsed.data, res.data, catalog, vat);
  return NextResponse.json({ ...merged, transcript: res.data.trascrizione });
}
