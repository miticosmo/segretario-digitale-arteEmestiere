/**
 * Estrattore LOCALE (senza AI): modalità demo e riserva quando l'AI non è raggiungibile.
 * Restituisce lo stesso formato di Gemini (Extraction), così il resto dell'app non cambia.
 * Regole prudenti, come per il modello: misure mai stimate, dati cliente come detti,
 * prezzi solo se detti esplicitamente ("a 35 euro"), altrimenti listino.
 */
import type { CatalogItem, QuoteDraft, Unit } from './types';
import type { Extraction } from '../ai/schema';
import { suggestCatalog, catalogScope } from './catalog';
import { breveOf, stemsOf, lev } from './text';
import { parseNumber } from './numbers';

// ---------- Numeri scritti a lettere ("centottanta", "duemilacinquecento", "trenta e mezzo") ----------
const UNITS: Record<string, number> = {
  zero: 0, uno: 1, un: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9,
  dieci: 10, undici: 11, dodici: 12, tredici: 13, quattordici: 14, quindici: 15, sedici: 16,
  diciassette: 17, diciotto: 18, diciannove: 19,
};
const TENS: Array<[string, number]> = [
  ['novanta', 90], ['ottanta', 80], ['settanta', 70], ['sessanta', 60], ['cinquanta', 50], ['quaranta', 40], ['trenta', 30], ['venti', 20],
  ['novant', 90], ['ottant', 80], ['settant', 70], ['sessant', 60], ['cinquant', 50], ['quarant', 40], ['trent', 30], ['vent', 20],
];
const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function below100(s: string): number | null {
  if (s === '') return 0;
  if (s in UNITS) return UNITS[s]!;
  for (const [t, v] of TENS) if (s.startsWith(t)) { const r = s.slice(t.length); const u = r === '' ? 0 : UNITS[r]; return u == null || u > 9 ? null : v + u; }
  return null;
}
function below1000(s: string): number | null {
  const i = s.indexOf('cent');
  if (i < 0) return below100(s);
  const pre = s.slice(0, i), rest = s.slice(i + 4);
  const mult = pre === '' ? 1 : UNITS[pre];
  if (mult == null || mult < 1 || mult > 9) return null;
  // "cento", "centouno", ma anche "centottanta" (la o di cento si fonde con ottanta)
  const r = (rest.startsWith('o') ? below100(rest.slice(1)) : null) ?? below100(rest);
  return r == null ? null : mult * 100 + r;
}
/** Una parola italiana → numero (0-999999), o null. */
export function itWordToNumber(word: string): number | null {
  const s = strip(word);
  if (!/^[a-z]+$/.test(s) || s.length < 2) return null;
  if (s.startsWith('mille')) { const r = below1000(s.slice(5)); return r == null ? null : 1000 + r; }
  const k = s.indexOf('mila');
  if (k > 0) { const a = below1000(s.slice(0, k)), b = below1000(s.slice(k + 4)); return a == null || b == null ? null : a * 1000 + b; }
  return below1000(s);
}

const UNIT_WORDS = /^(metri|metro|mq|m2|ml|giorni|giorno|gg|pezzi|pezzo|pz|cadauno|a|quadri|quadrati|lineari)$/;
/** Sostituisce i numeri a lettere con cifre. "un/una/uno" solo se seguiti da un'unità di misura. */
export function normalizeNumbers(text: string): string {
  const toks = text.split(/(\s+)/);
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i]!; if (/^\s*$/.test(w)) continue;
    const m = w.match(/^([A-Za-zÀ-ÿ]+)([,.;:]?)$/); if (!m) continue;
    const n = itWordToNumber(m[1]!); if (n == null) continue;
    const next = strip((toks[i + 2] ?? '').replace(/[,.;:]/g, ''));
    if (['un', 'una', 'uno'].includes(strip(m[1]!)) && !UNIT_WORDS.test(next)) continue;
    toks[i] = String(n) + m[2];
  }
  return toks.join('').replace(/(\d+)\s+e\s+mezzo/gi, (_, d) => `${d},5`);
}

// ---------- Misure ----------
const QTY_RE = /(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)\s*(metri\s+quadr[ia]t?[io]?|metri\s+quadro|mq|m2|metri\s+lineari|ml|metri|metro|giorni|giorno|gg|pezzi|pezzo|pz|cadauno|a\s+corpo)?/i;
function unitOf(u: string | undefined): Unit | null {
  if (!u) return null; const s = strip(u);
  if (/quadr|^mq|^m2/.test(s)) return 'Mq';
  if (/lineari|^ml/.test(s)) return 'Ml';
  if (/giorn|^gg/.test(s)) return 'gg';
  if (/pezz|^pz|cadauno/.test(s)) return 'Pezzo';
  if (/corpo/.test(s)) return 'A corpo';
  return null;                                   // "metri" da solo: ambiguo, si usa l'unità di catalogo
}
const SPOKEN: Record<Unit, string> = { Mq: 'metri quadri', Ml: 'metri lineari', 'A corpo': 'a corpo', gg: 'giorni', 'Q.tà': 'pezzi', Pezzo: 'pezzi' };

// ---------- Dati cliente ----------
const CAP = "[A-ZÀ-Ý][A-Za-zÀ-ÿ'’]+";
function clientOf(original: string) {
  const tipo = /\bcondomini[oa]\b/i.test(original) ? 'condominio' : /\b(azienda|ditta|societ[aà]|srl|spa|snc)\b/i.test(original) ? 'azienda' : /\bprivat[oa]\b/i.test(original) ? 'privato' : null;
  const cond = original.match(new RegExp(`\\b[Cc]ondominio\\s+(${CAP}(?:\\s+${CAP}){0,2})`));
  const pers = original.match(new RegExp(`\\b(?:[Ss]ignor[ae]?|[Ss]ig\\.?(?:ra)?|[Dd]ottor(?:essa)?)\\s+(${CAP}(?:\\s+${CAP})?)`));
  const nome = cond ? `Condominio ${cond[1]}` : pers ? pers[1]! : null;
  const ind = original.match(/\b(?:via|viale|piazza|piazzale|corso|strada|vicolo|largo)\s+[A-ZÀ-Ýa-zà-ÿ'’ ]+?\s\d+[a-zA-Z]?\b/i);
  const tel = original.replace(/[\s.]/g, '').match(/(?:\+39)?(3\d{8,9}|0\d{6,10})/);
  // Città: un segmento breve di sole parole maiuscole subito dopo nome o indirizzo (come detto, mai corretto)
  let citta: string | null = null;
  const segs = original.split(/[,.;\n]+/).map((s) => s.trim()).filter(Boolean);
  for (let i = 1; i < Math.min(segs.length, 6); i++) {
    const s = segs[i]!, prev = segs[i - 1]!;
    if (!new RegExp(`^${CAP}(?:\\s+${CAP}){0,2}$`).test(s) || /\d/.test(s) || catalogScope(s)) continue;
    if ((nome && prev.includes(nome.replace(/^Condominio /, ''))) || (ind && prev.includes(ind[0]))) { citta = s; break; }
  }
  return { tipo: tipo as Extraction['tipo_cliente'], cliente: { nome, indirizzo: ind ? ind[0] : null, citta, telefono: tel ? tel[0] : null } };
}

const CLIENT_START = /^(cliente|signor|signora|sig|dott|dottor|dottoressa|condominio|ditta|azienda|societ|via|viale|piazza|piazzale|corso|strada|vicolo|largo|tel|telefono|cellulare|numero|privato|privata)\b/;
function isClientSegment(seg: string, c: Extraction['cliente']): boolean {
  const low = strip(seg);
  if (CLIENT_START.test(low) && !/\d+\s*(metri|mq|ml|euro)/.test(low)) return true;
  return [c.nome, c.indirizzo, c.citta, c.telefono].some((v) => v && strip(v) === low);
}

/** Estrae dalla NUOVA dettatura (solo il pezzo appena detto) e restituisce lo stato completo, come Gemini:
 *  le proposte non ancora confermate vengono riportate con il loro id (altrimenti applyExtraction le toglierebbe),
 *  le voci confermate restano intoccate salvo "anzi …" o "togli …" espliciti. */
export function localExtract(text: string, catalog: CatalogItem[], draft: QuoteDraft): Extraction {
  const original = text.trim();
  const norm = normalizeNumbers(original);
  const { tipo, cliente } = clientOf(original);
  const rimosse: string[] = [], domande: string[] = [];
  const voci: Extraction['voci'] = draft.items.filter((v) => v.needsCheck).map((v) => ({
    id: v.id, catalogo_id: v.catalogCode, descr_libera: v.catalogCode ? null : v.descr, unita: v.unit, qta: v.qty,
    numero_incerto: v.uncertainNumber, prezzo_dettato: v.priceSource === 'dettato' && v.priceCents != null ? v.priceCents / 100 : null,
    evidenza: v.evidence, confermata: false, modificata: false,
  }));
  const segments = norm.split(/[.;\n]+|,\s+/).map((s) => s.trim()).filter(Boolean);

  for (const seg of segments) {
    const low = strip(seg);
    // Correzione a voce: "anzi 210" → ultima voce
    const anzi = low.match(/^anzi\s+(\d+(?:[.,]\d+)?)/);
    if (anzi) {
      const q = parseNumber(anzi[1]!);
      if (voci.length) { const v = voci[voci.length - 1]!; v.qta = q; v.numero_incerto = false; v.evidenza = seg.slice(0, 120); v.modificata = v.id != null; }
      else {                                       // nessuna proposta aperta: corregge l'ultima voce confermata
        const last = draft.items[draft.items.length - 1];
        if (last) voci.push({ id: last.id, catalogo_id: last.catalogCode, descr_libera: last.catalogCode ? null : last.descr, unita: last.unit, qta: q,
          numero_incerto: false, prezzo_dettato: last.priceSource !== 'listino' && last.priceCents != null ? last.priceCents / 100 : null,
          evidenza: seg.slice(0, 120), confermata: true, modificata: true });
      }
      continue;
    }
    // Rimozione a voce: "togli la piattaforma"
    const rm = low.match(/^(?:togli|toglie|elimina|rimuovi|cancella|leva)\s+(.+)$/);
    if (rm) {
      const st = stemsOf(rm[1]!);
      const hit = (d: string) => { const ws = stemsOf(breveOf(d)); return st.some((a) => a.length > 3 && ws.some((b) => a === b || lev(a, b) <= 1)); };
      for (const it of draft.items) if (hit(it.descr)) rimosse.push(it.id);
      for (let i = voci.length - 1; i >= 0; i--) {
        const v = voci[i]!;
        if (hit(v.descr_libera ?? catalog.find((c) => c.code === v.catalogo_id)?.descrShort ?? '')) voci.splice(i, 1);
      }
      continue;
    }
    if (isClientSegment(seg, cliente)) continue;   // nome, indirizzo, città, telefono: non sono lavorazioni
    const PRICE_RE = /\ba\s+(\d+(?:[.,]\d+)?)\s*(?:euro|€)/i;
    const price = seg.match(PRICE_RE);
    const noPrice = seg.replace(PRICE_RE, ' ');               // "a 35 euro" non è una quantità
    const corpo = /\ba\s+corpo\b/i.test(noPrice);
    const qm = noPrice.match(QTY_RE);
    const qty = qm ? parseNumber(qm[1]!) : corpo ? 1 : null;  // "a corpo" senza numero = 1
    const unitSaid = unitOf(qm?.[2]) ?? (corpo ? 'A corpo' : null);
    // Lavorazione = parola del mestiere, oppure misura con unità / prezzo detto (es. "pulizia finale a 150 euro a corpo")
    if (!catalogScope(seg) && !unitSaid && !price) continue;
    const c = suggestCatalog(noPrice.replace(QTY_RE, ' ').replace(/\ba\s+corpo\b/i, ' '), catalog);
    const unit: Unit = c ? c.unit : unitSaid ?? 'Mq';
    voci.push({
      id: null, catalogo_id: c ? c.code : null,
      descr_libera: c ? null : noPrice.replace(QTY_RE, '').replace(/\ba\s+corpo\b/i, '').replace(/\s+/g, ' ').trim().replace(/^./, (x) => x.toUpperCase()),
      unita: unit, qta: qty,
      numero_incerto: qty != null && (!unitSaid || (c != null && unitSaid !== c.unit)),
      prezzo_dettato: price ? parseNumber(price[1]!) : null,
      evidenza: seg.slice(0, 120), confermata: false, modificata: false,
    });
  }
  for (const v of voci) {
    const label = v.descr_libera ?? catalog.find((c) => c.code === v.catalogo_id)?.descrShort ?? 'questa lavorazione';
    if (v.qta == null) domande.push(`Quanti ${SPOKEN[v.unita as Unit] ?? 'metri quadri'} di ${breveOf(label).toLowerCase()}?`);
    else if (v.numero_incerto) domande.push(`Confermi ${String(v.qta).replace('.', ',')} ${SPOKEN[v.unita as Unit] ?? ''} per ${breveOf(label).toLowerCase()}?`);
  }
  return { trascrizione: original, oggetto: null, tipo_cliente: tipo, cliente, voci: voci.slice(0, 30), rimosse: [...new Set(rimosse)], domande: domande.slice(0, 5) };
}
