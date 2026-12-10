/** Errore sulle parole (WER) tra trascrizione umana e trascrizione automatica, con numeri normalizzati. */
import { normalizeNumbers } from '../src/lib/domain/local-extract';

export function normalizeForWer(t: string): string[] {
  return normalizeNumbers(t.toLowerCase())
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/(\d),(\d)/g, '$1.$2')            // 30,5 → 30.5 (non spezzare il numero sulla virgola)
    .replace(/[^\p{L}\p{N}.\s]/gu, ' ').replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .split(/\s+/).filter(Boolean);
}

export function wer(reference: string, hypothesis: string) {
  const r = normalizeForWer(reference), h = normalizeForWer(hypothesis);
  const d: number[][] = Array.from({ length: r.length + 1 }, (_, i) => [i, ...Array(h.length).fill(0)]);
  for (let j = 1; j <= h.length; j++) d[0]![j] = j;
  for (let i = 1; i <= r.length; i++) for (let j = 1; j <= h.length; j++)
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (r[i - 1] === h[j - 1] ? 0 : 1));
  const edits = d[r.length]![h.length]!;
  return { wer: r.length ? edits / r.length : (h.length ? 1 : 0), edits, words: r.length };
}
