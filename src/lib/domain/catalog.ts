import type { CatalogItem } from './types';
import { kwHit, lev, stemsOf, wordsOf } from './text';

/** Parole chiave per categoria: pre-filtro del catalogo da mandare al modello (meno token). */
export const CATEGORY_KEYWORDS: Record<string, string[]> = {
  segnaletica: ['segnaletic', 'strisc', 'percors', 'pedonal', 'parchegg', 'cordol', 'giallo', 'delimit'],
  resina_pavimenti: ['resin', 'epossid', 'paviment', 'massett', 'farmacrete', 'sguscia'],
  ferro_ringhiere: ['ringhier', 'ferro', 'cancell', 'portone', 'portoni', 'serrament', 'carrell', 'termo', 'verniciat', 'smalto', 'legno', 'antiruggin', 'corrimano', 'inferriat'],
  botole_cartongesso: ['botol', 'cartongess', 'controsoffit'],
  noleggio: ['piattaform', 'cestell', 'ponteggi', 'noleggi', 'quota', 'altezza'],
  ripristini: ['ripristin', 'crep', 'fori', 'intonac', 'scrost', 'infiltraz', 'umidit', 'rasatur', 'stucc'],
  tinteggiatura_esterni: ['facciat', 'estern', 'cornicion', 'balcon', 'muret', 'condomin'],
  tinteggiatura_interni: ['tinteggi', 'pittur', 'imbianc', 'paret', 'soffitt', 'alloggi', 'appartament', 'stanz', 'camer', 'scal', 'intern', 'vano', 'bagno', 'cucina', 'uffic'],
};

/** Categorie pertinenti al testo (+ quelle delle voci già presenti). null = manda il catalogo completo. */
export function catalogScope(text: string, existingCategories: string[] = []): Set<string> | null {
  const words = wordsOf(text);
  const cats = new Set(Object.keys(CATEGORY_KEYWORDS).filter((c) => CATEGORY_KEYWORDS[c]!.some((k) => kwHit(words, k))));
  existingCategories.forEach((c) => cats.add(c));
  if (!cats.size) return null;
  cats.add('noleggio'); cats.add('altro');
  return cats;
}

/** Per una voce libera: la voce di catalogo più simile. Solo PROPOSTA, la applica l'utente. */
export function suggestCatalog(text: string, catalog: CatalogItem[]): CatalogItem | null {
  const st = stemsOf(text);
  if (!st.length) return null;
  let best: CatalogItem | null = null, score = 0;
  for (const c of catalog) {
    const cs = stemsOf(c.descrShort + ' ' + c.descrLong.slice(0, 220));
    const hit = (a: string) => cs.some((b) => a === b || (a.length >= 5 && lev(a, b) <= 1));
    if (!hit(st[0]!)) continue;                       // la lavorazione deve corrispondere
    const sc = st.filter(hit).length;
    if (sc > score) { score = sc; best = c; }
  }
  return score >= Math.min(2, st.length) ? best : null;
}
