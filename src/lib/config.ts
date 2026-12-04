import 'server-only';
import pkg from '../../package.json';

/** Modalità dell'app, decisa dalle variabili d'ambiente:
 *  - "demo": nessun servizio. Catalogo incluso, estrazione locale senza AI, salvataggi nel browser.
 *  - "completa": Supabase (login, dati, log) + Gemini. L'AI richiede SEMPRE login: nessun endpoint
 *    a pagamento esposto senza autenticazione. */
export function appMode() {
  const supabase = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const ai = supabase && !!process.env.GEMINI_API_KEY;
  return { mode: (supabase ? 'completa' : 'demo') as 'demo' | 'completa', supabase, ai, version: pkg.version };
}
