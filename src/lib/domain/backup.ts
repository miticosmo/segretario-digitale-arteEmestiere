import { canonical, sha256 } from './hash';

export const BACKUP_APP = 'segretario-digitale';
export const BACKUP_SCHEMA = 1;
export interface Backup { app: string; schemaVersion: number; exportedAt: string; data: Record<string, unknown>; sha256: string }

/** Copia di sicurezza con codice di controllo: al ripristino rifiuta un file danneggiato, troncato, modificato a mano
 *  o di un'altra app. LIMITE: l'impronta non ha chiave, quindi chi altera il file di proposito può ricalcolarla.
 *  Non è una prova di integrità contro la manomissione: per quella serve la versione lato server (registro e firma). */
export async function buildBackup(data: Record<string, unknown>, exportedAt = new Date().toISOString()): Promise<Backup> {
  return { app: BACKUP_APP, schemaVersion: BACKUP_SCHEMA, exportedAt, data, sha256: await sha256(canonical({ exportedAt, data })) };
}

export async function verifyBackup(raw: unknown): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  const b = raw as Partial<Backup>;
  if (!b || typeof b !== 'object' || b.app !== BACKUP_APP) return { ok: false, error: 'Il file non è una copia del Segretario Digitale.' };
  if (b.schemaVersion !== BACKUP_SCHEMA) return { ok: false, error: 'Copia di una versione non compatibile.' };
  if (!b.data || typeof b.data !== 'object' || typeof b.exportedAt !== 'string') return { ok: false, error: 'File incompleto.' };
  if ((await sha256(canonical({ exportedAt: b.exportedAt, data: b.data }))) !== b.sha256) return { ok: false, error: 'Il file è stato modificato o è danneggiato: ripristino annullato.' };
  return { ok: true, data: b.data };
}

export interface FeedbackEntry { rating: 'ottimo' | 'discreto' | 'pessimo'; issues: string[]; itemsProposed: number; itemsCorrected: number; fieldsCorrected: string[]; at?: string }

/** Rapporto per MitiCosmo: SOLO voti e metriche. Le chiavi sono ricostruite una per una,
 *  così nessun campo inatteso (es. dati del cliente) può finire nel file. */
export function feedbackReport(list: FeedbackEntry[], appVersion: string) {
  const clean = list.map((f) => ({ rating: f.rating, issues: [...f.issues], itemsProposed: f.itemsProposed, itemsCorrected: f.itemsCorrected,
    fieldsCorrected: [...f.fieldsCorrected], at: f.at }));
  const count = (r: string) => clean.filter((f) => f.rating === r).length;
  const issues: Record<string, number> = {};
  clean.forEach((f) => f.issues.forEach((i) => { issues[i] = (issues[i] ?? 0) + 1; }));
  const prop = clean.reduce((a, f) => a + f.itemsProposed, 0), corr = clean.reduce((a, f) => a + f.itemsCorrected, 0);
  return { app: BACKUP_APP, appVersion, createdAt: new Date().toISOString(), preventivi: clean.length,
    voti: { ottimo: count('ottimo'), discreto: count('discreto'), pessimo: count('pessimo') }, motivi: issues,
    vociCorrettePct: prop ? Math.round((corr / prop) * 100) : null, dettaglio: clean };
}
