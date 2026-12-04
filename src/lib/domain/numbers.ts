/**
 * Parsing numerico all'italiana, tollerante ma mai "creativo":
 * "8,5" "8.5" "1350" "1.350" "1.350,50". Il punto vale come migliaia solo se
 * seguito da gruppi di 3 cifre. Restituisce null se il testo non è un numero.
 */
export function parseNumber(v: unknown): number | null {
  if (v === '' || v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let s = v.trim().replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  if (!/^\d*\.?\d+$/.test(s) && !/^\d+\.?$/.test(s)) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/** Quantità restituita dal modello: numero o testo con unità ("230 mq", "1.350", "230,5"). */
export function parseQty(x: unknown): number | null {
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  if (typeof x !== 'string') return null;
  const m = x.match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?/);
  return m ? parseNumber(m[0]) : null;
}

export const toCents = (euro: number): number => Math.round(euro * 100);
export const fmtEuro = (cents: number): string =>
  new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(cents / 100);
export const fmtNum = (n: number | null): string => (n == null ? '' : String(n).replace('.', ','));
