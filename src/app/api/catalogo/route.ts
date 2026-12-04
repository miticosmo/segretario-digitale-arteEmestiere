import { NextResponse } from 'next/server';
import { appMode } from '@/lib/config';
import { SEED_CATALOG } from '@/lib/domain/seed-catalog';
import { fromRow } from '@/lib/domain/catalog-db';
import { catalogScope } from '@/lib/domain/catalog';
import { breveOf } from '@/lib/domain/text';
import { UNITS } from '@/lib/domain/types';
import { z } from 'zod';

const NewItem = z.object({ descr: z.string().trim().min(4).max(800), unit: z.enum(UNITS), priceCents: z.number().int().min(0).max(10_000_000) });

export const dynamic = 'force-dynamic';

/** Catalogo dell'azienda: dal database in modalità completa, quello incluso in modalità demo. */
export async function GET() {
  if (appMode().mode === 'demo') return NextResponse.json({ source: 'incluso', items: SEED_CATALOG });
  const { currentMember } = await import('@/lib/supabase/server');
  const me = await currentMember();
  if (!me) return NextResponse.json({ error: 'non autenticato' }, { status: 401 });
  const { data, error } = await me.sb.from('catalog_items').select('*').eq('org_id', me.orgId).eq('active', true).order('code');
  if (error) return NextResponse.json({ error: 'catalogo non disponibile' }, { status: 500 });
  return NextResponse.json({ source: 'database', items: (data ?? []).map(fromRow), settings: me.org.settings });
}

/** Aggiunge una voce al listino dell'azienda (solo titolare/admin: lo impone anche la RLS cat_write). */
export async function POST(req: Request) {
  if (appMode().mode === 'demo') return NextResponse.json({ error: 'in prova il listino si salva nel browser' }, { status: 400 });
  const { currentMember } = await import('@/lib/supabase/server');
  const me = await currentMember();
  if (!me) return NextResponse.json({ error: 'non autenticato' }, { status: 401 });
  if (!['owner', 'admin'].includes(me.role)) return NextResponse.json({ error: 'solo il titolare può modificare il listino' }, { status: 403 });
  const b = NewItem.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: 'voce non valida' }, { status: 400 });
  const cat = [...(catalogScope(b.data.descr) ?? [])].find((c) => c !== 'noleggio' && c !== 'altro') ?? 'altro';
  const row = { org_id: me.orgId, code: 'u' + Date.now().toString(36), category: cat, unit: b.data.unit, descr_short: breveOf(b.data.descr),
    descr_long: b.data.descr, price_cents: b.data.priceCents, price_min_cents: b.data.priceCents, price_max_cents: b.data.priceCents, history_count: 1 };
  const { data, error } = await me.sb.from('catalog_items').insert(row).select().single();
  if (error) return NextResponse.json({ error: 'salvataggio non riuscito' }, { status: 500 });
  return NextResponse.json({ item: fromRow(data) });
}
