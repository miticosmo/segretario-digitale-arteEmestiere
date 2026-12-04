/** Utilità testuali: descrizione breve, distanza di modifica, radici tolleranti. */
export function breveOf(d: string): string {
  let t = String(d || '').replace(/^[\s*•-]+/, '')
    .replace(/^(lavorazione|esecuzione di|realizzazione di|per eseguire)\s+/i, '')
    .replace(/\s+/g, ' ').trim();
  t = t.split(/(?<=\S)[.;:](?:\s|$)|\s\(|,\s(?:con|previa|compres|mediante)\s/i)[0] ?? t;
  if (t.length > 60) t = t.split(/\s(?:con|previa|mediante)\s/i)[0] ?? t;
  if (t.length > 70) t = t.slice(0, 70).replace(/\s+\S*$/, '') + '…';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Levenshtein O(m·n) con due righe: tollera parole storpiate dalla dettatura. */
export function lev(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n]!;
}

export const wordsOf = (t: string): string[] =>
  String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/).filter((w) => w.length >= 3);

/** Radice corta (<5) solo come inizio esatto; lunga: tolleranza 1 (5-6) o 2 (>=7). */
export function kwHit(words: string[], stem: string): boolean {
  if (stem.length < 5) return words.some((w) => w.startsWith(stem));
  const tol = stem.length >= 7 ? 2 : 1;
  return words.some((w) => w.startsWith(stem) || (w.length >= stem.length - 1 && lev(w.slice(0, stem.length), stem) <= tol));
}

const STOP = new Set(['della', 'delle', 'degli', 'sulla', 'sulle', 'circa', 'metri', 'quadri', 'lineari']);
export const stemsOf = (t: string): string[] =>
  [...new Set(wordsOf(t).filter((w) => w.length >= 5 && !STOP.has(w)).map((w) => w.slice(0, 6)))];
