import 'server-only';
import { cookies } from 'next/headers';
import { createServerClient, type CookieOptions } from '@supabase/ssr';

/** Client Supabase lato server con la sessione dell'utente: le policy RLS si applicano. */
export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => { try { list.forEach(({ name, value, options }) => store.set(name, value, options)); } catch { /* chiamato da Server Component */ } },
    },
  });
}

/** Utente + azienda corrente. Un utente appartiene a una sola azienda nella beta. */
export async function currentMember() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: m } = await sb.from('memberships').select('org_id, role, organizations(name, settings)').eq('user_id', user.id).limit(1).single();
  if (!m) return null;
  return { sb, user, orgId: m.org_id as string, role: m.role as string, org: m.organizations as unknown as { name: string; settings: Record<string, unknown> } };
}
