// WebPulse core: sense -> forecast -> plan. Pure ES module shared by browser, lab and bench.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const qt = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(q * (s.length - 1))]; };
// sample = {rtt ms, bw Mbps, fail consecutive probe failures}. 0 good, 1 weak, 2 outage
export const regime = s => (s.fail >= 2 || s.rtt > 2500 ? 2 : s.bw < 0.4 || s.rtt > 600 ? 1 : 0);

export class Forecaster {
  constructor(o = {}) {
    this.o = { precursor: true, aci: true, netForecast: true, uncertainty: true, ...o };   // netForecast:false = purely reactive risk (ablation); uncertainty:false = median instead of a pessimistic quantile, no ACI (ablation)
    this.T = [[200, 1, .2], [2, 8, 1], [.5, 1, 6]];            // regime transition counts (prior + online learning)
    this.last = 0; this.cu = 0; this.win = []; this.lvl = .1; this.pred = null; this.p50 = null; this.rtt = 40;
    this.rf = this.rs = this.bf = this.bs = null;
  }
  update(s) {
    const r = regime(s), ew = (a, x, k) => (a == null ? x : k * a + (1 - k) * x);
    this.T.forEach(w => { for (let j = 0; j < 3; j++) w[j] *= .998; });   // forgetting
    this.T[this.last][r]++; this.last = r;
    const l = Math.log(Math.max(1, s.rtt));
    this.rf = ew(this.rf, l, .5); this.rs = ew(this.rs, l, .95); this.bf = ew(this.bf, s.bw, .5); this.bs = ew(this.bs, s.bw, .95);
    // CUSUM-style precursor: rising RTT, falling throughput, timeouts
    this.cu = clamp(this.cu + (this.rf - this.rs) - .03 + Math.max(0, (this.bs - this.bf) / (this.bs + .2)) * .6 + (s.fail ? .15 : 0), 0, 5);
    // Adaptive Conformal Inference (Gibbs & Candes): self-calibrating lower-bound quantile of bandwidth
    if (!s.fail) {                                               // up-time bandwidth only: outages are modelled by the regime chain
      if (this.pred != null && this.o.aci && this.o.uncertainty) this.lvl = clamp(this.lvl + .02 * (.1 - (s.bw < this.pred ? 1 : 0)), .02, .4);
      this.win.push(s.bw); if (this.win.length > 30) this.win.shift();
    }
    this.pred = qt(this.win, !this.o.uncertainty ? .5 : this.o.aci ? this.lvl : .1); this.p50 = qt(this.win, .5); this.rtt = s.rtt;
  }
  get prec() { return this.o.precursor && this.o.netForecast ? clamp(this.cu / 1.2, 0, 1) : 0; }
  within(h, set) {
    if (!this.o.netForecast) return set.includes(this.last) ? 1 : 0;   // reactive ablation: only the current regime is known                                             // P(enter `set` within h ticks), set absorbing
    let d = [0, 0, 0]; d[this.last] = 1;
    const P = this.T.map(w => { const t = w[0] + w[1] + w[2]; return w.map(x => x / t); });
    for (let i = 0; i < h; i++) {
      const n = [0, 0, 0];
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { const ab = set.includes(a); n[ab ? a : b] += d[a] * (ab ? (a === b ? 1 : 0) : P[a][b]); }
      d = n;
    }
    return set.reduce((x, k) => x + d[k], 0);
  }
  pDeg(h) { const p = this.within(h, [1, 2]); return 1 - (1 - p) * (1 - .85 * this.prec); }
}

export class Need {                                            // what will the user need next?
  // Three explicit sources: (1) PRIOR = app-declared demo hint (job n -> n+1), weight 1, NOT learned from the user;
  // (2) LEARNED per-item transitions actually observed (weight 3); (3) LEARNED navigation offset (recency-weighted), which generalises to new routes.
  constructor(o = {}) { this.o = { delta: true, N: 400, ...o }; this.lrn = {}; this.pri = {}; this.dl = {}; this.prev = null; this.W = 3; this.n = 0; }
  prior(a, b) { (this.pri[a] ??= {})[b] = 1; }
  hint(a, b) { this.prior(a, b); }
  clearPrior() { this.pri = {}; }
  see(id) {
    if (this.prev != null && this.prev !== id) {
      const l = (this.lrn[this.prev] ??= {}); l[id] = (l[id] || 0) + 1; this.n++;
      if (this.o.delta) { const d = +id - +this.prev; for (const k in this.dl) this.dl[k] *= .9; this.dl[d] = (this.dl[d] || 0) + 1; }
    }
    this.prev = id;
  }
  offsets() { return Object.entries(this.dl).sort((a, b) => b[1] - a[1]).slice(0, 2).filter(([d]) => +d !== 0); }
  explain(id) {
    const m = {}, add = (k, w, s) => { (m[k] ??= { w: 0, s: new Set() }).w += w; m[k].s.add(s); };
    for (const [k, v] of Object.entries(this.pri[id] || {})) add(k, v, 'prior');
    for (const [k, v] of Object.entries(this.lrn[id] || {})) add(k, this.W * v, 'learned');
    if (this.o.delta) for (const [d, c] of this.offsets()) { const k = +id + +d; if (k >= 0 && k < this.o.N) add(k + '', c, 'offset'); }
    const t = Object.values(m).reduce((a, b) => a + b.w, 0) || 1;
    return Object.entries(m).map(([i, v]) => ({ id: i, p: v.w / t, src: [...v.s] })).sort((a, b) => b.p - a.p).slice(0, 3);
  }
  next(id) { return this.explain(id).map(({ id, p }) => ({ id, p })); }
  ahead(id, k) {
    const out = new Map(); let fr = [{ id, p: 1 }];
    for (let s = 0; s < k && fr.length; s++) {
      const nx = [];
      for (const f of fr) for (const n of this.next(f.id)) { const p = f.p * n.p * .9; if (p > (out.get(n.id) || 0)) { out.set(n.id, p); nx.push({ id: n.id, p }); } }
      fr = nx;
    }
    return [...out].map(([id, p]) => ({ id, p }));
  }
}

export class Pulse {
  constructor(o = {}) { this.f = new Forecaster(o); this.o = { trust: false, ...o }; this.state = 'Healthy'; this.rec = 0; this.ledger = []; this.t = 0; this.info = {}; this.reserve = .3; this.alerts = []; this.degT = []; this.resolved = []; this.trust = 1; }
  // Self-distrust (uncertainty-aware resilience). Each warning (risk >= .25 while not degraded) is scored 15 s later against what was actually observed in (t, t+15].
  // Only past observations are used, so there is no leakage. trust = smoothed precision of the last 12 resolved warnings (prior 1 hit in 2). It is an honest running reliability estimate, not a probability.
  // With opts.trust: trust < .4 forbids Prepare (reactive fallback: Watch is the strongest pre-emptive state) and the speculative byte budget is scaled by .5 + .5 * trust.
  scoreWarnings(deg, p15) {
    if (deg) this.degT.push(this.t); if (this.degT.length > 60) this.degT.shift();
    if (!deg && p15 >= .25) this.alerts.push({ t: this.t, p: p15 });
    while (this.alerts.length && this.alerts[0].t <= this.t - 15) { const a = this.alerts.shift(); this.resolved.push(this.degT.some(d => d > a.t && d <= a.t + 15) ? 1 : 0); if (this.resolved.length > 12) this.resolved.shift(); }
    this.trust = (this.resolved.reduce((x, y) => x + y, 0) + 1) / (this.resolved.length + 2);
  }
  log(m, k = 'state', d) { this.ledger.unshift({ t: this.t, m, k, d, s: { ...this.info } });   // d = the engine's own decision record (alternatives, limits), when there is one
    if (this.ledger.length > 40) this.ledger.pop(); }
  tick(s) {
    this.t++; const r = regime(s), prev = this.state; this.f.update(s);
    const p15 = this.f.pDeg(15); let st; this.scoreWarnings(r >= 1, p15); const gate = this.o.trust && this.trust < .4;
    if (r === 2) st = 'Offline';
    else if (r === 1) st = 'Degraded';
    else if (prev === 'Offline' || prev === 'Degraded') { st = 'Recovering'; this.rec = 5; }
    else if (prev === 'Recovering' && this.rec > 0) { this.rec--; st = 'Recovering'; }
    else st = !gate && (p15 >= .5 || (prev === 'Prepare' && p15 >= .15)) ? 'Prepare' : p15 >= .25 || (prev === 'Watch' && p15 >= .12) ? 'Watch' : 'Healthy';  // hysteresis
    this.state = st;
    this.info = { state: st, p15, p5: this.f.pDeg(5), bwP10: this.f.pred, bwP50: this.f.p50, rtt: s.rtt, trust: this.trust };
    if (st !== prev) this.log(`${prev} → ${st}: P(degraded in 15 s) = ${p15.toFixed(2)}, safe bandwidth ${(this.f.pred ?? 0).toFixed(1)} Mbps`);
    return this.info;
  }
  ttd() { if (this.state === 'Degraded' || this.state === 'Offline') return 0; for (let h = 1; h <= 30; h++) if (this.f.pDeg(h) >= .5) return h; return null; }   // null = the risk score never crosses 0.5 within 30 s: no failure time is predicted
  horizon() { return (this.state === 'Degraded' || this.state === 'Recovering') ? 15 : Math.min(30, Math.max(3, this.ttd() ?? 15)); }   // planning window in seconds; the 15 s default is a planning choice, NOT a prediction
  gross() { return this.horizon() * (this.f.pred ?? 0) * 125000; }
  budget() { return this.gross() * (1 - this.reserve) * (this.o.trust ? .5 + .5 * this.trust : 1); }       // network-byte budget = planning window x pessimistic bandwidth x (1 - foreground reserve)
  // ONE planner over every action. Four distinct budgets (network bytes, cache memory, CPU ms, request capacity); never converted into one another.
  // Already-committed resources (cached jobs, in-flight prefetches) are subtracted first. Actions are evaluated in precedence order against the SAME remaining budgets.
  planAll(ctx = {}) {
    const kb = x => Math.round(x / 1000) + ' KB', rtt = Math.max(40, this.f.rtt || 40), off = this.state === 'Offline', slow = off || this.state === 'Degraded';
    const lim = { bytes: Math.min(this.budget(), ctx.cap ?? Infinity), mem: ctx.memQuota ?? 5e7, cpu: ctx.cpuMs ?? 1500, req: Math.floor(15 * 4 / (rtt / 1000)), start: { Healthy: 2, Watch: 3, Prepare: 8, Degraded: 4, Recovering: 2, Offline: 0 }[this.state], flight: 12 };   // start = new transfers per planning tick (no recovery bursts), flight = transfers in flight at once   // req: 4 parallel connections over a 15 s window at the measured RTT
    const used = { bytes: ctx.pendingBytes ?? 0, mem: (ctx.heldBytes ?? 0) + (ctx.pendingBytes ?? 0), cpu: 0, req: ctx.pendingReq ?? 0, start: 0, flight: Math.round((ctx.pendingReq ?? 0) / 2) };
    const fits = c => Object.keys(c).every(k => used[k] + (c[k] || 0) <= lim[k]), take = c => { for (const k in c) used[k] += c[k] || 0; };
    const fmt = (k, v) => k === 'cpu' ? `${Math.round(v)} ms` : k === 'req' ? `${Math.round(v)} requests` : k === 'start' || k === 'flight' ? `${Math.round(v)} transfers` : kb(v), acts = [], add = a => (acts.push(a), a);
    { const c = { bytes: 1000, req: 1 }, ok = !slow && fits(c); if (ok) take(c); add({ kind: 'sync', op: `background refresh every ${this.syncMs() / 1000} s`, cost: c, benefit: 'freshness', priority: 1, rule: 'paused when degraded or offline', eligible: !slow, decision: ok ? 'select' : 'defer', reason: slow ? 'keeps the link free for foreground traffic' : ok ? 'cadence set by state' : 'no request or byte capacity left' }); }
    if (ctx.editBytes) { const raw = ctx.editBytes, gz = Math.round(raw * .1), cpu = this.cpuMs(raw), canGz = this.shouldCompress(raw) && cpu <= lim.cpu - used.cpu, c = canGz ? { bytes: gz, cpu, req: 1 } : { bytes: raw, req: 1 }; if (!off) take(c);
      add({ kind: 'edit', op: `replay queued edit (${raw} B, ${canGz ? 'gzip' : 'raw'})`, cost: c, benefit: 'user data delivered', priority: 100, rule: 'always planned; gzip only when the link is not healthy, payload > 256 B and the CPU budget allows', eligible: !off, decision: off ? 'defer' : 'select', variant: canGz ? 'gzip' : 'raw', reason: off ? 'offline: stays in the persistent queue' : canGz ? `spends ${cpu.toFixed(1)} ms CPU to save about ${raw - gz} B` : 'healthy link or tiny payload: sent raw' }); }
    if (ctx.photo) { const p = ctx.photo, bpms = Math.max(.02, this.f.pred ?? 1) * 125, risk = this.f.pDeg(10), R = x => risk * x / 1e5 * 100, rawT = rtt + p.raw / bpms + 30 + R(p.raw), locT = p.localMs + rtt + p.small / bpms + 30 + R(p.small), cLoc = { bytes: p.small, cpu: p.localMs, req: 1 }, cRaw = { bytes: p.raw, req: 1 }, local = locT < rawT && fits(cLoc), c = local ? cLoc : cRaw; if (!off) take(c);
      add({ kind: 'compute', op: local ? 'resize on device, upload small' : 'upload original', cost: c, benefit: `est. ${Math.round(local ? locT : rawT)} ms vs ${Math.round(local ? rawT : locT)} ms`, priority: 80, rule: 'lower expected time at pessimistic bandwidth with outage-risk penalty; local placement needs CPU budget', eligible: !off, decision: off ? 'defer' : 'select', variant: local ? 'local' : 'raw', reason: off ? 'offline: cannot upload now' : local ? 'bandwidth is the bottleneck: trade CPU for bytes' : 'bandwidth is plentiful or CPU budget is short: avoid local work' }); }
    const tier = this.tier(), sz = ctx.tierSizes ?? { hi: 110000, md: 40000, lo: 10000 };
    add({ kind: 'media', op: `photo quality: ${tier}`, cost: {}, benefit: `${kb(sz.hi - sz[tier])} saved per image`, priority: 50, rule: 'at risk, degraded, or median bandwidth below 1.5 Mbps', eligible: true, decision: tier === 'hi' ? 'skip' : 'select', reason: tier === 'hi' ? 'link healthy: full quality' : 'lowers the bytes of every later job image' });
    const order = [...(ctx.items ?? [])].sort((x, y) => (x.state === 'cached' || x.state === 'requested' || x.state === 'downloading' ? -1 : 0) - (y.state === 'cached' || y.state === 'requested' || y.state === 'downloading' ? -1 : 0) || (y.p * y.crit) / y.size - (x.p * x.crit) / x.size);
    for (const it of order) {
      const c = { bytes: it.size, mem: it.size, cpu: 2, req: 2, start: 1, flight: 1 }, st = it.state ?? 'candidate', benefit = it.p * it.crit; let d, why, cost = c;
      if (st === 'cached') { d = 'skip'; why = 'confirmed in cache; costs nothing now'; cost = {}; }
      else if (st === 'requested' || st === 'downloading') { d = 'skip'; why = 'pending: bytes already reserved, not yet confirmed'; cost = {}; }
      else if (off) { d = 'reject'; why = 'offline: nothing can be fetched'; }
      else if (it.cooling) { d = 'defer'; why = 'previous attempt failed; retry cooldown'; }
      else { const bad = Object.keys(c).find(k => used[k] + c[k] > lim[k]); if (bad) { d = 'defer'; why = `${bad} budget exhausted (needs ${fmt(bad, c[bad])}, ${fmt(bad, Math.max(0, lim[bad] - used[bad]))} left)`; } else { take(c); d = 'select'; why = st === 'failed' ? 'retry: highest remaining value per byte within every budget' : 'highest remaining value per byte within every budget'; } }
      add({ kind: 'prefetch', op: `job ${it.id}`, cost, benefit, priority: +(benefit / it.size * 1e5).toFixed(2), rule: 'not cached or pending, network available, fits bytes, memory, CPU and request budgets', eligible: st !== 'cached' && !off, decision: d, reason: why, item: it, lifecycle: st });
    }
    return { actions: acts, limits: lim, used: { ...used }, tier, horizon: this.horizon(), ttd: this.ttd() };
  }
  shouldCompress(raw) { return this.state !== 'Healthy' && raw > 256; }
  cpuMs(raw) { return raw / 1024 * (this.cpuPerKB ??= .3); }
  learnCpu(raw, ms) { if (raw > 0) this.cpuPerKB = .7 * (this.cpuPerKB ?? .3) + .3 * ms / (raw / 1024); }
  plan(items, cap, ctx = {}) { return this.planAll({ ...ctx, items, cap }).actions.filter(a => a.kind === 'prefetch' && a.decision === 'select').map(a => a.item); }
  tier() { const s = this.state; return s === 'Degraded' || s === 'Offline' || (this.f.p50 ?? 8) < 1.5 ? 'lo' : s === 'Healthy' ? 'hi' : 'md'; }
  syncMs() { return { Healthy: 5000, Watch: 8000, Prepare: 15000, Degraded: 30000, Offline: 60000, Recovering: 1000 }[this.state]; }
  route({ rawBytes: a, smallBytes: b, localMs: l, serverMs: s = 30 }) {   // compute-location router: risk-aware, pessimistic bandwidth
    const bpms = Math.max(.02, this.f.pred ?? 1) * 125, p = this.f.pDeg(10), risk = x => p * x / 1e5 * 100;
    const raw = this.f.rtt + a / bpms + s + risk(a), loc = l + this.f.rtt + b / bpms + s + risk(b);
    return loc < raw ? 'compress-local' : 'send-raw';
  }
}
