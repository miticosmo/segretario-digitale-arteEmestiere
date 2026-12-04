import { createBrowserClient } from '@supabase/ssr';

/** Client Supabase per il browser (solo chiave anon: i permessi li decidono le policy RLS). */
export const supabaseBrowser = () =>
  createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
