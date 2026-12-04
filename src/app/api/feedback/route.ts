import { NextResponse } from 'next/server';
import { z } from 'zod';
import { currentMember } from '@/lib/supabase/server';

const Body = z.object({
  quoteId: z.string().uuid().nullable(),
  rating: z.enum(['ottimo', 'discreto', 'pessimo']),
  issues: z.array(z.enum(['misure', 'lavorazione', 'voce_mancante', 'prezzi', 'lento', 'altro'])).max(6).default([]),
  note: z.string().max(1000).optional(),
  itemsProposed: z.number().int().min(0).max(100),
  itemsCorrected: z.number().int().min(0).max(100),
  fieldsCorrected: z.array(z.enum(['qty', 'price', 'descr', 'unit', 'vat', 'removed', 'added'])).max(7).default([]),
});

/** Feedback a fine preventivo: niente dati del cliente finale, solo voto e metriche. */
export async function POST(req: Request) {
  const me = await currentMember();
  if (!me) return NextResponse.json({ error: 'non autenticato' }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: 'feedback non valido' }, { status: 400 });
  const { error } = await me.sb.from('feedback').insert({
    org_id: me.orgId, user_id: me.user.id, quote_id: b.data.quoteId, rating: b.data.rating,
    issues: b.data.issues, note: b.data.note ?? null, items_proposed: b.data.itemsProposed,
    items_corrected: b.data.itemsCorrected, fields_corrected: b.data.fieldsCorrected,
  });
  if (error) return NextResponse.json({ error: 'salvataggio non riuscito' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
