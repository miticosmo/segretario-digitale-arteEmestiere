import { describe, it, expect } from 'vitest';
import { LIMITS, checkContentLength, parseDraftField, checkAudio, quotaFromEnv, quotaDecision } from '@/lib/server/request-guards';

const file = (bytes: number, type: string) => new File([new Uint8Array(bytes)], 'dettatura', { type });

describe('dimensione della richiesta', () => {
  it('sotto i limiti di Netlify (4,5 MB effettivi per dati binari)', () => {
    expect(LIMITS.requestBytes).toBeLessThan(4.5 * 1024 * 1024);
    expect(LIMITS.audioBytes).toBeLessThan(LIMITS.requestBytes);
  });
  it('rifiuta subito un corpo dichiarato troppo grande', () => {
    expect(checkContentLength(String(5 * 1024 * 1024))).toMatchObject({ status: 413 });
    expect(checkContentLength('abc')).toMatchObject({ status: 400 });
    expect(checkContentLength('1024')).toBeNull();
    expect(checkContentLength(null)).toBeNull();
  });
});

describe('campo draft', () => {
  it('JSON malformato → 400, non un errore 500', () => {
    expect(parseDraftField('{rotto')).toMatchObject({ ok: false, status: 400 });
  });
  it('stringa enorme → 413 prima del parse', () => {
    expect(parseDraftField('"' + 'x'.repeat(LIMITS.draftChars + 1) + '"')).toMatchObject({ ok: false, status: 413 });
  });
  it('file al posto del testo → 400; assente → oggetto vuoto; valido → valore', () => {
    expect(parseDraftField(file(10, 'application/json'))).toMatchObject({ ok: false, status: 400 });
    expect(parseDraftField(null)).toEqual({ ok: true, value: {} });
    expect(parseDraftField('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });
});

describe('audio', () => {
  it('tipi ammessi, anche con codec dichiarato', () => {
    expect(checkAudio(file(1000, 'audio/webm;codecs=opus'))).toMatchObject({ ok: true });
    expect(checkAudio(file(1000, 'video/mp4'))).toMatchObject({ ok: false, status: 415 });
  });
  it('oltre 4 MB → 413 con messaggio comprensibile', () => {
    const r = checkAudio(file(LIMITS.audioBytes + 1, 'audio/webm'));
    expect(r).toMatchObject({ ok: false, status: 413 });
    expect((r as { error: string }).error).toMatch(/più parti/);
  });
  it('nessun audio o file vuoto → dettatura solo testo', () => {
    expect(checkAudio(null)).toEqual({ ok: true, file: null });
    expect(checkAudio(file(0, 'audio/webm'))).toEqual({ ok: true, file: null });
  });
});

describe('tetto giornaliero AI', () => {
  const q = quotaFromEnv({});
  it('valori predefiniti e configurazione', () => {
    expect(q).toEqual({ perOrg: 300, perUser: 150 });
    expect(quotaFromEnv({ AI_DAILY_LIMIT_ORG: '50', AI_DAILY_LIMIT_USER: 'x' })).toEqual({ perOrg: 50, perUser: 150 });
    expect(quotaFromEnv({ AI_DAILY_LIMIT_ORG: '-3' }).perOrg).toBe(300);
  });
  it('sotto il tetto passa, al tetto si ferma (per utente e per azienda)', () => {
    expect(quotaDecision({ org_count: 10, user_count: 5 }, q)).toBeNull();
    expect(quotaDecision({ org_count: 10, user_count: 150 }, q)).toMatchObject({ status: 429 });
    expect(quotaDecision({ org_count: 300, user_count: 0 }, q)).toMatchObject({ status: 429 });
  });
  it('conteggio non disponibile → nega (fail closed)', () => {
    expect(quotaDecision(null, q)).toMatchObject({ status: 503 });
  });
});
