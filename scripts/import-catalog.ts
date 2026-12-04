/**
 * Importa supabase/seed/catalogo.json nel catalogo di un'azienda.
 * Uso: ORG_ID=<uuid> npm run catalog:import     (richiede SUPABASE_SERVICE_ROLE_KEY nel .env)
 * Idempotente: upsert per (org_id, code). Da rilanciare dopo la revisione del catalogo con Arte e Mestiere.
 */
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { breveOf } from '../src/lib/domain/text';

const UNIT: Record<string, string> = { mq: 'Mq', ml: 'Ml', 'a corpo': 'A corpo', gg: 'gg', cad: 'Q.tà', pezzo: 'Pezzo' };
const orgId = process.env.ORG_ID;
if (!orgId) throw new Error('Imposta ORG_ID');
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const raw = JSON.parse(readFileSync('supabase/seed/catalogo.json', 'utf8')) as { voci_tipo: Array<Record<string, any>> };

const rows = raw.voci_tipo.map((v) => ({
  org_id: orgId, code: v.id, category: v.cat, unit: UNIT[v.unita] ?? 'Mq',
  descr_short: v.descr_breve ?? breveOf(v.descr), descr_long: v.descr,
  price_cents: Math.round(v.prezzo * 100), price_min_cents: Math.round(v.min * 100), price_max_cents: Math.round(v.max * 100),
  history_count: v.n,
}));
const { error } = await sb.from('catalog_items').upsert(rows, { onConflict: 'org_id,code' });
if (error) { console.error(error.message); process.exit(1); }
console.log(`Importate ${rows.length} voci di catalogo.`);
