/**
 * Abbinamento ottimo tra voci attese e voci proposte (algoritmo ungherese, O(n³), n ≤ 30).
 * Costo 0 se il codice proposto è tra quelli ammessi; altrimenti 1 − somiglianza dei testi (radici delle parole).
 * Sotto MIN_SIM due voci non si abbinano: diventano "mancante" e "in più".
 */
import { stemsOf, breveOf } from '../src/lib/domain/text';
import type { QuoteItem } from '../src/lib/domain/types';
import type { GoldenVoce } from './schema';

export const MIN_SIM = 0.35;
const NO = 1e6;

/** Somiglianza di Jaccard tra le radici delle parole (0..1). */
export function textSim(a: string, b: string): number {
  const A = new Set(stemsOf(a)), B = new Set(stemsOf(b));
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export function pairCost(e: GoldenVoce, p: Pick<QuoteItem, 'catalogCode' | 'descr'>): number {
  if (e.codici_ammessi && e.codici_ammessi.length && p.catalogCode && e.codici_ammessi.includes(p.catalogCode)) return 0;
  const s = Math.max(textSim(e.descr, breveOf(p.descr)), textSim(e.descr, p.descr.slice(0, 160)));
  return s < MIN_SIM ? NO : Math.max(0.01, 1 - s);
}

/** Algoritmo ungherese con potenziali per una matrice n×m (n ≤ m). Restituisce per ogni riga la colonna. */
function hungarian(cost: number[][]): number[] {
  const n = cost.length, m = cost[0]?.length ?? 0;
  const u = new Array(n + 1).fill(0), v = new Array(m + 1).fill(0), p = new Array(m + 1).fill(0), way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i; let j0 = 0;
    const minv = new Array(m + 1).fill(Infinity), used = new Array(m + 1).fill(false);
    do {
      used[j0] = true; const i0 = p[j0]; let delta = Infinity, j1 = 0;
      for (let j = 1; j <= m; j++) if (!used[j]) {
        const cur = cost[i0 - 1]![j - 1]! - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) { if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta; }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const ans = new Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j]) ans[p[j] - 1] = j - 1;
  return ans;
}

export interface Alignment { pairs: Array<{ e: number; p: number; cost: number }>; missing: number[]; extra: number[] }

export function align(expected: GoldenVoce[], proposed: Array<Pick<QuoteItem, 'catalogCode' | 'descr'>>): Alignment {
  const E = expected.length, P = proposed.length;
  if (!E || !P) return { pairs: [], missing: [...Array(E).keys()], extra: [...Array(P).keys()] };
  const C = expected.map((e) => proposed.map((p) => pairCost(e, p)));
  const transposed = E > P;
  const M = transposed ? proposed.map((_, j) => expected.map((__, i) => C[i]![j]!)) : C;
  const rowTo = hungarian(M);
  const pairs: Alignment['pairs'] = [];
  rowTo.forEach((col, row) => {
    if (col < 0) return;
    const [e, p] = transposed ? [col, row] : [row, col];
    const c = C[e]![p]!; if (c < NO) pairs.push({ e, p, cost: c });
  });
  const eUsed = new Set(pairs.map((x) => x.e)), pUsed = new Set(pairs.map((x) => x.p));
  return { pairs: pairs.sort((a, b) => a.e - b.e), missing: [...Array(E).keys()].filter((i) => !eUsed.has(i)), extra: [...Array(P).keys()].filter((j) => !pUsed.has(j)) };
}
