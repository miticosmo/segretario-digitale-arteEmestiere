/** Rapporto della valutazione: JSON (per macchine e confronti) + HTML (per persone), senza dipendenze esterne. */
import type { Aggregate, CaseScore } from './metrics';
import type { Rate } from './stats';

export interface Report {
  createdAt: string; runner: string; model: string; promptVersion: string; split: string; repetitions: number;
  datasetSha: Record<string, string>; total: Aggregate; gateCases: Aggregate; gate: { verdict: string; reasons: string[] };
  byCategory: Record<string, Aggregate>; byDifficulty: Record<string, Aggregate>;
  cases: Array<CaseScore & { latencyMs: number; stable: boolean | null; error?: string }>;
  wer: { n: number; mean: number | null } | null;
  caveats: string[];
}

const pct = (x: number | null | undefined) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);
const rate = (r: Rate) => (r.n === 0 ? '— (0 casi)' : `${pct(r.rate)} <small>(${r.k}/${r.n}, IC95% ${pct(r.lo)}–${pct(r.hi)})</small>`);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function aggTable(a: Aggregate): string {
  const rows: Array<[string, string]> = [
    ['Voci inventate (bloccante)', `<b>${a.inventedTotal}</b> in ${rate(a.inventedCases)} dei casi`],
    ['Quantità + unità esatte', rate(a.qtyExact)],
    ['Misure mancanti intercettate', rate(a.askCaught)],
    ['Precisione voci', rate(a.precision)], ['Richiamo voci', rate(a.recall)], ['F1', pct(a.f1)],
    ['Codice di catalogo', rate(a.catalogCode)], ['Campi cliente', rate(a.client)], ['Doppioni segnalati', rate(a.duplicatesFlagged)],
    ['Errore sul totale (mediana)', a.euro.n ? `${pct(a.euro.medianPct)} <small>(n=${a.euro.n}, IC95% ${pct(a.euro.ci.lo)}–${pct(a.euro.ci.hi)}, max ${pct(a.euro.maxPct)}, oltre 10%: ${a.euro.over10})</small>` : '— (nessun caso con tutte le misure)'],
    ['Stabilità tra ripetizioni', a.stability ? rate(a.stability) : '—'],
  ];
  return `<table>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`;
}

export function toHtml(r: Report): string {
  const breakdown = (title: string, m: Record<string, Aggregate>) => `<h2>${title}</h2><table><tr><th></th><th>Casi</th><th>Voci</th><th>Quantità esatte</th><th>Richiamo</th><th>Inventate</th></tr>${
    Object.entries(m).map(([k, a]) => `<tr><td>${esc(k)}</td><td>${a.cases}</td><td>${a.items}</td><td>${rate(a.qtyExact)}</td><td>${rate(a.recall)}</td><td>${a.inventedTotal}</td></tr>`).join('')}</table>`;
  const worst = [...r.cases].sort((a, b) => (b.euro?.absCents ?? 0) - (a.euro?.absCents ?? 0) || b.invented.length - a.invented.length).slice(0, 10);
  return `<!doctype html><html lang="it"><meta charset="utf-8"><title>Valutazione ${esc(r.runner)} ${esc(r.createdAt)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:1100px;margin:24px auto;padding:0 16px;color:#0f1f3a}table{border-collapse:collapse;margin:8px 0 20px;width:100%}th,td{border-bottom:1px solid #d6dfe8;padding:6px 8px;text-align:left;vertical-align:top}th{color:#566377;font-weight:600}small{color:#566377}.v{font-size:18px;font-weight:700}.bad{color:#ad0518}.ok{color:#0b6b3a}.warn{background:#fff3dc;padding:8px 12px;border-radius:8px}li{margin:2px 0}</style>
<h1>Banco di prova — ${esc(r.runner)} · ${esc(r.model)}</h1>
<p>${esc(r.createdAt)} · prompt ${esc(r.promptVersion)} · set «${esc(r.split)}» · ${r.repetitions} ripetizioni per caso · impronte: ${Object.entries(r.datasetSha).map(([k, v]) => `${k} ${v.slice(0, 12)}`).join(', ')}</p>
<p class="v ${r.gate.verdict === 'superato' ? 'ok' : r.gate.verdict === 'non superato' ? 'bad' : ''}">Soglie beta: ${esc(r.gate.verdict)}</p><ul>${r.gate.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
${r.caveats.length ? `<div class="warn"><b>Da sapere:</b><ul>${r.caveats.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
<h2>Tutti i casi (${r.total.cases} casi, ${r.total.items} voci attese)</h2>${aggTable(r.total)}
<h2>Solo casi che contano per la beta (${r.gateCases.cases})</h2>${aggTable(r.gateCases)}
${breakdown('Per categoria', r.byCategory)}${breakdown('Per difficoltà', r.byDifficulty)}
${r.wer ? `<h2>Riconoscimento vocale</h2><p>WER medio ${pct(r.wer.mean)} su ${r.wer.n} audio</p>` : ''}
<h2>Casi peggiori (impatto in euro, poi invenzioni)</h2><table><tr><th>Caso</th><th>Esito</th></tr>${worst.map((c) => `<tr><td><b>${esc(c.id)}</b><br><small>${esc(c.fonte)} · ${esc(c.categoria)} · ${esc(c.difficolta.join(', '))}</small></td><td>${[
    c.error ? `<span class="bad">errore: ${esc(c.error)}</span>` : '',
    c.euro ? `totale atteso ${(c.euro.expectedCents / 100).toFixed(2)} €, proposto ${(c.euro.proposedCents / 100).toFixed(2)} € (${pct(c.euro.pct)})` : '',
    ...c.invented.map((x) => `<span class="bad">${esc(x)}</span>`), ...c.missing.map((x) => `mancante: ${esc(x)}`),
    ...c.qtyErrors.map(esc), ...c.clientErrors.map(esc), ...c.chosen.map((x) => `<small>${esc(x)}</small>`), c.stable === false ? 'risultato diverso tra le ripetizioni' : '',
  ].filter(Boolean).join('<br>') || '<span class="ok">nessun errore</span>'}</td></tr>`).join('')}</table></html>`;
}
