/**
 * Dal foglio «Banco di prova dettature» al JSONL del set di riferimento.
 * Dal foglio: scarica i fogli «Dettature» e «Voci attese» come CSV (menu del foglio → Scarica → CSV).
 * Uso: npm run eval:from-sheet -- Dettature.csv "Voci attese.csv" [--annotatore B] > eval/golden/nuovi.jsonl
 * - Le righe ESEMPIO e quelle senza ID sono saltate.
 * - Lo split dev/test è deterministico (impronta dell'ID): non lo sceglie chi annota, così non si «aggiusta» il test.
 * - I codici di catalogo restano da annotare ([]): non li proponiamo con lo stesso algoritmo che stiamo valutando.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { GoldenCase } from './schema';
import { parseNumber } from '../src/lib/domain/numbers';
import { UNITS, type Unit } from '../src/lib/domain/types';

/** CSV RFC 4180: virgolette, virgolette raddoppiate, a capo dentro le celle. Separatore , oppure ; (come la prima riga). */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, ''), first = t.split('\n')[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const asObjects = (rows: string[][]) => { const [h = [], ...rest] = rows; return rest.map((r) => Object.fromEntries(h.map((k, i) => [k.trim(), (r[i] ?? '').trim()]))); };
export const splitOf = (id: string) => (createHash('sha256').update(id).digest()[0]! < 0.6 * 256 ? 'dev' : 'test');
const TIPO: Record<string, 'privato' | 'azienda' | 'condominio' | null> = { privato: 'privato', azienda: 'azienda', condominio: 'condominio', 'non detto': null };
const DIFF: Record<string, string> = { normale: 'normale', rumore: 'rumore', dialetto: 'dialetto', correzioni: 'correzioni', 'dati mancanti': 'dati-mancanti' };

export function sheetToCases(dettatureCsv: string, vociCsv: string, annotatore = 'A'): GoldenCase[] {
  const voci = asObjects(parseCsv(vociCsv));
  return asObjects(parseCsv(dettatureCsv))
    .filter((d) => d['ID'] && !/^ESEMPIO/i.test(d['ID']!))
    .map((d) => {
      const id = d['ID']!.toUpperCase().replace(/[^A-Z0-9-]/g, '');
      const tipo = (d['Tipo cliente atteso'] ?? '').toLowerCase();
      const raw = {
        id, split: splitOf(id), fonte: 'ridettatura-preventivo', categoria: d['Tipo lavoro'] || 'Misto',
        difficolta: [DIFF[(d['Difficoltà'] ?? '').toLowerCase()] ?? 'normale'],
        trascrizione_umana: d['Testo dettato (parola per parola)'] ?? '',
        atteso: {
          ...(tipo in TIPO ? { tipo_cliente: TIPO[tipo] } : {}),
          cliente: { ...(d['Cliente atteso'] ? { nome: d['Cliente atteso'] } : {}), ...(d['Città attesa'] ? { citta: d['Città attesa'] } : {}) },
          voci: voci.filter((v) => (v['ID dettatura'] ?? '').toUpperCase() === d['ID']!.toUpperCase()).map((v) => ({
            descr: v['Lavorazione attesa'] ?? '', codici_ammessi: [],
            unita: ((UNITS as readonly string[]).includes(v['Unità'] ?? '') ? v['Unità'] : 'Mq') as Unit,
            qta: v['Quantità attesa'] ? parseNumber(v['Quantità attesa']) : null,
            prezzo_dettato: v['Prezzo detto (€)'] ? parseNumber(v['Prezzo detto (€)']) : null,
          })),
          vietate: [],
        },
        annotatore, note: d['Note'] || undefined,
      };
      const r = GoldenCase.safeParse(raw);
      if (!r.success) throw new Error(`Riga ${id}: ${r.error.issues.map((x) => `${x.path.join('.')} ${x.message}`).join('; ')}`);
      return r.data;
    });
}

if (process.argv[1]?.endsWith('from-sheet.ts')) {
  const [a, b] = process.argv.slice(2).filter((x) => !x.startsWith('--'));
  if (!a || !b) { console.error('Uso: npm run eval:from-sheet -- Dettature.csv "Voci attese.csv" [--annotatore B]'); process.exit(2); }
  const i = process.argv.indexOf('--annotatore');
  for (const c of sheetToCases(readFileSync(a, 'utf8'), readFileSync(b, 'utf8'), i > 0 ? process.argv[i + 1] : 'A')) console.log(JSON.stringify(c));
}
