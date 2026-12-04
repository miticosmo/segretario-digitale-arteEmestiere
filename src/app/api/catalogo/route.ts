import { NextResponse } from 'next/server';
import { appMode } from '@/lib/config';
import { SEED_CATALOG } from '@/lib/domain/seed-catalog';
import { fromRow } from '@/lib/domain/catalog-db';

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
