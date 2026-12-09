// Trace-driven benchmark. Three clearly separated kinds of evidence:
//   1. SYNTHETIC scenarios (scripted); 2. REAL TRACE replay (public cellular traces, fetched by bench/fetch-traces.mjs; latency is modelled from capacity);
//   3. real-world field measurements: NONE are included.
// Same network, route and seeds for every system. 30 seeds; 95% CI = 1.96 * sd / sqrt(n) (normal approximation).
import fs from 'node:fs';
import { Pulse, Need } from '../core/engine.js';
import { runTrace, SYSTEMS, COLS, ONLY_WP, isWP, stat, rng, N, NB } from '../core/sim.js';
import '../core/scenarios.js';
const SCN = globalThis.WP_SCN, DUR = 600, SEEDS = 30;
// Simulator lives in core/sim.js (shared with the in-browser Counterfactual Replay). Model v2 adds foreground/prefetch link contention for every system (see docs/EXPERIMENTS.md).
function evaluate(scn, f, dur, kind) {
  const out = [], pooled = Array.from({ length: NB }, () => [0, 0, 0]);
  for (const [label, sys] of Object.entries(SYSTEMS)) {
    const r = Array.from({ length: SEEDS }, (_, s) => runTrace(f, dur, sys, s + 1)), o = { scn, kind, sys: label, m: {} };
    for (const [k] of COLS) o.m[k] = stat(r.map(x => x[k]));
    if (label === 'WebPulse') for (const x of r) x._bins.forEach((b, i) => { pooled[i][0] += b[0]; pooled[i][1] += b[1]; pooled[i][2] += b[2]; });
    out.push(o);
  }
  return { rows: out, rel: pooled.map(([sp, sy, c]) => [c ? sp / c : null, c ? sy / c : null, c]) };
}
const rows = [], rel = {};
for (const scn of ['tunnel', 'commute', 'congested', 'lift', 'flapping', 'volatile']) { const e = evaluate(scn, SCN[scn], DUR, 'synthetic'); rows.push(...e.rows); rel[scn] = e.rel; }
// ---- real traces (if fetched) ----
const real = [], tdir = new URL('./traces/', import.meta.url), traceMeta = [];
if (fs.existsSync(tdir)) for (const file of fs.readdirSync(tdir).filter(x => x.endsWith('.down'))) {
  const c = new Map(); for (const l of fs.readFileSync(new URL(file, tdir), 'utf8').split('\n')) if (l.trim()) { const s = Math.floor(+l / 1000); c.set(s, (c.get(s) || 0) + 1); }
  const len = Math.max(...c.keys()) + 1, mbps = Array.from({ length: len }, (_, i) => (c.get(i) || 0) * 1500 * 8 / 1e6), name = 'real:' + file.replace('.down', '');
  const f = t => { const bw = mbps[Math.floor(t) % len]; return { bw, rtt: Math.min(3000, 40 + 300 / (bw + .05)), out: bw < .05 }; };
  const dur = Math.min(900, Math.max(DUR, len)); traceMeta.push({ file, seconds: len, meanMbps: +(mbps.reduce((a, b) => a + b, 0) / len).toFixed(2), deadSeconds: mbps.filter(x => x < .05).length, below05: mbps.filter(x => x < .5).length, runSeconds: dur });
  const e = evaluate(name, f, dur, 'real-trace'); real.push(...e.rows); rel[name] = e.rel;
}
const fmt = (s, d) => (Number.isNaN(s.m) ? '–' : `${s.m.toFixed(d)} ± ${s.ci.toFixed(d)}`);
const table = rs => `| Scenario | System | ${COLS.map(c => c[1]).join(' | ')} |\n|${'---|'.repeat(COLS.length + 2)}\n` + rs.map(r => `| ${r.scn} | ${r.sys} | ${COLS.map(([k, , d]) => (!isWP(r.sys) && ONLY_WP.includes(k)) || Number.isNaN(r.m[k].m) ? '–' : fmt(r.m[k], d)).join(' | ')} |`).join('\n') + '\n';
let md = `# WebPulse benchmark\n\nThree kinds of evidence are kept apart. **Synthetic** scenarios are scripted. **Real-trace replay** uses public cellular capacity traces (below); latency is *modelled* from capacity, so it is replay, not measurement. **No real-world field measurements** are included.\n\n${SEEDS} seeds per cell; identical network, route and seeds for every system. Cells are mean ± 95% CI (normal approximation). Lost edits and time-to-consistency are not modelled by this harness (the live experiment exercises one edit). WebPulse transfers more bytes than the reactive baseline and wastes some prefetch; both are reported.\n\n## 1. Synthetic scenarios (${DUR} s each)\n\n${table(rows)}\n`;
md += `## 2. Real-trace replay (separately labelled)\n\n`;
if (real.length) md += `Traces: Winstein, Sivaraman & Balakrishnan, "Stochastic Forecasts Achieve High Throughput and Low Delay over Cellular Networks", USENIX NSDI 2013, recorded with Saturator; obtained from the Mahimahi repository (https://github.com/ravinet/mahimahi/tree/master/traces, GPL-3.0; not redistributed here, fetched by \`node bench/fetch-traces.mjs\`). Traces are looped to the run length. RTT is modelled as 40 ms + 300/(Mbps + 0.05) (assumption, as in the Weather Lab).\n\n| Trace | Length s | Mean Mbps | Dead seconds | Seconds < 0.5 Mbps | Run s |\n|---|---|---|---|---|---|\n${traceMeta.map(m => `| ${m.file} | ${m.seconds} | ${m.meanMbps} | ${m.deadSeconds} | ${m.below05} | ${m.runSeconds} |`).join('\n')}\n\n${table(real)}\n`; else md += `Not run: no traces present. Run \`node bench/fetch-traces.mjs\` (needs network) and re-run the benchmark.\n\n`;
const fq = rows.filter(r => r.sys === 'WebPulse').concat(real.filter(r => r.sys === 'WebPulse')), allEce = fq.map(r => r.m.ece.m);
md += `## 3. Forecast quality (WebPulse risk score vs. what actually happened)\n\nOutcome = degradation (outage or < 0.5 Mbps) begins within the next 15 s, evaluated on ticks that are not already degraded. Reliability bins pooled over seeds are in results.json and drawn on the site.\n\n| Scenario | Brier | Skill vs base rate | ECE | Event recall % | Missed events | Alert precision % | Lead s |\n|---|---|---|---|---|---|---|---|\n${fq.map(r => `| ${r.scn} | ${fmt(r.m.brier, 3)} | ${fmt(r.m.bss, 2)} | ${fmt(r.m.ece, 3)} | ${fmt(r.m.recall, 0)} | ${fmt(r.m.missed, 1)} | ${fmt(r.m.prec, 0)} | ${Number.isNaN(r.m.lead.m) ? '–' : fmt(r.m.lead, 1)} |`).join('\n')}\n\nMean ECE across scenarios: ${(allEce.reduce((a, b) => a + b, 0) / allEce.length).toFixed(3)}. The output is therefore presented as a **risk score**, not a calibrated probability, unless ECE is below 0.05 in every scenario.\n`;
function pred(seed, mode) {
  const R = rng(seed * 31 + 7), n = new Need({ delta: mode === 'prior + learned + offset' }); for (let i = 0; i < N; i++) n.hint(i + '', (i + 1) % N + ''); let cur = 150; const rec = []; if (mode !== 'prior only') n.see(cur + '');
  for (let k = 0; k < 300; k++) { const stride = k < 150 ? 1 : -1, nxt = R() < .1 ? Math.floor(R() * N) : ((cur + stride + N) % N); rec.push({ in: n.ahead(cur + '', 8).some(x => x.id === nxt + ''), t1: n.next(cur + '')[0]?.id === nxt + '' }); if (mode !== 'prior only') n.see(nxt + ''); cur = nxt; }
  const w = (a, b, key) => rec.slice(a, b).filter(r => r[key]).length / (b - a) * 100; return { A1: w(50, 150, 't1'), B1: w(150, 165, 't1'), C1: w(180, 300, 't1'), Ain: w(50, 150, 'in'), Cin: w(180, 300, 'in') };
}
const PM = ['prior only', 'prior + learned transitions', 'prior + learned + offset'], pr = {};
md += `\n## 4. Next-job prediction when the route changes (forward, then backward at step 150; 10% random jumps; ${SEEDS} seeds)\n\nThe prior is a demonstration hint (job n -> n+1), not learned. Top-1 = the single predicted next job is correct. In-plan = the actual next job was among the 8 jobs the planner considered.\n\n| Model | Top-1 forward | Top-1 just after change (15 steps) | Top-1 after adaptation | In-plan forward | In-plan after adaptation |\n|---|---|---|---|---|---|\n`;
for (const m of PM) { const r = Array.from({ length: SEEDS }, (_, s) => pred(s + 1, m)); pr[m] = Object.fromEntries(['A1', 'B1', 'C1', 'Ain', 'Cin'].map(k => [k, stat(r.map(x => x[k]))])); md += `| ${m} | ${['A1', 'B1', 'C1', 'Ain', 'Cin'].map(k => `${pr[m][k].m.toFixed(0)} ± ${pr[m][k].ci.toFixed(0)}`).join(' | ')} |\n`; }
md += `\n## 5. Compute-location planning (400 KB photo vs 90 KB on-device resize, 350 ms local cost)\n\n| Safe bandwidth | Planner choice |\n|---|---|\n`;
for (const bw of [8, 2, 1, .5]) { const p = new Pulse(); for (let i = 0; i < 40; i++) p.tick({ rtt: 40, bw, fail: 0 }); md += `| ${bw} Mbps | ${p.planAll({ photo: { raw: 4e5, small: 9e4, localMs: 350 } }).actions.find(a => a.kind === 'compute').variant} |\n`; }
fs.writeFileSync(new URL('./results.md', import.meta.url), md);
const strip = rs => rs.map(r => ({ ...r }));
fs.writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify({ seeds: SEEDS, systems: Object.entries(SYSTEMS).map(([k, v]) => [k, v.kind, v.note ?? '']), cols: COLS.map(c => c.slice(0, 2)), rows: strip(rows), real: strip(real), traceMeta, rel, pred: pr, meanEce: allEce.reduce((a, b) => a + b, 0) / allEce.length }));
console.log(md);
