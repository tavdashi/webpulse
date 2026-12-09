// Shared, deterministic trace simulator. Used by bench/run.js (Node) AND by the in-browser Counterfactual Replay, so the website runs the same code as the benchmark.
// A "system" is a policy under test. Every system sees the SAME network trace f(t), the SAME seed (same jitter, same user actions) and the same starting state.
// What is simulated (a model, not a measurement): a user opens one 150 kB job every 6 s (10% random jumps) and saves one note every 45 s; transfers are paced by the trace's bandwidth and RTT.
import { Pulse, Need } from './engine.js';
export const N = 400, SZ = 150000, NB = 10, OPEN_EVERY = 6, EDIT_EVERY = 45;
export const rng = s => () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
// kind: naive (no cache, no queue) | reactive (strong reactive PWA: cache what was opened, persistent edit queue, replay on a 5 s timer) | wp (WebPulse; wp = engine options, other keys = ablations)
export const SYSTEMS = {
  'Naive (no resilience)': { kind: 'naive' },
  'Reactive PWA (B1)': { kind: 'reactive' },
  'WebPulse': { kind: 'wp', wp: {} },
  '– no network forecast': { kind: 'wp', wp: { netForecast: false }, note: 'user-demand forecast + planner only (reactive network state)' },
  '– no demand prediction': { kind: 'wp', wp: {}, demand: false, note: 'network forecast + planner only (nothing speculative to prepare)' },
  '– no uncertainty handling': { kind: 'wp', wp: { uncertainty: false }, note: 'median bandwidth instead of pessimistic quantile, no ACI' },
  '– no coordinated allocation': { kind: 'wp', wp: {}, alloc: false, note: 'same forecasts, but top-k prefetch with no byte, memory, CPU, request or reserve limits' },
  '– no precursor': { kind: 'wp', wp: { precursor: false } },
  '– no ACI': { kind: 'wp', wp: { aci: false } },
  '+ self-distrust gate': { kind: 'wp', wp: { trust: true }, note: 'experimental: unreliable warnings block Prepare and shrink the speculative budget' },
};
export const stat = a => { const v = a.filter(x => !Number.isNaN(x)); if (!v.length) return { m: NaN, ci: NaN }; const m = v.reduce((x, y) => x + y, 0) / v.length, sd = Math.sqrt(v.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, v.length - 1)); return { m, ci: 1.96 * sd / Math.sqrt(v.length) }; };
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;

export function runTrace(f, dur, sys, seed, o = {}) {
  const contention = o.contention !== false, tl = o.timeline ? [] : null;
  const R = rng(seed * 7919 + 1), off = Math.floor(R() * 60), kind = sys.kind, p = kind === 'wp' ? new Pulse(sys.wp) : null;
  const need = new Need(); for (let i = 0; i < N; i++) need.hint(i + '', (i + 1) % N + '');
  if (sys.demand === false) need.ahead = () => [];
  const cache = new Set(), pf = new Set(), usedPf = new Set(), q = [], states = [], starts = [], lat = [], slack = [], bins = Array.from({ length: NB }, () => [0, 0, 0]), edits = [];
  let cur = 0, fail = 0, ok = 0, okD = 0, nD = 0, n = 0, pref = 0, react = 0, prevDeg = false, cn = 0, ch = 0, ys = 0, bs = 0, bn = 0, edLost = 0, edDone = [], pfBusy = 0, fgSlow = 0;
  const degAt = u => { const y = f(u + off); return y.out || y.bw < .5; };
  for (let t = 0; t < dur; t++) {
    const x = f(t + off), out = !!x.out, bw = out ? 0 : x.bw * (.9 + .2 * R()), rtt = out ? 2500 : x.rtt * (.9 + .2 * R());
    fail = out ? fail + 1 : 0; const deg = out || bw < .5; if (deg && !prevDeg) starts.push(t); prevDeg = deg;
    let pickedIds = [];
    if (p) {
      if (!out && p.f.pred != null) { cn++; if (bw >= p.f.pred) ch++; }
      p.tick({ rtt, bw, fail }); states.push(p.state);
      if (!deg) { let y = 0; for (let k = 1; k <= 15; k++) if (degAt(t + k)) { y = 1; break; } const pr = p.info.p15, b = Math.min(NB - 1, Math.floor(pr * NB)); bins[b][0] += pr; bins[b][1] += y; bins[b][2]++; bs += (pr - y) ** 2; ys += y; bn++; }
      const k = { Healthy: 3, Watch: 5, Prepare: 8, Degraded: 8, Recovering: 4, Offline: 0 }[p.state];
      if (k) {
        const c = need.ahead(cur + '', k).filter(a => !cache.has(a.id) && !q.some(z => z.id === a.id)).map(a => ({ ...a, crit: 1, size: SZ }));
        if (p.state === 'Prepare') slack.push(Math.min(5, p.budget() / (8 * SZ)));
        const chosen = sys.alloc === false ? [...c].sort((a, b) => b.p - a.p).slice(0, k)             // ablation: no shared budget, nothing is ever deferred
          : p.plan(c, p.state === 'Healthy' ? 450000 : undefined, { pendingBytes: q.reduce((a, z) => a + z.left, 0), heldBytes: cache.size * SZ, pendingReq: q.length * 2 });
        chosen.forEach(a => { q.push({ id: a.id, left: SZ }); pickedIds.push(a.id); });
      }
      let cap = out ? 0 : bw * 125000 * .7; if (q.length) pfBusy++;
      while (q.length && cap > 0) { const z = q[0], d = Math.min(z.left, cap); z.left -= d; cap -= d; pref += d; if (z.left <= 0) { cache.add(z.id); pf.add(z.id); q.shift(); } }
    }
    // ---- user action: open a job
    let ev = null;
    if (t % OPEN_EVERY === OPEN_EVERY - 1) {
      const id = (R() < .1 ? Math.floor(R() * N) : (cur + 1) % N) + ''; n++; if (deg) nD++;
      // contention (model): a foreground transfer shares the link with active prefetch streams; coordinated allocation caps concurrency at 2, the uncoordinated ablation may run up to 6
      const streams = contention && p && q.length ? Math.min(q.length, sys.alloc === false ? 6 : 2) : 0, share = 1 / (1 + streams);
      if (streams) fgSlow++;
      const dl = rtt + SZ / (bw * 125 * share + 1e-9); let L = null, src = 'network';
      if (kind !== 'naive' && cache.has(id)) { L = 20; src = pf.has(id) ? 'prepared' : 'cache'; if (pf.has(id)) usedPf.add(id); } else if (!out && dl < 4000) { L = dl; if (kind !== 'naive') cache.add(id); react += SZ; }
      if (L != null) { ok++; if (deg) okD++; lat.push(L); } else lat.push(4000);
      ev = { id, ok: L != null, src: L != null ? src : 'failed', ms: Math.round(L ?? 4000) };
      cur = +id; need.see(id);
    }
    // ---- user action: save an edit (note). naive: one attempt, lost if the link is down; others: persistent queue, replayed.
    if (t % EDIT_EVERY === 20) { if (kind === 'naive') { if (out || rtt > 2400) edLost++; else edDone.push(0); } else edits.push(t); }
    if (edits.length && (kind === 'wp' ? ['Healthy', 'Watch', 'Prepare', 'Recovering'].includes(p.state) : t % 5 === 0) && !out && rtt < 2400) { for (const t0 of edits) edDone.push(t - t0); edits.length = 0; }
    if (tl) tl.push({ t, bw: +bw.toFixed(2), rtt: Math.round(rtt), out, deg, state: p ? p.state : null, p15: p ? +p.info.p15.toFixed(3) : null, trust: p ? +p.trust.toFixed(2) : null, queued: q.length, held: cache.size, picked: pickedIds, ev, editsPending: edits.length });
  }
  lat.sort((a, b) => a - b);
  const lead = starts.map(o => { let k = 0; while (o - 1 - k >= 0 && ['Watch', 'Prepare'].includes(states[o - 1 - k])) k++; return k; });
  let fa = 0, eps = 0, missed = 0, ece = NaN, brier = NaN, bss = NaN, recall = NaN, prec = NaN;
  if (p) {
    for (let t = 1; t < dur; t++) if (states[t] === 'Prepare' && states[t - 1] !== 'Prepare') { eps++; let hit = false; for (let u = t; u < Math.min(dur, t + 90); u++) if (degAt(u)) { hit = true; break; } if (!hit) fa++; }
    for (const s0 of starts) { let alert = false; for (let k = 1; k <= 15 && s0 - k >= 0; k++) if (['Watch', 'Prepare'].includes(states[s0 - k])) alert = true; if (!alert) missed++; }
    if (bn) { brier = bs / bn; const yb = ys / bn, clim = yb * (1 - yb); bss = clim > 0 ? 1 - brier / clim : NaN; ece = bins.reduce((a, [sp, sy, c]) => a + (c ? c / bn * Math.abs(sp / c - sy / c) : 0), 0); }
    recall = starts.length ? (starts.length - missed) / starts.length * 100 : NaN; prec = eps ? (eps - fa) / eps * 100 : NaN;
  }
  const edUndelivered = edits.length, edTotal = Math.floor((dur - 21) / EDIT_EVERY) + 1;
  return { succ: ok / n * 100, succD: nD ? okD / nD * 100 : NaN, failed: n - ok, p95: lat[Math.floor(.95 * (lat.length - 1))], lead: mean(lead), fa: fa / (dur / 3600), waste: (pf.size - usedPf.size) * SZ / 1e6, bytes: (pref + react) / 1e6,
    cov: cn ? ch / cn * 100 : NaN, slack: mean(slack), brier, bss, ece, recall, missed, prec, edLost: edLost / Math.max(1, edTotal) * 100, ttc: edDone.length ? mean(edDone) : NaN, fgSlow: n ? fgSlow / n * 100 : 0, _bins: bins, _tl: tl, _starts: starts };
}
export const COLS = [['succ', 'Success, all %', 0], ['succD', 'Success, degraded %', 0], ['failed', 'Failed opens', 1], ['p95', 'p95 open ms', 0], ['lead', 'Lead time s', 1], ['fa', 'False alarms/h', 1], ['waste', 'Wasted prefetch MB', 1], ['bytes', 'Transferred MB', 1], ['cov', 'Lower-bound coverage % (target 90)', 1], ['slack', 'Budget slack in Prepare (x)', 1], ['brier', 'Brier score', 3], ['bss', 'Brier skill vs base rate', 2], ['ece', 'Calibration error (ECE)', 3], ['recall', 'Event recall %', 0], ['missed', 'Missed events', 1], ['prec', 'Alert precision %', 0], ['edLost', 'Edits lost %', 1], ['ttc', 'Edit time-to-consistency s', 1], ['fgSlow', 'Opens slowed by prefetch %', 1]];
export const ONLY_WP = ['lead', 'fa', 'waste', 'cov', 'slack', 'brier', 'bss', 'ece', 'recall', 'missed', 'prec', 'fgSlow'];
export const isWP = name => SYSTEMS[name].kind === 'wp';
