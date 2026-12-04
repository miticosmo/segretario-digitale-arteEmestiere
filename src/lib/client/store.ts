/** Salvataggi nel browser (modalità demo e bozza in corso). Sempre in try/catch:
 *  lo storage può essere pieno, disattivato o svuotato dall'utente. Nessun dato inviato altrove. */
const NS = 'segdig.';
export function load<T>(key: string, fallback: T): T {
  try { const s = localStorage.getItem(NS + key); return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; }
}
export function save(key: string, value: unknown): boolean {
  try { localStorage.setItem(NS + key, JSON.stringify(value)); return true; } catch { return false; }
}
export function remove(key: string) { try { localStorage.removeItem(NS + key); } catch { /* niente */ } }

/** Numero locale "P2026-007": in modalità completa lo assegna il database (next_quote_number). */
export function nextLocalNumber(now = new Date()): string {
  const y = now.getFullYear();
  const c = load<{ year: number; n: number }>('counter', { year: y, n: 0 });
  const n = c.year === y ? c.n + 1 : 1;
  save('counter', { year: y, n });
  return `P${y}-${String(n).padStart(3, '0')}`;
}
