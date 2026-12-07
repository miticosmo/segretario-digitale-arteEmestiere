import { describe, it, expect, vi, beforeEach } from 'vitest';

// La route dipende da sessione Supabase e Gemini: li sostituiamo per provare SOLO i controlli della route.
vi.mock('server-only', () => ({}));
const state = vi.hoisted(() => ({ member: null as unknown, usage: [{ org_count: 0, user_count: 0 }] as unknown, usageErr: null as unknown,
  logErr: null as unknown, inserts: [] as unknown[], extractCalls: 0 }));
vi.mock('@/lib/supabase/server', () => ({ currentMember: async () => state.member }));
vi.mock('@/lib/ai/gemini', () => ({ extract: async () => { state.extractCalls++; return { ok: true, raw: {}, latencyMs: 5, model: 'test',
  data: { trascrizione: 'tinteggiatura 10 mq', oggetto: null, tipo_cliente: null, cliente: { nome: null, indirizzo: null, citta: null, telefono: null }, voci: [], rimosse: [], domande: [] } }; } }));

const { POST } = await import('@/app/api/estrai/route');

function sb() {
  return {
    rpc: async () => ({ data: state.usage, error: state.usageErr }),
    from: (t: string) => t === 'catalog_items'
      ? { select: () => ({ eq: () => ({ eq: async () => ({ data: [], error: null }) }) }) }
      : { insert: async (row: unknown) => { state.inserts.push(row); return { error: state.logErr }; } },
  };
}
const EMPTY = { client: { nome: '', indirizzo: '', citta: '', telefono: '' }, clientType: null, subject: '', items: [], questions: [] };
function req(fields: Record<string, string | Blob>, headers: Record<string, string> = {}) {
  const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return new Request('http://localhost/api/estrai', { method: 'POST', body: fd, headers });
}
const ok = () => req({ draft: JSON.stringify(EMPTY), text: 'tinteggiatura alloggio 10 metri quadri' });

beforeEach(() => {
  state.member = { sb: sb(), user: { id: 'u1' }, orgId: 'o1', role: 'member', org: { name: 'Prova', settings: {} } };
  state.usage = [{ org_count: 0, user_count: 0 }]; state.usageErr = null; state.logErr = null; state.inserts = []; state.extractCalls = 0;
});

describe('/api/estrai — controlli pre-beta', () => {
  it('413 se il corpo dichiarato supera il limite, prima di tutto il resto', async () => {
    state.member = null;
    const r = await POST(req({ text: 'x' }, { 'content-length': String(5 * 1024 * 1024) }));
    expect(r.status).toBe(413);
  });
  it('401 senza accesso', async () => {
    state.member = null; expect((await POST(ok())).status).toBe(401);
  });
  it('429 al tetto giornaliero, senza chiamare Gemini', async () => {
    state.usage = [{ org_count: 10, user_count: 150 }];
    const r = await POST(ok()); expect(r.status).toBe(429);
    expect((await r.json()).error).toMatch(/limite di 150/); expect(state.extractCalls).toBe(0);
  });
  it('503 se il conteggio non è disponibile (fail closed)', async () => {
    state.usageErr = { message: 'function ai_usage does not exist' };
    expect((await POST(ok())).status).toBe(503); expect(state.extractCalls).toBe(0);
  });
  it('400 con un draft malformato (non più errore 500)', async () => {
    expect((await POST(req({ draft: '{rotto', text: 'x' }))).status).toBe(400);
  });
  it('415 con un formato audio non ammesso', async () => {
    const r = await POST(req({ draft: JSON.stringify(EMPTY), audio: new File([new Uint8Array(10)], 'a', { type: 'video/mp4' }) }));
    expect(r.status).toBe(415);
  });
  it('413 con audio oltre 4 MB', async () => {
    const big = new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'a', { type: 'audio/webm' });
    expect((await POST(req({ draft: JSON.stringify(EMPTY), audio: big }))).status).toBe(413);
  });
  it('200: una sola chiamata a Gemini e registro scritto a nome dell\'utente', async () => {
    const r = await POST(ok()); expect(r.status).toBe(200);
    expect(state.extractCalls).toBe(1);
    expect(state.inserts[0]).toMatchObject({ org_id: 'o1', user_id: 'u1', valid: true });
  });
  it('503 se il registro non si scrive (il registro è anche il contatore)', async () => {
    state.logErr = { code: '42501' }; expect((await POST(ok())).status).toBe(503);
  });
});
