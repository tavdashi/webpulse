// Visual layer: renders real engine state and real system events. Never invents network conditions.
import './app.js';
import { runTrace, SYSTEMS } from './core/sim.js';
import './core/scenarios.js';
const { pulse, S, need, bus, life } = window.WP, f = pulse.f, $ = s => document.querySelector(s), kb = x => Math.round(x / 1000) + ' KB', cl = (x, a, b) => Math.min(b, Math.max(a, x));
const COL = { Healthy: '#B5F36A', Watch: '#A18BFF', Prepare: '#A18BFF', Degraded: '#FF9B72', Offline: '#FF9B72', Recovering: '#55C9DC' };
const post = m => navigator.serviceWorker.controller?.postMessage(m), TS = { hi: 110000, md: 40000, lo: 10000 };
const hist = { bw: [], rtt: [], risk: [], rbw: [], rrtt: [], held: [], rheld: [] }; let H = 15, FUT = Array(31).fill(0), sel = 'Pulse Forecast';
const all = () => need.ahead(S.cur + '', 8).map(x => ({ ...x, crit: 1, size: 40000 + TS[pulse.tier()] }));
const fresh = () => all().filter(x => !['cached', 'requested', 'downloading'].includes(life.state(x.id, pulse.tier())));        // prepared jobs hold no new budget
const greedy = (it, B) => { const o = []; for (const x of [...it].sort((a, b) => b.p * b.crit / b.size - a.p * a.crit / a.size)) if (x.size <= B) { B -= x.size; o.push(x); } return o; };
const setH = v => { H = cl(v, 0, 30); $('#h').value = H; tm(); };
// ================= WebPulse Resilience Field =================
// A real topographic field: isolines are extracted (marching squares) from a domain-warped noise terrain. The pointer raises a hill under it (the terrain itself deforms and relaxes),
// engine state changes the terrain (Prepare pulls a basin toward "now", Degraded roughens, Offline freezes and breaks the lines, Recovering knits them back).
// x = time (60 s measured | now | 30 s predicted). Four regions: risk (forecast), latency (measured only), throughput (measured + current estimate), prepared cache (resource state).
const cv = $('#land'), g = cv.getContext('2d'), tip = $('#tip'), pinEl = $('#pin'), N = 90, NOW = 60 / 89, rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const RG = [{ k: 'risk', c: '#A18BFF', y: .2, n: 'Degradation risk score', kind: 'MEASURED HISTORY + FORECAST' }, { k: 'rtt', c: '#E9E6DE', y: .4, n: 'Latency', kind: 'MEASURED ONLY' }, { k: 'bw', c: '#55C9DC', y: .6, n: 'Throughput', kind: 'MEASURED + CURRENT ESTIMATE' }, { k: 'cache', c: '#B5F36A', y: .8, n: 'Prepared cache', kind: 'RESOURCE STATE (CONFIRMED)' }];
let T = 0, fl = 0, ps = 'Healthy', rip = [], shock = null, D = {}, mouse = null, paused = false, infl = 0, mx = -999, my = -999, pin = null, pendUntil = 0, confUntil = 0, kbd = { on: 0, i: 0 };
const hs = (i, j) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }, sm = t => t * t * (3 - 2 * t);
const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = sm(x - i), v = sm(y - j); return (hs(i, j) * (1 - u) + hs(i + 1, j) * u) * (1 - v) + (hs(i, j + 1) * (1 - u) + hs(i + 1, j + 1) * u) * v; };
const MS = { 1: [[3, 2]], 2: [[2, 1]], 3: [[3, 1]], 4: [[0, 1]], 5: [[3, 0], [2, 1]], 6: [[0, 2]], 7: [[3, 0]], 8: [[3, 0]], 9: [[0, 2]], 10: [[3, 2], [0, 1]], 11: [[0, 1]], 12: [[3, 1]], 13: [[2, 1]], 14: [[3, 2]] };
const val = (k, i) => { const t = i - 60; if (t <= 0) { const j = hist[k === 'cache' ? 'held' : k].length - 1 + t; return j >= 0 ? hist[k === 'cache' ? 'held' : k][j] : null; } return k === 'risk' ? FUT[Math.min(30, t)] : null; };
const near = m => { const Hh = cv.clientHeight; return RG.reduce((a, b) => Math.abs(Hh * b.y - m.y) < Math.abs(Hh * a.y - m.y) ? b : a); };
function inspect(m) {
  const W = cv.clientWidth, i = cl(Math.round(m.x / W * (N - 1)), 0, N - 1), t = i - 60, j = hist.rbw.length - 1 + t, r = near(m);
  if (t <= 0) { if (j < 0) return null; return `MEASURED ${-t} s ago · ${r.n}: ` + ({ risk: () => `${hist.risk[j].toFixed(2)} (the engine’s own score at that moment)`, rtt: () => `${Math.round(hist.rrtt[j])} ms`, bw: () => `${hist.rbw[j].toFixed(1)} Mbps`, cache: () => `${hist.rheld[j]} jobs confirmed in cache` })[r.k](); }
  return ({ risk: () => `FORECAST +${t} s · risk score ${FUT[t].toFixed(2)} (not a calibrated probability)`, bw: () => `ESTIMATE · safe ${(f.pred ?? 0).toFixed(1)} to median ${(f.p50 ?? 0).toFixed(1)} Mbps, held constant (no trajectory)`, rtt: () => 'UNAVAILABLE · latency is not forecast', cache: () => 'UNAVAILABLE · cache state is not forecast' })[r.k]();
}
function pinInfo() {
  if (!pin) return ''; const p = pulse.info, c = life.counts();
  return `[${pin.kind}] ` + ({ risk: () => `Degradation risk score: now ${(p.p15 ?? 0).toFixed(2)} (15 s). At +${H} s: ${FUT[H].toFixed(2)}. Precursor ${f.prec.toFixed(2)}, regime ${['good', 'weak', 'outage'][f.last]}. It is a score, not a calibrated probability.`, rtt: () => `Latency: measured ${Math.round(f.rtt)} ms. This engine does not forecast latency.`, bw: () => `Throughput: safe ${(f.pred ?? 0).toFixed(1)} / median ${(f.p50 ?? 0).toFixed(1)} Mbps. Spendable bytes ${kb(pulse.budget())}; photo tier ${pulse.tier()}.`, cache: () => `Prepared cache: ${c.cached} confirmed (${c.used} used), ${c.requested + c.downloading} in flight, ${c.failed} failed. Only confirmed jobs count as prepared.` })[pin.k]();
}
function updatePin() { pinEl.style.display = pin ? 'block' : 'none'; if (pin) { pinEl.style.top = cv.offsetTop + 34 + 'px'; pinEl.textContent = '📌 ' + pinInfo(); pinEl.style.borderColor = pin.c; } }
function land() {
  if (paused) return; const W = cv.width = cv.clientWidth, Hh = cv.height = cv.clientHeight; if (!W) return;
  const st = pulse.state, c = COL[st], nx = W * NOW, X = i => i / (N - 1) * W, now = performance.now(), cn = life.counts(), pendN = cn.requested + cn.downloading;
  const sp = { Healthy: 1, Watch: 1.3, Prepare: 1.1, Degraded: 2.2, Offline: .03, Recovering: 1 }[st], jit = { Healthy: .12, Watch: .2, Prepare: .2, Degraded: .9, Offline: 0, Recovering: .25 }[st];
  const heal = st === 'Recovering' ? 1 - pulse.rec / 5 : (st === 'Offline' || st === 'Degraded') ? 0 : 1, conv = (st === 'Prepare' ? .55 : 0) + (pendN ? .35 : 0), p15 = pulse.info.p15 || 0, pend = now < pendUntil || pendN > 0;
  if (st !== ps) { fl = 1; ps = st; shock = { t: now, c }; } fl *= .97; T += .01 * sp; infl += ((mouse ? 1 : 0) - infl) * (mouse ? .12 : .035); if (mouse) { mx = mouse.x; my = mouse.y; }
  const pull = (x, y) => { const dx = x - mx, dy = y - my; return y + (my - y) * Math.exp(-(dx * dx + dy * dy) / (2 * 80 * 80)) * infl * .45; };
  g.clearRect(0, 0, W, Hh);
  const gr = g.createLinearGradient(nx, 0, W, 0); gr.addColorStop(0, 'rgba(161,139,255,.15)'); gr.addColorStop(1, 'rgba(161,139,255,.03)'); g.fillStyle = gr; g.fillRect(nx, 0, W - nx, Hh);
  // ---- terrain + isolines
  const cs = 18, cols = Math.ceil(W / cs) + 1, rows = Math.ceil(Hh / cs) + 1, Z = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    const x = q * cs, y = r * cs, wx = vn(x * .004 + T * .15, y * .006) * 2 - 1, wy = vn(x * .005 - T * .12, y * .007 + 3) * 2 - 1, u = x + wx * 46, v = y + wy * 46;
    let z = vn(u * .007 + T * .12, v * .011) * .58 + vn(u * .016 - T * .1, v * .024 + 5) * .28 + vn(u * .04, v * .05 + 9 + T * .5) * (.1 + jit * .2);
    const dxp = x - mx, dyp = y - my; z += infl * .36 * Math.exp(-(dxp * dxp + dyp * dyp) / (2 * 95 * 95));                                  // the cursor raises the terrain
    if (conv) z -= conv * .26 * Math.exp(-(((x - nx) / (W * .24)) ** 2 + ((y - Hh * .5) / (Hh * .34)) ** 2));                                // preparation: basin toward now
    if (st === 'Watch' || st === 'Prepare') z += .16 * p15 * Math.exp(-(((x - nx) / (W * .16)) ** 2 + ((y - Hh * RG[0].y) / (Hh * .12)) ** 2)); // early disturbance under the risk region
    Z[r * cols + q] = z;
  }
  g.lineWidth = 1; g.lineCap = 'round';
  for (const [lv, L] of [.3, .38, .46, .54, .62, .7].entries()) {
    for (const zone of [0, 1]) {
      g.save(); g.beginPath(); zone ? g.rect(nx, 0, W - nx, Hh) : g.rect(0, 0, nx, Hh); g.clip(); g.beginPath();
      for (let r = 0; r < rows - 1; r++) for (let q = 0; q < cols - 1; q++) {
        const a = Z[r * cols + q], b = Z[r * cols + q + 1], d2 = Z[(r + 1) * cols + q + 1], dd = Z[(r + 1) * cols + q], k = (a > L ? 8 : 0) | (b > L ? 4 : 0) | (d2 > L ? 2 : 0) | (dd > L ? 1 : 0), segs = MS[k]; if (!segs) continue;
        const x0 = q * cs, y0 = r * cs, pt = e => e === 0 ? [x0 + (L - a) / (b - a) * cs, y0] : e === 1 ? [x0 + cs, y0 + (L - b) / (d2 - b) * cs] : e === 2 ? [x0 + (L - dd) / (d2 - dd) * cs, y0 + cs] : [x0, y0 + (L - a) / (dd - a) * cs];
        for (const [e1, e2] of segs) { const p1 = pt(e1), p2 = pt(e2); g.moveTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); }
      }
      g.strokeStyle = zone ? '#A18BFF' : c; g.globalAlpha = (.1 + lv * .035) + fl * .12;
      g.setLineDash(zone ? [5, 6] : st === 'Offline' ? [3, 16] : st === 'Degraded' ? [40, 7] : st === 'Recovering' ? [14 + heal * 40, 20 * (1 - heal) + 1] : []);   // dashed = predicted territory; broken = offline; knitting = recovery
      g.stroke(); g.restore();
    }
  }
  // ---- data ridges (the actual measurements)
  const sel = pin?.k;
  for (const [ri, r] of RG.entries()) for (let l = 0; l < 3; l++) {
    const base = Hh * r.y + l * 5, A = Hh * .17 * (1 - l * .16), p = new Path2D(), pts = []; let pen = 0;
    for (let i = 0; i < N; i++) { const tv = val(r.k, i); if (tv == null) continue; const id = r.k + l + '_' + i, v = D[id] = (D[id] ?? tv) + (tv - (D[id] ?? tv)) * .18, x = X(i), y = pull(x, base - v * A); pts.push([x, y]); pen ? p.lineTo(x, y) : (p.moveTo(x, y), pen = 1); }
    if (l === 2 && pts.length > 1) { const q = new Path2D(p); q.lineTo(pts.at(-1)[0], base + Hh * .08); q.lineTo(pts[0][0], base + Hh * .08); q.closePath(); const gg = g.createLinearGradient(0, base - A, 0, base + Hh * .08); gg.addColorStop(0, r.c + (sel === r.k ? 'aa' : '55')); gg.addColorStop(1, r.c + '00'); g.globalAlpha = 1; g.setLineDash([]); g.fillStyle = gg; g.fill(q); }
    g.lineWidth = (1.1 + l * .3) * (sel === r.k ? 1.9 : 1); g.strokeStyle = r.c; g.globalAlpha = (.3 + .2 * l) * (sel && sel !== r.k ? .45 : 1);
    g.save(); g.beginPath(); g.rect(0, 0, nx, Hh); g.clip(); g.setLineDash(st === 'Offline' && r.k === 'bw' ? [2, 10] : []); g.stroke(p); g.restore();
    if (r.k === 'risk') { g.save(); g.beginPath(); g.rect(nx, 0, W - nx, Hh); g.clip(); g.setLineDash([5, 5]); g.stroke(p); g.restore(); }
  }
  { const b = Hh * .6, A = Hh * .17, y50 = b - (f.p50 ?? 0) / 10 * A, y10 = b - (f.pred ?? 0) / 10 * A; g.setLineDash([]); g.globalAlpha = .22; g.fillStyle = '#A18BFF'; g.fillRect(nx, y50, W - nx, Math.max(2, y10 - y50)); }
  g.setLineDash([]); g.font = '10px "IBM Plex Mono",monospace'; g.globalAlpha = .8; g.fillStyle = '#A18BFF'; g.fillText('safe–median estimate, constant', nx + 8, Hh * .6 - Hh * .17 * (f.p50 ?? 0) / 10 - 6); g.fillStyle = '#8a93a8'; g.fillText('latency and cache: not forecast', nx + 8, Hh * .4 - 6);
  // ---- nodes and data-driven links at "now"
  const NY = k => Hh * RG.find(r => r.k === k).y, nodeR = { risk: 6 + 10 * p15, rtt: 5 + 6 * cl(Math.log(1 + f.rtt) / Math.log(2501), 0, 1), bw: 5 + 8 * cl((f.pred ?? 0) / 10, 0, 1), cache: 5 + Math.min(8, cn.cached) * 1.4 };
  const link = (a, b, w, col, flow, on) => { g.save(); g.strokeStyle = col; g.globalAlpha = on ? .85 : .22; g.lineWidth = Math.max(1, w); g.setLineDash(flow && on ? [4, 7] : []); g.lineDashOffset = flow && on ? -T * 150 : 0; g.beginPath(); g.moveTo(nx, NY(a)); g.bezierCurveTo(nx + 44, NY(a) + 20, nx + 44, NY(b) - 20, nx, NY(b)); g.stroke(); g.restore(); };
  link('rtt', 'risk', 1 + f.prec * 4, '#A18BFF', true, f.prec > .08);                                                         // precursor feeds the risk score
  link('risk', 'bw', 2 + (st === 'Prepare' ? 2 : 0), '#B5F36A', true, st === 'Prepare' || pend);                                // risk triggers preparation; flows only while preparing or a prefetch is in flight
  link('bw', 'cache', 1 + Math.min(4, cn.cached * .5), '#55C9DC', true, pendN > 0 || now < confUntil);                           // downloads become confirmed cache
  for (const r of RG) { g.globalAlpha = sel && sel !== r.k ? .5 : 1; g.fillStyle = '#101523'; g.strokeStyle = r.c; g.lineWidth = sel === r.k ? 3 : 1.5; g.beginPath(); g.arc(nx, Hh * r.y, nodeR[r.k], 0, 7); g.fill(); g.stroke();
    if (sel === r.k) { g.globalAlpha = .5; g.beginPath(); g.arc(nx, Hh * r.y, nodeR[r.k] + 8 + Math.sin(now / 250) * 2, 0, 7); g.stroke(); } if (r.k === 'cache' && pendN) { g.globalAlpha = .8; g.setLineDash([3, 4]); g.beginPath(); g.arc(nx, Hh * r.y, nodeR.cache + 6, 0, 7); g.stroke(); g.setLineDash([]); } }
  g.globalAlpha = .7; g.strokeStyle = '#E9E6DE'; g.lineWidth = 1; g.beginPath(); g.moveTo(nx, 0); g.lineTo(nx, 12); g.moveTo(nx, Hh - 12); g.lineTo(nx, Hh); g.stroke();
  g.font = '11px "IBM Plex Mono",monospace'; g.globalAlpha = .9; g.fillStyle = '#E9E6DE'; g.fillText('MEASURED ←', Math.max(8, nx - 92), 16); g.fillStyle = '#A18BFF'; g.fillText('→ FORECAST, NEXT 30 S', nx + 8, 16);
  g.textAlign = 'right'; for (const r of RG) { g.fillStyle = r.c; g.globalAlpha = sel && sel !== r.k ? .4 : .9; g.fillText(r.n.toUpperCase(), W - 10, Hh * r.y - 14); g.font = '9px "IBM Plex Mono",monospace'; g.fillText(r.kind, W - 10, Hh * r.y - 3); g.font = '11px "IBM Plex Mono",monospace'; } g.textAlign = 'left';
  if (hist.rbw.length < 45) { g.fillStyle = '#8a93a8'; g.fillText('collecting measured history…', 10, Hh * .96); }
  const hx = X(60 + H); g.globalAlpha = .95; g.strokeStyle = '#B5F36A'; g.lineWidth = 2; g.beginPath(); g.moveTo(hx, 0); g.lineTo(hx, Hh); g.stroke(); g.fillStyle = '#B5F36A'; g.fillText('+' + H + ' s', hx + 5, Hh - 8);
  if (shock) { const a = (now - shock.t) / 1200; if (a > 1) shock = null; else { g.globalAlpha = (1 - a) * .6; g.strokeStyle = shock.c; g.lineWidth = 3; g.beginPath(); g.arc(nx, Hh * .5, a * W * .9, 0, 7); g.stroke(); } }   // state transition shockwave
  rip = rip.filter(q => now - q.t < 1400);
  for (const q of rip) { const a = (now - q.t) / 1400, y = Hh * q.y; g.globalAlpha = (1 - a) * (q.a ?? 1); g.strokeStyle = q.c; g.lineWidth = 2; g.beginPath(); if (q.m === 'x') { const s = 10 + a * 8; g.moveTo(nx - s, y - s); g.lineTo(nx + s, y + s); g.moveTo(nx + s, y - s); g.lineTo(nx - s, y + s); } else g.arc(nx, y, q.m === 'in' ? 70 - a * 62 : 8 + a * 70, 0, 7); g.stroke(); }
  g.globalAlpha = 1;
  if (mouse && !kbd.on) { g.strokeStyle = '#E9E6DE'; g.globalAlpha = .4; g.lineWidth = 1; g.beginPath(); g.moveTo(mouse.x, 0); g.lineTo(mouse.x, Hh); g.stroke(); g.globalAlpha = 1; }
  if (mouse) { const s = inspect(mouse); tip.style.display = s ? 'block' : 'none'; if (s) { tip.textContent = s; tip.style.left = Math.min(cv.clientWidth - 260, mouse.x + 14) + 'px'; tip.style.top = cv.offsetTop + Math.max(4, mouse.y - 56) + 'px'; } }
  if (kbd.on && now > kbd.on) { kbd.on = 0; if (!pointerDown) mouse = null; }
}
let pointerDown = false;
const pt = e => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }, hAt = x => Math.round(x / cv.clientWidth * 89 - 60);
cv.onpointermove = e => { mouse = pt(e); if (e.buttons && mouse.x > cv.clientWidth * NOW - 4) setH(hAt(mouse.x)); };
cv.onpointerdown = e => { pointerDown = true; cv.setPointerCapture(e.pointerId); mouse = pt(e); if (mouse.x > cv.clientWidth * NOW - 4) setH(hAt(mouse.x)); const r = near(mouse); pin = pin?.k === r.k ? null : r; updatePin(); };
cv.onpointerup = () => { pointerDown = false; }; cv.onpointerleave = () => { if (!pointerDown) { mouse = null; tip.style.display = 'none'; } };
cv.setAttribute('tabindex', '0'); cv.setAttribute('aria-describedby', 'pin');
cv.onkeydown = e => {                                           // keyboard alternative to the pointer: same terrain influence, selection and horizon
  const Hh = cv.clientHeight, W = cv.clientWidth; let used = true;
  if (e.key === 'ArrowLeft') setH(H - (e.shiftKey ? 5 : 1)); else if (e.key === 'ArrowRight') setH(H + (e.shiftKey ? 5 : 1));
  else if (e.key === 'ArrowUp') kbd.i = (kbd.i + 3) % 4; else if (e.key === 'ArrowDown') kbd.i = (kbd.i + 1) % 4;
  else if (e.key === 'Enter' || e.key === ' ') { pin = pin?.k === RG[kbd.i].k ? null : RG[kbd.i]; } else if (e.key === 'Escape') pin = null; else used = false;
  if (used) { e.preventDefault(); mouse = { x: W * NOW + H / 89 * W, y: Hh * RG[kbd.i].y }; kbd.on = performance.now() + 2500; if (!pin && e.key !== 'Enter') pinEl.style.display = 'none'; else updatePin(); const s = inspect(mouse); pinEl.style.display = 'block'; pinEl.textContent = (pin ? '📌 ' + pinInfo() : '⌨ ' + (s ?? RG[kbd.i].n)); }
};
window.WP.field = () => ({ infl, pin: pin?.k ?? null, rips: rip.length, pend: performance.now() < pendUntil, kb: kbd.i });
if (rm) setInterval(land, 1000); else (function loop() { land(); requestAnimationFrame(loop); })();
$('#view').style.display = 'none'; $('#pause').textContent = 'Freeze landscape'; $('#pause').setAttribute('aria-pressed', 'false'); $('#pause').title = 'Freezes only the drawing; the engine and network simulation keep running'; $('#pause').onclick = e => { paused = !paused; e.target.textContent = paused ? 'Resume landscape' : 'Freeze landscape'; e.target.setAttribute('aria-pressed', paused); };
const ryy = k => RG.find(r => r.k === k).y - .06, rp = (k, c, m = 'out', a = 1) => rip.push({ y: ryy(k), c, m, a, t: performance.now() });
bus.addEventListener('forecast', () => rp('risk', '#A18BFF', 'out', .3)); bus.addEventListener('plan', () => rp('risk', '#B5F36A', 'in')); bus.addEventListener('prefetch', () => { rp('bw', '#55C9DC'); pendUntil = performance.now() + 8000; });
bus.addEventListener('prefetched', () => { rp('cache', '#B5F36A'); pendUntil = 0; confUntil = performance.now() + 3000; }); bus.addEventListener('prefetchfail', () => { rp('cache', '#FF9B72', 'x'); pendUntil = 0; });
bus.addEventListener('cache', () => rp('cache', '#B5F36A', 'out', .6)); bus.addEventListener('queue', () => rp('rtt', '#FF9B72', 'in')); bus.addEventListener('sync', () => rp('rtt', '#B5F36A'));

// ================= Network Time Machine =================
const tmEl = $('#tm');
function tm() {
  const nx = 420, sx = 340 / 30, by = v => 200 - cl(v, 0, 10) * 15, ry = p => 205 - p * 160, p10 = f.pred ?? 0, p50 = f.p50 ?? 0, hs = hist.rbw.slice(-60), n = hs.length, px = i => nx - (n - 1 - i) * 7;
  let s = `<defs><pattern id="hp" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="#A18BFF" stroke-opacity=".18" stroke-width="2"/></pattern><linearGradient id="mg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#55C9DC" stop-opacity=".5"/><stop offset="1" stop-color="#55C9DC" stop-opacity="0"/></linearGradient></defs>`;
  s += `<rect x="0" y="22" width="${nx}" height="190" fill="#25334C" opacity=".3"/><rect x="${nx}" y="22" width="340" height="190" fill="url(#hp)"/>`;
  if (n > 1) { const pts = hs.map((v, i) => `${px(i)} ${by(v)}`).join('L'); s += `<path d="M${px(0)} 212L${pts}L${nx} 212Z" fill="url(#mg)"/><path d="M${pts}" fill="none" stroke="#55C9DC" stroke-width="2.2"/><path d="M${hist.risk.slice(-60).map((v, i) => `${px(i)} ${ry(v)}`).join('L')}" fill="none" stroke="#A18BFF" stroke-width="1" opacity=".7"/>`; }
  const fp = FUT.map((p, t) => `${nx + t * sx} ${ry(p)}`).join('L');
  s += `<rect x="${nx}" y="${by(p50)}" width="340" height="${Math.max(3, by(p10) - by(p50))}" fill="#A18BFF" opacity=".2" stroke="#A18BFF" stroke-dasharray="4 3"/><path d="M${nx} 212L${fp}L760 212Z" fill="#A18BFF" opacity=".22"/><path d="M${fp}" fill="none" stroke="#A18BFF" stroke-width="2.2" stroke-dasharray="6 4"/>`;
  s += `<line x1="${nx}" x2="${nx}" y1="14" y2="214" stroke="#E9E6DE" stroke-width="1.5"/><text x="${nx - 6}" y="12" text-anchor="end" fill="#E9E6DE" font-size="11" font-family="IBM Plex Mono,monospace">MEASURED (solid)</text><text x="${nx + 6}" y="12" fill="#A18BFF" font-size="11" font-family="IBM Plex Mono,monospace">PREDICTED: risk (dashed). Bandwidth = current estimate</text>`;
  for (const h of [5, 15, 30]) s += `<line x1="${nx + h * sx}" x2="${nx + h * sx}" y1="22" y2="212" stroke="#A18BFF" stroke-opacity=".4"/><text x="${nx + h * sx - 4}" y="${ry(FUT[h]) - 6}" text-anchor="end" fill="#E9E6DE" font-size="10" font-family="IBM Plex Mono,monospace">+${h}s ${FUT[h].toFixed(2)}</text>`;
  const hx = nx + H * sx; s += `<line x1="${hx}" x2="${hx}" y1="22" y2="212" stroke="#B5F36A" stroke-width="2"/><circle cx="${hx}" cy="${ry(FUT[H])}" r="5" fill="#B5F36A"/><text x="6" y="232" fill="#8a93a8" font-size="10" font-family="IBM Plex Mono,monospace">bandwidth Mbps (cyan, measured) · thin lavender = engine’s past risk estimates · band = safe–median estimate, constant · latency: not forecast</text>`;
  tmEl.innerHTML = s;
  const BH = H * p10 * 125000 * (1 - pulse.reserve), fr = fresh(), pk = pulse.plan(fr, BH);
  $('#hl').textContent = H ? `+${H} s` : 'now';
  $('#tmd').innerHTML = [['Risk score at horizon', FUT[H].toFixed(2)], ['Pessimistic bandwidth', p10.toFixed(1) + ' Mbps'], ['Median bandwidth', p50.toFixed(1) + ' Mbps'], ['Time to degradation', ttdTxt()], ['Interval level (ACI)', f.lvl.toFixed(3)], [`Movable if it hits at +${H} s`, kb(BH)]].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  $('#tma').innerHTML = `<p class="m">Preparation at this horizon (${life.counts().cached} jobs confirmed in cache):</p>` + (fr.length ? fr.map(x => `<span class="chip ${pk.includes(x) ? 'y' : 'n'}">job ${x.id} · ${kb(x.size)} · ${pk.includes(x) ? 'prepare' : 'skip'}</span>`).join('') : '<span class="chip y">likely jobs already prepared</span>');
}
const tmPt = e => { const b = tmEl.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * 760; if (x > 400) setH(Math.round((x - 420) / (340 / 30))); };
tmEl.onpointerdown = e => { tmEl.setPointerCapture(e.pointerId); tmPt(e); }; tmEl.onpointermove = e => { if (e.buttons) tmPt(e); };
$('#h').oninput = e => setH(+e.target.value);
const prep = () => {                                           // real execution: the planner's selection goes to the service worker; the outcome is confirmed asynchronously
  const a = all(), fr = fresh(); pulse.log(`Preparation: ${a.length} likely jobs, ${a.length - fr.length} cached or in flight, ${fr.length} candidates`, 'prefetch');
  pulse.log(`Preparation: byte budget ${kb(pulse.budget())} = ${pulse.horizon()} s window × ${(f.pred ?? 0).toFixed(1)} Mbps × ${Math.round((1 - pulse.reserve) * 100)}% spendable`, 'prefetch');
  const b = S.bid; window.WP.plan(); if (S.bid === b) pulse.log('Preparation: nothing eligible, no requests sent', 'prefetch');
};
$('#prep').onclick = $('#dprep').onclick = prep;
// ================= Resilience Budget: ONE planner, four separate budgets (bytes, cache memory, CPU, requests) =================
const ttdTxt = () => { const t = pulse.ttd(); return t == null ? `none within 30 s (planning window ${pulse.horizon()} s)` : t === 0 ? 'already degraded' : t + ' s'; };
const fmtC = c => Object.entries(c).filter(([, v]) => v).map(([k, v]) => k === 'cpu' ? `cpu ${Math.round(v * 10) / 10} ms` : k === 'req' ? `req ${v}` : `${k} ${kb(v)}`).join(' · ') || '–';
function budget() {
  const P = pulse.lastPlan; if (!P) { $('#dt').textContent = 'Waiting for the first plan…'; return; }
  const L = P.limits, U = P.used, gross = pulse.gross(), tot = Math.max(gross, U.bytes, 1), sel = P.actions.filter(a => a.kind === 'prefetch' && a.decision === 'select'), selB = sel.reduce((s, a) => s + a.cost.bytes, 0);
  const other = P.actions.filter(a => a.kind !== 'prefetch' && a.decision === 'select').reduce((s, a) => s + (a.cost.bytes || 0), 0), pendB = life.bytes(['requested', 'downloading']);
  const seg = (w, bg, t) => `<i style="width:${Math.max(0, w / tot * 100)}%;background:${bg}" title="${t}">${w / tot > .09 ? t : ''}</i>`;
  $('#bar').innerHTML = seg(gross * pulse.reserve, '#8a93a8', 'reserve') + seg(pendB, '#A18BFF', 'in flight') + seg(other, '#55C9DC', 'sync/edit') + seg(selB, '#B5F36A', 'selected now') + seg(Math.max(0, L.bytes - U.bytes), '#25334C', 'free');
  const m = (n, u, l, fm) => `<span class="chip">${n} ${fm(u)} / ${fm(l)}</span>`;
  $('#mt').innerHTML = 'Four separate budgets, never converted into each other (cached and in-flight work is deducted first):<br>' + m('network', U.bytes, L.bytes, kb) + m('cache memory', U.mem, L.mem, kb) + m('CPU', U.cpu, L.cpu, v => Math.round(v) + ' ms') + m('requests', U.req, L.req, v => Math.round(v));
  $('#bf').textContent = `Network bytes = planning window ${P.horizon} s ${P.ttd == null ? '(no degradation predicted within 30 s: a planning choice, not a prediction)' : '(predicted time to degradation)'} × safe ${(f.pred ?? 0).toFixed(1)} Mbps × 125 kB/s × (1 − ${Math.round(pulse.reserve * 100)}% reserve) = ${kb(L.bytes)}.`;
  const status = a => a.kind === 'prefetch' ? ({ cached: 'confirmed in cache', requested: 'requested, unconfirmed', downloading: 'downloading', failed: a.decision === 'select' ? 'failed before; retry requested' : 'failed; cooling down', candidate: a.decision === 'select' ? 'requested now' : 'not started' })[a.lifecycle] : (a.decision === 'select' ? 'in effect' : a.decision === 'skip' ? 'not needed' : 'held back');
  $('#dt').innerHTML = '<table><tr><th>Kind</th><th>Action</th><th>Cost (separate units)</th><th>Benefit</th><th>Priority</th><th>Eligible</th><th>Rule</th><th>Decision</th><th>Status</th><th>Why</th></tr>' + P.actions.slice(0, 20).map(a => `<tr><td>${a.kind}</td><td>${a.op}</td><td>${fmtC(a.cost)}</td><td>${typeof a.benefit === 'number' ? a.benefit.toFixed(2) + ' P(need)×crit' : a.benefit}</td><td>${a.priority}</td><td>${a.eligible ? 'yes' : 'no'}</td><td>${a.rule}</td><td class="${a.decision === 'select' ? 'Healthy' : a.decision === 'skip' ? '' : 'Degraded'}">${a.decision}</td><td>${status(a)}</td><td>${a.reason}</td></tr>`).join('') + '</table>';
}
const LC = { requested: 'lc-req', downloading: 'lc-dl', cached: 'lc-ok', failed: 'lc-bad' };
function lifeUI() {
  const c = life.counts(), P = pulse.lastPlan, cand = P ? P.actions.filter(a => a.kind === 'prefetch' && a.lifecycle === 'candidate').length : 0, selN = P ? P.actions.filter(a => a.kind === 'prefetch' && a.decision === 'select').length : 0;
  $('#life').innerHTML = '<p class="m">Preparation lifecycle. Only confirmed jobs count as prepared:</p>' + [['candidates', cand, ''], ['selected', selN, 'lc-sel'], ['requested', c.requested, 'lc-req'], ['downloading', c.downloading, 'lc-dl'], ['confirmed in cache', c.cached, 'lc-ok'], ['failed', c.failed, 'lc-bad'], ['used', c.used, 'lc-used']].map(([n, v, k]) => `<span class="chip ${k}">${n} ${v}</span>`).join('') + '<div>' + life.list().slice(-14).map(o => `<span class="chip ${o.used ? 'lc-used' : LC[o.state]}">job ${o.id} · ${o.used ? 'used' : o.state}</span>`).join('') + '</div>';
}
$('#res').oninput = e => { pulse.reserve = e.target.value / 100; $('#rl').textContent = e.target.value + '%'; window.WP.plan(); budget(); tm(); };
// ================= (budget above) =================
// ================= Ledger =================
const open = new Set(); let lk = '';
function ledger() {
  const flt = $('#lf').value, rows = pulse.ledger.filter(l => !flt || l.k === flt), k = rows.length + flt + (rows[0]?.m ?? '') + rows[0]?.t; if (k === lk) return; lk = k;
  $('#ledger').innerHTML = rows.slice(0, 30).map(l => `<details data-k="${l.t}${l.m.length}" ${open.has(l.t + '' + l.m.length) ? 'open' : ''}><summary><span class="m">t+${l.t}s · ${l.k}</span> ${l.m}</summary><p><b>Observation</b> ${l.s.state ?? 'start'}, RTT ${Math.round(l.s.rtt ?? 0)} ms, safe bandwidth ${(l.s.bwP10 ?? 0).toFixed(1)} Mbps<br><b>Forecast</b> P(degraded) 5 s ${((l.s.p5 ?? 0) * 100).toFixed(0)}%, 15 s ${((l.s.p15 ?? 0) * 100).toFixed(0)}%<br><b>Rule in force</b> ${({ state: 'hysteresis thresholds: Watch ≥ 25%, Prepare ≥ 50%', prefetch: 'allocator: value per byte within network, memory and CPU budgets', cache: 'cache-first while Prepare, Degraded or Offline', queue: 'persistent queue with idempotency key; gzip when the link is not healthy' })[l.k]}${l.d ? `<br><b>Alternatives the planner considered</b> ${l.d.considered.length ? l.d.considered.map(c => `${c.op}: ${c.decision} (${c.reason})`).join('; ') : 'none were held back'}<br><b>Budgets at decision time</b> network ${kb(l.d.used.bytes)} / ${kb(l.d.limits.bytes)}, memory ${kb(l.d.used.mem)} / ${kb(l.d.limits.mem)}, requests ${Math.round(l.d.used.req)} / ${Math.round(l.d.limits.req)}; foreground reserve ${Math.round(l.d.reserve * 100)}%; forecast trust ${l.d.trust}` : ''}<br><b>Execution</b> ${l.m}<br><b>Result</b> ${({ state: 'state machine moved; resulting actions appear as later entries', prefetch: 'a confirmed or failed outcome arrives from the service worker as a later Prefetch outcome entry', cache: 'job served without the network; counted once toward Saved by WebPulse', queue: 'edit is stored locally and delivered on recovery' })[l.k]}</p></details>`).join('');
}
$('#ledger').addEventListener('toggle', e => { const k = e.target.dataset.k; e.target.open ? open.add(k) : open.delete(k); }, true); $('#lf').onchange = () => { lk = ''; ledger(); };
// ================= Weather Lab =================
const man = () => { $('#mbl').textContent = $('#mbw').value + ' Mbps'; $('#mrl').textContent = $('#mrtt').value + ' ms'; $('#mll').textContent = $('#mloss').value + '%'; };
let manT = 0; const manLive = () => { man(); if ($('#scn').value === 'manual') { clearTimeout(manT); manT = setTimeout(() => $('#mset').click(), 250); } };   // once manual mode is active, sliders apply live
$('#mbw').oninput = $('#mrtt').oninput = $('#mloss').oninput = manLive; $('#mout').onchange = manLive; man();
$('#mset').onclick = () => { post({ lab: { name: 'manual', manual: { bw: +$('#mbw').value, rtt: +$('#mrtt').value, out: $('#mout').checked, loss: $('#mloss').value / 100 } } }); if (![...$('#scn').options].some(o => o.value === 'manual')) $('#scn').add(new Option('manual', 'manual')); $('#scn').value = 'manual'; };
for (const a of ['pause', 'play', 'step', 'restart']) $('#pl-' + a).onclick = () => post({ play: a });
// ================= Architecture map: packets travel only when real messages occur =================
const NAME = { sense: 'Pulse Sense', fc: 'Pulse Forecast', plan: 'Pulse Planner', sw: 'Service Worker Broker', lab: 'Weather Lab', page: 'Page / PulseDesk' }, POS = { sense: [80, 70], fc: [280, 70], plan: [480, 70], sw: [680, 70], lab: [80, 260], page: [680, 260] };
const ED = { 'lab>sense': 'M80 233L80 97', 'sense>fc': 'M155 70L205 70', 'fc>plan': 'M355 70L405 70', 'plan>sw': 'M555 70L605 70', 'sw>page': 'M668 97L668 233', 'page>sw': 'M700 233L700 97', 'sw>lab': 'M650 97C560 190 230 200 120 233', 'lab>sw': 'M130 240C300 310 560 310 712 97' };
const EL = [[88, 160, 'probes'], [230, 62, 'samples'], [430, 62, 'forecast'], [558, 62, 'commands'], [610, 170, 'cache hits'], [706, 170, 'edits'], [340, 208, 'prefetch / replay requests'], [400, 308, 'responses']];
$('#am').innerHTML = Object.entries(ED).map(([k, d]) => `<path id="e_${k.replace('>', '_')}" d="${d}"/>`).join('') + EL.map(([x, y, t]) => `<text x="${x}" y="${y}" opacity=".6">${t}</text>`).join('') + Object.entries(NAME).map(([k, n]) => `<g tabindex="0" role="button" aria-label="${n}" data-n="${n}"><rect class="nd" x="${POS[k][0] - 75}" y="${POS[k][1] - 27}" width="150" height="54" rx="8" data-n="${n}"/><text x="${POS[k][0]}" y="${POS[k][1] + 4}" text-anchor="middle">${n}</text></g>`).join('') + '<g id="pk"></g>';
const ARCH = { 'Page / PulseDesk': () => `job ${S.cur}, opened ${S.ok}, failed ${S.fail}, edits queued ${$('#queue').textContent}`, 'Pulse Sense': () => `rtt ${Math.round(f.rtt)} ms, up-time bandwidth window ${f.win.length} samples, last ${f.win.at(-1)?.toFixed(2) ?? '–'} Mbps`,
  'Pulse Forecast': () => `regime ${['good', 'weak', 'outage'][f.last]}, precursor ${f.prec.toFixed(2)}, ACI level ${f.lvl.toFixed(3)}\ntransition matrix:\n${f.T.map(w => { const t = w[0] + w[1] + w[2]; return '  ' + w.map(x => (x / t).toFixed(3)).join('  '); }).join('\n')}\nP(degraded) 5/15/30 s: ${[5, 15, 30].map(h => f.pDeg(h).toFixed(2)).join(' / ')}`,
  'Pulse Planner': () => `state ${pulse.state}; time to degradation: ${ttdTxt()}\nplanning window ${pulse.horizon()} s; byte budget ${kb(pulse.budget())}; photo tier ${pulse.tier()}; sync every ${pulse.syncMs() / 1000} s\nrisk score is not a calibrated probability`, 'Service Worker Broker': () => { const c = life.counts(); return `cache-first when Prepare, Degraded or Offline (now ${pulse.state})\nprepared jobs: ${c.cached} confirmed, ${c.requested + c.downloading} in flight, ${c.failed} failed, ${c.used} used\nedits queued ${$('#queue').textContent}; gzip when the planner chooses it`; }, 'Weather Lab': () => `network truth: ${$('#truth').textContent}` };
$('#am').onclick = e => { const n = e.target.closest('[data-n]')?.dataset.n; if (n) { sel = n; arch(); } };
$('#am').onkeydown = e => { if (e.key === 'Enter') e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); };
const arch = () => { $('#ad').textContent = sel + '\n\n' + ARCH[sel]() + '\n\nPackets appear only when a real message is sent: probe, forecast, prefetch command, request, response, cache hit, queued edit, replay.'; document.querySelectorAll('#am .nd').forEach(r => r.classList.toggle('on', r.dataset.n === sel)); };
const MAP = { sense: [['lab>sense', '#55C9DC']], forecast: [['sense>fc', '#A18BFF'], ['fc>plan', '#A18BFF']], plan: [['plan>sw', '#B5F36A']], prefetch: [['sw>lab', '#55C9DC']], prefetched: [['lab>sw', '#55C9DC']], cache: [['sw>page', '#B5F36A']], queue: [['page>sw', '#FF9B72']], sync: [['page>sw', '#B5F36A'], ['sw>lab', '#55C9DC'], ['lab>sw', '#55C9DC']] };
let pk = [], raf = 0;
function step() { const t = performance.now(); pk = pk.filter(p => t - p.t < p.d); $('#pk').innerHTML = pk.map(p => { const el = document.getElementById('e_' + p.e.replace('>', '_')), q = el.getPointAtLength(el.getTotalLength() * (t - p.t) / p.d); return `<circle cx="${q.x}" cy="${q.y}" r="4.5" fill="${p.c}"/>`; }).join(''); raf = pk.length ? requestAnimationFrame(step) : 0; }
for (const ev in MAP) bus.addEventListener(ev, () => { if (pk.length > 24) return; for (const [e, c] of MAP[ev]) pk.push({ e, c, t: performance.now(), d: 800 }); if (!raf) raf = requestAnimationFrame(step); });
// ================= Benchmark charts from the harness's real output (results.json) =================
let SYS = [], WPS = new Set(); const SCL = ['#5c6478', '#8a93a8', '#B5F36A', '#A18BFF', '#55C9DC', '#FF9B72', '#E9E6DE', '#7fd1a0', '#c9a0ff', '#f0d264'], HIGHER = { succ: 1, succD: 1, lead: 1, cov: 1, bss: 1, recall: 1, prec: 1 }; let BJ = null, bk = 'succD';
const grp = () => [...BJ.rows.map(r => ({ ...r, kind: 'SYNTHETIC', nm: r.scn })), ...BJ.real.map(r => ({ ...r, kind: 'REAL TRACE', nm: r.scn.replace('real:', '') }))];
const isNum = v => v && !Number.isNaN(v.m);
function bdraw() {
  if (!BJ) return; const rows = grp(), gs = [...new Set(rows.map(r => r.kind + '|' + r.nm))], mx = Math.max(...rows.map(r => isNum(r.m[bk]) ? r.m[bk].m + r.m[bk].ci : 0), 1e-9), RH = SYS.length * 13 + 30, Hh = gs.length * RH + 70; let s = '';
  gs.forEach((g, gi) => { const [kind, nm] = g.split('|'), y0 = 44 + gi * RH; s += `<text x="8" y="${y0 + 10}" fill="${kind === 'REAL TRACE' ? '#FF9B72' : '#8a93a8'}" font-size="9" font-family="IBM Plex Mono,monospace">${kind}</text><text x="8" y="${y0 + 24}" fill="#E9E6DE" font-size="11" font-family="IBM Plex Mono,monospace">${nm.slice(0, 20)}</text>`;
    rows.filter(r => r.kind === kind && r.nm === nm).forEach((r, k) => { const v = r.m[bk]; if (!isNum(v) || (!WPS.has(r.sys) && ['lead', 'fa', 'waste', 'cov', 'slack', 'brier', 'bss', 'ece', 'recall', 'missed', 'prec', 'fgSlow'].includes(bk))) return; const w = Math.max(2, v.m / mx * 400), y = y0 + k * 13;
      s += `<rect x="160" y="${y}" width="${w}" height="10" rx="2" fill="${SCL[SYS.indexOf(r.sys)]}"/><line x1="${160 + Math.max(0, v.m - v.ci) / mx * 400}" x2="${160 + (v.m + v.ci) / mx * 400}" y1="${y + 5}" y2="${y + 5}" stroke="#E9E6DE" stroke-width="1.4"/><text x="${166 + (v.m + v.ci) / mx * 400}" y="${y + 9}" fill="#E9E6DE" font-size="10" font-family="IBM Plex Mono,monospace">${v.m.toFixed(1)} ± ${v.ci.toFixed(1)}<tspan fill="#8a93a8" font-size="9"> ${r.sys.replace('Reactive PWA (B1)', 'Reactive PWA')}</tspan></text>`; }); });
  s += SYS.map((n, k) => `<rect x="${8 + (k % 5) * 150}" y="${2 + (k > 4) * 14}" width="10" height="10" fill="${SCL[k]}"/><text x="${22 + (k % 5) * 150}" y="${11 + (k > 4) * 14}" fill="#E9E6DE" font-size="9" font-family="IBM Plex Mono,monospace">${n}</text>`).join('') + `<text x="8" y="${Hh - 8}" fill="#8a93a8" font-size="10" font-family="IBM Plex Mono,monospace">${BJ.cols.find(c => c[0] === bk)[1]} · ${HIGHER[bk] ? 'higher' : 'lower'} is better · bar = mean, whisker = 95% CI · ${BJ.seeds} seeds</text>`;
  const sv = $('#bc'); sv.setAttribute('viewBox', `0 0 760 ${Hh}`); sv.innerHTML = s; document.querySelectorAll('#bm button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === bk));
}
function bnotes() {
  const rows = grp(), L = [], by = (g, sy) => rows.find(r => r.kind + r.nm === g && r.sys === sy).m, z = (x, y) => Math.abs(x.m - y.m) > Math.hypot(x.ci, y.ci);
  for (const g of [...new Set(rows.map(r => r.kind + r.nm))]) { const a = by(g, 'WebPulse'), b1 = by(g, 'Reactive PWA (B1)'), b = by(g, '– no ACI'), c = by(g, '– no precursor'); const nm = rows.find(r => r.kind + r.nm === g);
    L.push(`<b>${nm.kind === 'REAL TRACE' ? '[real trace] ' : ''}${nm.nm}</b>: degraded success ${a.succD.m.toFixed(0)}% vs ${b1.succD.m.toFixed(0)}% reactive. <b>Cost:</b> ${a.bytes.m.toFixed(1)} MB transferred vs ${b1.bytes.m.toFixed(1)} MB (×${(a.bytes.m / b1.bytes.m).toFixed(1)}), ${a.waste.m.toFixed(1)} MB wasted prefetch, ${Number.isNaN(a.fa.m) ? '–' : a.fa.m.toFixed(1)} false alarms/h. ACI: coverage ${(a.cov.m - b.cov.m >= 0 ? '+' : '') + (a.cov.m - b.cov.m).toFixed(1)} pts, success ${(a.succD.m - b.succD.m).toFixed(1)} pts (${z(a.succD, b.succD) ? 'beyond' : 'within'} CI). Precursor: success ${(a.succD.m - c.succD.m).toFixed(1)} pts (${z(a.succD, c.succD) ? 'beyond' : 'within'} CI), recall ${Number.isNaN(a.recall.m) ? '–' : a.recall.m.toFixed(0)}% vs ${Number.isNaN(c.recall.m) ? '–' : c.recall.m.toFixed(0)}%.`); }
  $('#bn').innerHTML = '<p><b>Benefits and costs, generated from the data:</b></p>' + L.map(x => `<p>${x}</p>`).join('') + `<p>Where budget slack is above 1× the byte budget rarely binds, so the calibration level cannot change which jobs are prepared; ACI therefore moves coverage but not task success. Degraded-success subsets are small on short traces (for example a trace with only a few seconds below 0.5 Mbps).</p>`;
  const fq = rows.filter(r => r.sys === 'WebPulse'), f2 = (v, d) => (isNum(v) ? `${v.m.toFixed(d)} ± ${v.ci.toFixed(d)}` : '–');
  $('#fq').innerHTML = `<p><b>Forecast quality of the risk score.</b> Mean calibration error (ECE) is ${BJ.meanEce.toFixed(3)}, so the score is <b>not</b> a calibrated probability and is shown as a risk score. Brier skill below 0 means worse than always predicting the base rate.</p><table><tr><th>Scenario</th><th>Brier</th><th>Skill</th><th>ECE</th><th>Event recall %</th><th>Missed events</th><th>Alert precision %</th><th>Lead s</th></tr>` + fq.map(r => `<tr><td>${r.kind === 'REAL TRACE' ? '[real] ' : ''}${r.nm}</td><td>${f2(r.m.brier, 3)}</td><td>${f2(r.m.bss, 2)}</td><td>${f2(r.m.ece, 3)}</td><td>${f2(r.m.recall, 0)}</td><td>${f2(r.m.missed, 1)}</td><td>${f2(r.m.prec, 0)}</td><td>${f2(r.m.lead, 1)}</td></tr>`).join('') + '</table>';
  $('#bsub').textContent = `${BJ.seeds} seeds per cell; identical network, route and seeds for every system; mean ± 95% CI (normal approximation). Synthetic scenarios and real-trace replay are separate; no field measurements are included.`;
}
function rel() {
  const k = $('#relsel').value, bins = BJ.rel[k]; if (!bins) return; let s = '<rect x="30" y="10" width="260" height="260" fill="none" stroke="#3a4560"/><line x1="30" y1="270" x2="290" y2="10" stroke="#8a93a8" stroke-dasharray="4 4"/>';
  const tot = bins.reduce((a, b) => a + b[2], 0), pts = bins.filter(b => b[2] > 0);
  s += `<path d="M${pts.map(b => `${30 + b[0] * 260} ${270 - b[1] * 260}`).join('L')}" fill="none" stroke="#B5F36A" stroke-width="2"/>` + pts.map(b => `<circle cx="${30 + b[0] * 260}" cy="${270 - b[1] * 260}" r="${3 + 9 * Math.sqrt(b[2] / tot)}" fill="#B5F36A" opacity=".8"/>`).join('');
  s += '<text x="160" y="292" text-anchor="middle" fill="#E9E6DE" font-size="10" font-family="IBM Plex Mono,monospace">risk score (binned)</text><text x="8" y="140" fill="#E9E6DE" font-size="10" font-family="IBM Plex Mono,monospace" transform="rotate(-90 8 140)">observed frequency</text><text x="34" y="24" fill="#8a93a8" font-size="9" font-family="IBM Plex Mono,monospace">dashed = perfect calibration; dot size = samples</text>';
  $('#rel').innerHTML = s;
}
$('#bm').onclick = e => { if (e.target.dataset.k) { bk = e.target.dataset.k; bdraw(); } }; $('#relsel').onchange = rel;
fetch('bench/results.json').then(r => r.json()).then(j => { for (const rs of [j.rows, j.real]) rs.forEach(r => { for (const k in r.m) for (const q of ['m', 'ci']) if (r.m[k][q] === null) r.m[k][q] = NaN; });   // JSON stores NaN as null
  BJ = j; SYS = j.systems.map(x => x[0]); WPS = new Set(j.systems.filter(x => x[1] === 'wp').map(x => x[0])); $('#bm').innerHTML = j.cols.map(c => `<button data-k="${c[0]}">${c[1]}</button>`).join(''); $('#relsel').innerHTML = Object.keys(j.rel).map(k => `<option>${k}</option>`).join(''); bdraw(); bnotes(); rel(); }).catch(() => { $('#bn').textContent = 'Benchmark results are not available. Run npm run bench to generate them.'; });
fetch('bench/results.md').then(r => r.text()).then(md => { const rows = md.split('\n').filter(l => l.startsWith('|') && !l.startsWith('|--')).map(l => l.split('|').slice(1, -1).map(c => c.trim())); $('#bt').innerHTML = '<table>' + rows.map((r, i) => '<tr>' + r.map(c => `<t${i ? 'd' : 'h'}>${c}</t${i ? 'd' : 'h'}>`).join('') + '</tr>').join('') + '</table>'; }).catch(() => { $('#bt').textContent = 'Raw table not available.'; });
window.WP.field = window.WP.field;
// ================= Predictor panel, route controls =================
const predp = () => { const e = need.explain(S.cur + ''); $('#pred').innerHTML = `Next-job prediction from job ${S.cur}: ${e.map(x => `${x.id} (${Math.round(x.p * 100)}%, ${x.src.join('+')})`).join(', ') || 'none'}<br>Demo prior: ${Object.keys(need.pri).length ? 'ON (job n → n+1, declared by the app, not learned)' : 'OFF'} · learned transitions: ${need.n} · learned offset: ${need.offsets().map(([d, c]) => (d > 0 ? '+' : '') + d + ' (weight ' + c.toFixed(1) + ')').join(', ') || 'none'}<br>Accuracy measured against the actual next job: top-1 ${S.acc.h1}/${S.acc.n}, within plan ${S.acc.hk}/${S.acc.n}`; };
$('#jump').onclick = () => window.WP.open(+$('#jn').value); $('#nopri').onclick = () => { need.clearPrior(); pulse.log('Demo prior disabled: predictions now come only from learned navigation', 'prefetch'); };
// ================= Live experiment: WebPulse vs reactive baseline under one network clock, with the 13-step story lit by REAL events =================
const fon = $('#fon'), foff = $('#foff'); let xt = 0, xi = 0, xdone = {}, xid = 0, xiv = null, xpausedAt = 0;   // xid = run token: Reset or a new run invalidates every older await and timer, so runs never overlap
const STEPS = ['Healthy network', 'Early degradation', 'Forecast generated', 'Demand predicted', 'Resources allocated', 'Prefetch confirmed', 'Outage', 'Served offline', 'Offline edit', 'Edit queued', 'Recovery', 'Synchronized', 'Comparison'];
const W2 = f => { try { return f.contentWindow.WP || null; } catch { return null; } }, doc = f => f.contentDocument, nap = ms => new Promise(r => setTimeout(r, ms));
const mark = i => { if (xdone[i] == null) { xdone[i] = ((performance.now() - xt) / 1000).toFixed(0); steps(); } };
const steps = () => { $('#xsteps').innerHTML = STEPS.map((s, i) => `<span class="chip ${xdone[i] != null ? 'lc-ok' : ''}">${i + 1}. ${s}${xdone[i] != null ? ' · t+' + xdone[i] + ' s' : ''}</span>`).join(''); };
// Every run starts from identical controlled state: caches, IndexedDB edit queues of both copies and the simulated backend are cleared.
const xclear = async () => {
  for (const n of await caches.keys()) if (/^pulse-(on|off)/.test(n)) await caches.delete(n);
  await Promise.all(['pulse-on-emb', 'pulse-off-emb'].map(n => new Promise(r => { const q = indexedDB.deleteDatabase(n), to = setTimeout(r, 1500); q.onsuccess = q.onerror = () => { clearTimeout(to); r(); }; })));
  post({ reset: 1 });
};
const blank = () => { fon.src = 'about:blank'; foff.src = 'about:blank'; };
const loaded = f => new Promise(r => { f.onload = r; });
const route = (fr, want) => { const w = W2(fr); if (w && !!w.S.auto !== want) doc(fr).querySelector('#auto').click(); };
const xbtn = (run, pause) => { $('#xrun').disabled = run; $('#xpause').disabled = pause; if (pause) { $('#xpause').textContent = 'Pause'; xpausedAt = 0; } };
const stopX = () => { xid++; clearInterval(xiv); xiv = null; xbtn(false, true); window.WP.quiet = false; };
async function xrun() {
  stopX(); const id = xid, live = () => id === xid; window.WP.quiet = true; xbtn(true, true); xdone = {}; xi = 0; steps(); $('#xsum').innerHTML = ''; $('#xtl').innerHTML = '';
  $('#xst').textContent = 'Resetting caches, queues and backend…'; blank(); await nap(300); await xclear(); if (!live()) return;
  $('#xst').textContent = 'Loading both copies…'; const a0 = loaded(fon), b0 = loaded(foff); fon.src = '?engine=on&embed=1&x=' + Date.now(); foff.src = '?engine=off&embed=1&x=' + Date.now(); await Promise.all([a0, b0]); if (!live()) return;
  for (let k = 0; k < 60 && !(W2(fon) && W2(foff) && doc(fon).querySelector('#truth')?.textContent); k++) await nap(250); await nap(2500); if (!live()) return;
  if (!W2(fon) || !W2(foff)) { $('#xst').textContent = 'The copies did not start (service worker unavailable). Reload the page and try again.'; stopX(); return; }
  post({ lab: { name: 'tunnel' } }); await nap(300); if (!live()) return; const a = W2(fon);
  a.bus.addEventListener('plan', () => { if (live()) { mark(3); mark(4); } }); a.bus.addEventListener('prefetched', e => { if (live() && e.detail.good > 0) mark(5); }); a.bus.addEventListener('queue', () => live() && mark(9)); a.bus.addEventListener('sync', () => live() && mark(11));
  a.bus.addEventListener('cache', e => { if (live() && e.detail.prepared && doc(fon).querySelector('#truth').textContent === 'outage') mark(7); });
  route(fon, true); route(foff, true); xt = performance.now(); xi = 1; xbtn(true, false); $('#xst').textContent = 'Running: simulated tunnel on one shared clock, same route in both. Not field data.'; let edited = 0;
  xiv = setInterval(() => {
    if (!live() || xpausedAt) return; const A = W2(fon), B = W2(foff); if (!A || !B) return; const s = (performance.now() - xt) / 1000;
    if (A.pulse.state === 'Healthy' && !xdone[1]) mark(0); if (A.pulse.f.prec > .3 || ['Watch', 'Prepare'].includes(A.pulse.state)) mark(1); if (A.pulse.state === 'Prepare') mark(2); if (doc(fon).querySelector('#truth').textContent === 'outage') mark(6); if (A.pulse.state === 'Recovering') mark(10);
    if (s > 40 && !edited) { edited = 1; mark(8); for (const fr of [fon, foff]) { const d = doc(fr); d.querySelector('#log').click(); d.querySelector('#save').click(); } }
    xupd(); if (s > 95) { clearInterval(xiv); xiv = null; route(fon, false); route(foff, false); xi = 2; mark(12); xupd(); $('#xst').textContent = 'Finished. Simulated network, not field data.'; xbtn(false, true); window.WP.quiet = false; }
  }, 1000);
}
function xupd() {
  const a = W2(fon), b = W2(foff); if (!a || !b || !xi) return; const q = fr => doc(fr).querySelector('#queue')?.textContent ?? '0', row = (n, w, fr) => `<tr><td>${n}</td><td>${w.S.ok}</td><td>${w.S.fail}</td><td>${w.S.saved}</td><td>${q(fr)}</td><td>${w.S.sent ? 'delivered' : 'not yet'}</td></tr>`;
  $('#xsum').innerHTML = `<table><tr><th>System</th><th>Jobs opened</th><th>Failed</th><th>Served from confirmed preparation</th><th>Edits waiting</th><th>Mid-outage edit</th></tr>${row('WebPulse', a, fon)}${row('Reactive baseline', b, foff)}</table>` + (xi === 2 ? `<p><b>Outcome (this run, simulation):</b> WebPulse opened ${a.S.ok} jobs with ${a.S.fail} failures; the reactive baseline opened ${b.S.ok} with ${b.S.fail} failures. Mid-outage edit: WebPulse ${a.S.sent ? 'delivered' : 'still queued'}, baseline ${b.S.sent ? 'delivered' : 'still queued'} (a strong reactive PWA also replays queued edits).</p>` : '');
  $('#xtl').innerHTML = '<p>Event timeline (WebPulse copy, newest first):</p>' + a.pulse.ledger.slice(0, 12).map(l => `<div>t+${l.t}s · ${l.k} · ${l.m}</div>`).join('');
}
$('#xrun').onclick = xrun; steps();
$('#xpause').onclick = () => {                                   // pausing freezes the shared network clock, the route in both copies and the experiment clock together
  if (xi !== 1) return;
  if (!xpausedAt) { xpausedAt = performance.now(); post({ play: 'pause' }); route(fon, false); route(foff, false); $('#xpause').textContent = 'Resume'; $('#xst').textContent = 'Paused (network clock, route and timers are frozen).'; }
  else { xt += performance.now() - xpausedAt; xpausedAt = 0; post({ play: 'play' }); route(fon, true); route(foff, true); $('#xpause').textContent = 'Pause'; $('#xst').textContent = 'Running: simulated tunnel on one shared clock, same route in both. Not field data.'; }
};
$('#xreset').onclick = async () => { stopX(); blank(); await nap(300); await xclear(); xi = 0; xdone = {}; steps(); $('#xsum').innerHTML = ''; $('#xtl').innerHTML = ''; $('#xst').textContent = 'Reset. Idle. Simulated network, not field data.'; post({ lab: { name: 'steady' } }); $('#scn').value = 'steady'; $('#mout').checked = false; };
const xupdSafe = () => { try { xupd(); } catch {} };

// ================= Counterfactual replay: the SAME simulator as the benchmark, one trace and seed, every strategy =================
let RP = null; const RCOL = { prepared: '#B5F36A', cache: '#55C9DC', network: '#A18BFF', failed: '#FF9B72' };
const f1 = (v, d = 0) => Number.isNaN(v) || v == null ? '–' : v.toFixed(d);
function rrun() {
  const scn = $('#rscn').value, seed = Math.max(1, Math.min(999, +$('#rseed').value || 1)), names = Object.keys(SYSTEMS), t0 = performance.now();
  RP = { scn, seed, names, res: names.map(n => runTrace(globalThis.WP_SCN[scn], 600, SYSTEMS[n], seed, { timeline: true })) };
  $('#rst').textContent = `Replayed ${names.length} strategies on ${scn}, seed ${seed}, in ${Math.round(performance.now() - t0)} ms. Same trace, same user actions.`; rdraw();
}
function rdraw() {
  if (!RP) return; const { names, res } = RP, wp = res[names.indexOf('WebPulse')], best = (k, hi) => Math.max(...res.map(r => hi ? r[k] : -r[k]).filter(Number.isFinite));
  const col = [['succ', 'Opens ok %', 0, 1], ['succD', 'Ok while degraded %', 0, 1], ['failed', 'Failed opens', 0, 0], ['bytes', 'MB moved', 1, 0], ['waste', 'Wasted prefetch MB', 1, 0], ['edLost', 'Edits lost %', 0, 0], ['ttc', 'Edit delay s', 1, 0], ['fgSlow', 'Opens slowed by prefetch %', 0, 0]];
  $('#rtab').innerHTML = '<table><tr><th>Strategy</th>' + col.map(c => `<th>${c[1]}</th>`).join('') + '</tr>' + names.map((n, i) => `<tr${n === 'WebPulse' ? ' style="color:#B5F36A"' : ''}><td title="${SYSTEMS[n].note ?? ''}">${n}</td>${col.map(([k, , d]) => `<td>${SYSTEMS[n].kind !== 'wp' && k === 'waste' ? '–' : f1(res[i][k], d)}</td>`).join('')}</tr>`).join('') + '</table>';
  const RH = 15, top = 22, H = top + names.length * RH + 30, X = t => 150 + t / 599 * 600; let s = `<text x="4" y="12" fill="#8a93a8" font-size="10" font-family="IBM Plex Mono,monospace">network (shared)</text>`;
  wp._tl.forEach(r => { s += `<rect x="${X(r.t)}" y="2" width="1.4" height="10" fill="${r.out ? '#FF9B72' : r.deg ? '#A18BFF' : '#25334C'}"/>`; });
  names.forEach((n, i) => { const y = top + i * RH; s += `<text x="4" y="${y + 10}" fill="${n === 'WebPulse' ? '#B5F36A' : '#E9E6DE'}" font-size="10" font-family="IBM Plex Mono,monospace">${n.length > 24 ? n.slice(0, 23) + '…' : n}</text>`; res[i]._tl.forEach(r => { if (r.ev) s += `<rect x="${X(r.t) - 2}" y="${y + 1}" width="4" height="11" fill="${RCOL[r.ev.src]}"/>`; }); });
  s += `<line id="rcur" x1="${X(0)}" x2="${X(0)}" y1="0" y2="${H - 28}" stroke="#E9E6DE"/>` + Object.entries(RCOL).map(([k, c], i) => `<rect x="${150 + i * 175}" y="${H - 18}" width="10" height="10" fill="${c}"/><text x="${164 + i * 175}" y="${H - 9}" fill="#E9E6DE" font-size="10" font-family="IBM Plex Mono,monospace">${k === 'cache' ? 'cached earlier' : k === 'prepared' ? 'prepared in advance' : k === 'network' ? 'fetched live' : 'failed'}</text>`).join('');
  const sv = $('#rsvg'); sv.style.display = 'block'; sv.setAttribute('viewBox', `0 0 760 ${H}`); sv.innerHTML = s; $('#rtl').style.display = 'block'; rinspect();
}
function rinspect() {
  if (!RP) return; const t = +$('#rt').value; $('#rtv').textContent = t + ' s'; const x = 150 + t / 599 * 600, c = $('#rcur'); if (c) { c.setAttribute('x1', x); c.setAttribute('x2', x); }
  $('#rdet').innerHTML = '<table><tr><th>Strategy</th><th>Network now</th><th>State</th><th>Risk score (15 s)</th><th>Forecast trust</th><th>Prefetch in flight</th><th>Prepared/cached jobs</th><th>Prepared this second</th><th>Last open</th></tr>' + RP.names.map((n, i) => {
    const r = RP.res[i]._tl[t], last = [...RP.res[i]._tl.slice(0, t + 1)].reverse().find(q => q.ev)?.ev;
    return `<tr><td>${n}</td><td>${r.out ? 'outage' : r.bw + ' Mbps / ' + r.rtt + ' ms'}</td><td>${r.state ?? '–'}</td><td>${r.p15 ?? '–'}</td><td>${r.trust ?? '–'}</td><td>${r.queued}</td><td>${r.held}</td><td>${r.picked.length ? r.picked.join(', ') : '–'}</td><td>${last ? `job ${last.id}: ${last.src}${last.ok ? ', ' + last.ms + ' ms' : ''}` : '–'}</td></tr>`; }).join('') + '</table>';
}
$('#rrun').onclick = rrun; $('#rt').oninput = rinspect;
// ================= 1 Hz tick =================
setInterval(() => {
  const off = pulse.state === 'Offline'; hist.rbw.push(off ? 0 : f.bf ?? 0); hist.bw.push(cl((off ? 0 : f.bf ?? 0) / 10, 0, 1)); hist.rrtt.push(f.rtt); hist.rtt.push(cl(Math.log(1 + f.rtt) / Math.log(2501), 0, 1)); hist.risk.push(pulse.info.p15 ?? 0); { const cc = life.counts().cached; hist.rheld.push(cc); hist.held.push(cl(cc / 8, 0, 1)); }
  for (const k in hist) if (hist[k].length > 90) hist[k].shift(); FUT = Array.from({ length: 31 }, (_, t) => f.pDeg(t));
  tm(); budget(); lifeUI(); ledger(); arch(); predp(); updatePin(); xupdSafe(); cv.setAttribute('aria-label', `Resilience Field. State ${pulse.state}, degradation risk score ${(pulse.info.p15 ?? 0).toFixed(2)}.`);
  $('#src').textContent = `Weather Lab simulation (${$('#scn').value}${$('#truth').textContent === 'outage' ? ', outage' : ''}), not live measurements. Forecast and decisions come from the real engine.`;
  $('#dstate').textContent = pulse.state; $('#dstate').className = 'm ' + pulse.state; $('#dp').textContent = `risk ${(pulse.info.p15 ?? 0).toFixed(2)}`; 
}, 1000);
