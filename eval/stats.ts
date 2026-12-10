/** Statistica minima e senza dipendenze, deterministica (bootstrap con seme fisso). */

export interface Rate { k: number; n: number; rate: number | null; lo: number | null; hi: number | null }

/** Intervallo di Wilson al 95%: corretto anche con pochi casi e con percentuali vicine a 0 o 100%. */
export function wilson(k: number, n: number, z = 1.959964): Rate {
  if (n === 0) return { k, n, rate: null, lo: null, hi: null };
  const p = k / n, z2 = z * z, den = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / den, half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den;
  return { k, n, rate: p, lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Generatore pseudocasuale con seme (mulberry32): stessi dati → stesso intervallo. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Intervallo bootstrap (percentili) della mediana. */
export function bootstrapMedianCI(xs: number[], iters = 2000, seed = 20261210): { lo: number | null; hi: number | null } {
  if (xs.length < 2) return { lo: null, hi: null };
  const r = rng(seed), meds: number[] = [];
  for (let i = 0; i < iters; i++) meds.push(median(Array.from({ length: xs.length }, () => xs[Math.floor(r() * xs.length)]!))!);
  meds.sort((a, b) => a - b);
  return { lo: meds[Math.floor(0.025 * iters)]!, hi: meds[Math.ceil(0.975 * iters) - 1]! };
}

/** McNemar esatto (binomiale, bilaterale). b = corretto solo in A, c = corretto solo in B, sulle stesse voci. */
export function mcnemarExact(b: number, c: number): number {
  const n = b + c; if (n === 0) return 1;
  const k = Math.min(b, c); let p = 0;
  let coef = 1; // C(n,0)
  for (let i = 0; i <= k; i++) { if (i > 0) coef = (coef * (n - i + 1)) / i; p += coef; }
  return Math.min(1, (2 * p) / 2 ** n);
}

/** Kappa di Cohen tra due annotatori sulle stesse etichette categoriali. */
export function cohenKappa(a: string[], b: string[]): number | null {
  if (a.length !== b.length || !a.length) return null;
  const n = a.length, cats = [...new Set([...a, ...b])];
  const po = a.filter((x, i) => x === b[i]).length / n;
  const pe = cats.reduce((s, c) => s + (a.filter((x) => x === c).length / n) * (b.filter((x) => x === c).length / n), 0);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}
