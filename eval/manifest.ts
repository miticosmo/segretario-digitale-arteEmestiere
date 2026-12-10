/**
 * Impronte del set di riferimento. Il set di verifica si CONGELA: se il file cambia dopo il congelamento,
 * la valutazione si rifiuta di partire (i numeri non sarebbero più confrontabili né credibili).
 * Uso: npm run eval:manifest            → aggiorna le impronte di dev e degli audio
 *      npm run eval:manifest -- --freeze → congela anche test.jsonl (da fare UNA volta, prima di guardare i risultati)
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseJsonl } from './schema';

export const GOLDEN = new URL('./golden/', import.meta.url).pathname;
export const MANIFEST = `${GOLDEN}MANIFEST.json`;
export interface Manifest { dev: { sha256: string; cases: number }; test: { sha256: string; cases: number; frozenAt: string | null }; audio: Record<string, string> }

export const sha256 = (buf: Buffer | string) => createHash('sha256').update(buf).digest('hex');
const read = (f: string) => readFileSync(`${GOLDEN}${f}`, 'utf8');

export function verifyManifest(): { ok: boolean; problems: string[] } {
  if (!existsSync(MANIFEST)) return { ok: false, problems: ['MANIFEST.json mancante: esegui npm run eval:manifest'] };
  const m = JSON.parse(readFileSync(MANIFEST, 'utf8')) as Manifest, problems: string[] = [];
  if (sha256(read('dev.jsonl')) !== m.dev.sha256) problems.push('dev.jsonl è cambiato: aggiorna le impronte con npm run eval:manifest');
  if (m.test.frozenAt && sha256(read('test.jsonl')) !== m.test.sha256) problems.push(`test.jsonl è cambiato dopo il congelamento del ${m.test.frozenAt}: i risultati non sarebbero confrontabili`);
  return { ok: !problems.length, problems };
}

function main() {
  const freeze = process.argv.includes('--freeze');
  const old: Manifest | null = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : null;
  const dev = read('dev.jsonl'), test = read('test.jsonl');
  const all = [...parseJsonl(dev, 'dev.jsonl'), ...parseJsonl(test, 'test.jsonl')];
  if (old?.test.frozenAt && sha256(test) !== old.test.sha256) throw new Error(`test.jsonl è congelato dal ${old.test.frozenAt}: per cambiarlo crea una nuova versione del set (test-v2.jsonl) e documentalo.`);
  const audio: Record<string, string> = {};
  for (const c of all) if (c.audio) audio[c.audio.file] = c.audio.sha256;
  const m: Manifest = {
    dev: { sha256: sha256(dev), cases: parseJsonl(dev).length },
    test: { sha256: sha256(test), cases: parseJsonl(test).length, frozenAt: old?.test.frozenAt ?? (freeze ? new Date().toISOString() : null) },
    audio,
  };
  writeFileSync(MANIFEST, JSON.stringify(m, null, 2) + '\n');
  console.log(`MANIFEST aggiornato: dev ${m.dev.cases} casi, test ${m.test.cases} casi${m.test.frozenAt ? ` (congelato ${m.test.frozenAt})` : ' (non congelato)'}.`);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) main();
