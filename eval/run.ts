/**
 * Valutazione: npm run eval -- --runner locale|gemini --split dev|test|tutti --ripetizioni 3 [--check-baseline] [--write-baseline]
 * Gemini: servono GEMINI_API_KEY, GEMINI_MODEL fissato ed EVAL_MAX_CALLS (tetto di chiamate dichiarato prima).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { SEED_CATALOG } from '../src/lib/domain/seed-catalog';
import { PROMPT_VERSION } from '../src/lib/ai/prompt';
import { parseJsonl, type GoldenCase } from './schema';
import { localRunner, geminiRunner, type Runner } from './runners';
import { scoreCase, aggregate, gate, draftSignature, type CaseScore } from './metrics';
import { wer } from './wer';
import { toHtml, type Report } from './report';
import { GOLDEN, sha256, verifyManifest } from './manifest';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] ?? d : d; };
const flag = (k: string) => process.argv.includes(`--${k}`);
const BASELINE = new URL('./baseline.json', import.meta.url).pathname;

async function main() {
  const runnerName = arg('runner', 'locale'), split = arg('split', 'tutti'), reps = Math.max(1, Number(arg('ripetizioni', '3')));
  const m = verifyManifest();
  if (!m.ok) { console.error('✗ Set di riferimento non verificato:\n  ' + m.problems.join('\n  ')); process.exit(2); }

  const files = split === 'tutti' ? ['dev.jsonl', 'test.jsonl'] : [`${split}.jsonl`];
  const cases: GoldenCase[] = files.flatMap((f) => parseJsonl(readFileSync(`${GOLDEN}${f}`, 'utf8'), f));
  if (!cases.length) { console.error('Nessun caso nel set scelto.'); process.exit(2); }
  const catalog = SEED_CATALOG;
  const runner: Runner = runnerName === 'gemini'
    ? await geminiRunner(catalog, process.env.EVAL_AUDIO_DIR ?? new URL('./audio', import.meta.url).pathname, Number(process.env.EVAL_MAX_CALLS ?? 0) || 0)
    : localRunner(catalog);
  if (runnerName === 'gemini' && !(Number(process.env.EVAL_MAX_CALLS) > 0)) throw new Error('EVAL_MAX_CALLS mancante: dichiara prima il tetto di chiamate (casi × ripetizioni).');

  const scored: Report['cases'] = []; const stableFlags: boolean[] = []; const werList: number[] = [];
  for (const c of cases) {
    const outs = [];
    for (let i = 0; i < reps; i++) outs.push(await runner.run(c));
    const first = outs[0]!;
    const stable = reps > 1 ? outs.every((o) => draftSignature(o.draft) === draftSignature(first.draft)) : null;
    if (stable !== null) stableFlags.push(stable);
    if (c.audio && first.transcript) werList.push(wer(c.trascrizione_umana, first.transcript).wer);
    const s: CaseScore = scoreCase(c, first.draft, catalog);
    scored.push({ ...s, latencyMs: Math.round(outs.reduce((t, o) => t + o.latencyMs, 0) / outs.length), stable, error: first.error });
    process.stdout.write(`${s.invented.length ? '✗' : s.missing.length || s.qtyErrors.length ? '~' : '✓'} ${c.id}  `);
  }
  console.log('');
  const group = (key: (s: CaseScore) => string[]) => {
    const g: Record<string, CaseScore[]> = {};
    for (const s of scored) for (const k of key(s)) (g[k] ??= []).push(s);
    return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, aggregate(v)]));
  };
  const total = aggregate(scored, stableFlags.length ? stableFlags : undefined);
  const gateCases = aggregate(scored.filter((s) => s.gate));
  const caveats: string[] = [];
  if (!scored.some((s) => s.gate)) caveats.push('Nessun caso reale nel set di verifica: i numeri descrivono solo esempi e casi sintetici, non l\'affidabilità del sistema.');
  if (cases.some((c) => c.fonte === 'sintetico')) caveats.push('I casi sintetici sono scritti da noi: servono a verificare il banco di prova e le regole, non contano per le soglie.');
  if (total.items < 100) caveats.push(`Solo ${total.items} voci attese: gli intervalli di confidenza sono larghi, leggere le percentuali con prudenza.`);
  if (runner.name === 'locale') caveats.push('Esecutore «locale» = regole senza AI della versione di prova. La valutazione di Gemini richiede la chiave del progetto a pagamento.');

  const report: Report = {
    createdAt: new Date().toISOString(), runner: runner.name, model: runner.model, promptVersion: runner.name === 'gemini' ? PROMPT_VERSION : 'n/a (regole locali)',
    split, repetitions: reps, datasetSha: Object.fromEntries(files.map((f) => [f, sha256(readFileSync(`${GOLDEN}${f}`))])),
    total, gateCases, gate: gate(gateCases), byCategory: group((s) => [s.categoria]), byDifficulty: group((s) => s.difficolta),
    cases: scored, wer: werList.length ? { n: werList.length, mean: werList.reduce((a, b) => a + b, 0) / werList.length } : null, caveats,
  };
  const dir = new URL(`./reports/${report.createdAt.replace(/[:.]/g, '-')}-${runner.name}/`, import.meta.url).pathname;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}report.json`, JSON.stringify(report, null, 2));
  writeFileSync(`${dir}report.html`, toHtml(report));
  const p = (x: number | null) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);
  console.log(`Casi ${total.cases} · voci ${total.items} · inventate ${total.inventedTotal} · quantità esatte ${p(total.qtyExact.rate)} · misure mancanti intercettate ${p(total.askCaught.rate)} · richiamo ${p(total.recall.rate)} · precisione ${p(total.precision.rate)}`);
  console.log(`Soglie beta: ${report.gate.verdict}${report.gate.reasons.length ? ' — ' + report.gate.reasons.join('; ') : ''}`);
  console.log(`Rapporto: ${dir}report.html`);

  // Confronto con la versione approvata: blocca se una metrica bloccante peggiora (usato in CI).
  const key = `${runner.name}:${split}`;
  const snapshot = { inventedTotal: total.inventedTotal, qtyExact: total.qtyExact.rate, askCaught: total.askCaught.rate, recall: total.recall.rate, datasetSha: report.datasetSha };
  if (flag('write-baseline')) {
    const b = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {};
    b[key] = snapshot; writeFileSync(BASELINE, JSON.stringify(b, null, 2) + '\n'); console.log(`Baseline aggiornata (${key}).`);
  }
  if (flag('check-baseline')) {
    const b = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8'))[key] : null;
    if (!b) { console.error(`Nessuna baseline per ${key}.`); process.exit(2); }
    if (JSON.stringify(b.datasetSha) !== JSON.stringify(report.datasetSha)) console.warn('⚠ Il set di riferimento è cambiato dalla baseline: il confronto è indicativo. Approva i nuovi numeri con --write-baseline.');
    const worse: string[] = [];
    const drop = (now: number | null, then: number | null) => (now ?? 0) < (then ?? 0) - 0.02;
    if (total.inventedTotal > b.inventedTotal) worse.push(`invenzioni ${b.inventedTotal} → ${total.inventedTotal}`);
    if (drop(total.qtyExact.rate, b.qtyExact)) worse.push(`quantità esatte ${p(b.qtyExact)} → ${p(total.qtyExact.rate)}`);
    if (drop(total.askCaught.rate, b.askCaught)) worse.push(`misure mancanti intercettate ${p(b.askCaught)} → ${p(total.askCaught.rate)}`);
    if (drop(total.recall.rate, b.recall)) worse.push(`richiamo ${p(b.recall)} → ${p(total.recall.rate)}`);
    if (worse.length) { console.error('✗ Peggioramento rispetto alla baseline: ' + worse.join('; ')); process.exit(1); }
    console.log('✓ Nessun peggioramento rispetto alla baseline.');
  }
}
main().catch((e) => { console.error('✗', e instanceof Error ? e.message : e); process.exit(2); });
