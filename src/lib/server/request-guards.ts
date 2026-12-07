/**
 * Controlli sulle richieste a /api/estrai, separati dalla route per poterli testare.
 * Limiti della piattaforma: Netlify accetta al massimo 6 MB per richiesta e, per i dati binari
 * (codificati in base64 dalla piattaforma, +30% circa), di fatto ~4,5 MB. Stiamo sotto con margine.
 */
export const LIMITS = {
  /** Audio: 4 MB ≈ 15 minuti di Opus a 32 kbps. Il registratore si ferma prima (vedi useRecorder). */
  audioBytes: 4 * 1024 * 1024,
  /** Richiesta intera (audio + bozza + testo): sotto i 4,5 MB effettivi di Netlify. */
  requestBytes: 4.4 * 1024 * 1024,
  /** Bozza serializzata: 40 voci da 2000 caratteri stanno ampiamente sotto. Protegge anche il parser. */
  draftChars: 200_000,
  textChars: 8_000,
} as const;

export const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/aac'] as const;

export type GuardError = { status: 400 | 413 | 415 | 429 | 503; error: string };

/** Rifiuta subito le richieste dichiaratamente troppo grandi, prima di leggerne il corpo. */
export function checkContentLength(header: string | null): GuardError | null {
  if (header == null) return null;                       // chunked: controlliamo poi le singole parti
  const n = Number(header);
  if (!Number.isFinite(n) || n < 0) return { status: 400, error: 'richiesta non valida' };
  if (n > LIMITS.requestBytes) return { status: 413, error: 'Registrazione troppo lunga: dividi la dettatura in più parti (massimo circa 10 minuti).' };
  return null;
}

/** Il campo `draft` arriva come testo JSON: mai un JSON.parse non protetto, mai stringhe enormi. */
export function parseDraftField(raw: FormDataEntryValue | null): { ok: true; value: unknown } | ({ ok: false } & GuardError) {
  if (raw == null) return { ok: true, value: {} };
  if (typeof raw !== 'string') return { ok: false, status: 400, error: 'stato non valido' };
  if (raw.length > LIMITS.draftChars) return { ok: false, status: 413, error: 'preventivo troppo grande' };
  try { return { ok: true, value: JSON.parse(raw) }; }
  catch { return { ok: false, status: 400, error: 'stato non valido' }; }
}

/** Audio: tipo ammesso e dimensione. `null` = nessun audio (dettatura solo testo). */
export function checkAudio(file: FormDataEntryValue | null): { ok: true; file: File | null } | ({ ok: false } & GuardError) {
  if (!(file instanceof File) || file.size === 0) return { ok: true, file: null };
  const mime = (file.type.split(';')[0] ?? '').trim().toLowerCase();
  if (!(AUDIO_TYPES as readonly string[]).includes(mime)) return { ok: false, status: 415, error: 'formato audio non supportato' };
  if (file.size > LIMITS.audioBytes) return { ok: false, status: 413, error: 'Registrazione troppo lunga: dividi la dettatura in più parti (massimo circa 10 minuti).' };
  return { ok: true, file };
}

export interface AiQuota { perOrg: number; perUser: number }

/** Tetti giornalieri configurabili (variabili d'ambiente), con valori prudenti per una piccola impresa. */
export function quotaFromEnv(env: Record<string, string | undefined>): AiQuota {
  const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : d; };
  return { perOrg: num(env.AI_DAILY_LIMIT_ORG, 300), perUser: num(env.AI_DAILY_LIMIT_USER, 150) };
}

/** Decisione sul tetto: `usage` nullo = conteggio non disponibile → si nega (meglio un rifiuto che una spesa senza controllo). */
export function quotaDecision(usage: { org_count: number; user_count: number } | null, q: AiQuota): GuardError | null {
  if (!usage) return { status: 503, error: 'Servizio momentaneamente non disponibile: riprova tra poco.' };
  if (usage.user_count >= q.perUser) return { status: 429, error: `Hai raggiunto il limite di ${q.perUser} dettature nelle ultime 24 ore. Riprova più tardi o scrivi le voci a mano.` };
  if (usage.org_count >= q.perOrg) return { status: 429, error: `L'azienda ha raggiunto il limite di ${q.perOrg} dettature nelle ultime 24 ore. Riprova più tardi.` };
  return null;
}
