// Scripted network "weather". Each returns {bw Mbps, rtt ms, out?} for second t. Shared by lab server and bench.
const G = { bw: 8, rtt: 40 }, O = { bw: 0, rtt: 5000, out: true };
const ramp = k => ({ bw: 8 - 7.7 * k, rtt: 40 + 560 * k });
globalThis.WP_SCN = {
  steady: () => G,
  tunnel: t => { t %= 90; if (t < 20) return G; if (t < 30) return ramp((t - 20) / 10); return t < 60 ? O : G; },
  lift: t => { t %= 70; return t >= 30 && t < 45 ? O : G; },                       // abrupt, no precursor
  congested: t => { t %= 100; const k = t < 60 ? t / 60 : t < 80 ? 1 : 0; return { bw: 8 - 7.8 * k, rtt: 40 + 500 * k }; },
  volatile: t => { t %= 100; const v = t % 14 < 7 ? 2.2 : .7; if (t < 35 || t >= 70 && t < 100) return t >= 70 && t < 100 ? { bw: v, rtt: 120 } : { bw: v, rtt: 120 }; if (t < 45) { const k = (t - 35) / 10; return { bw: .6 - .3 * k, rtt: 150 + 450 * k }; } return t < 70 ? O : G; },   // low, noisy bandwidth: the byte budget binds
  flapping: t => (t % 10 < 6 ? G : O),
  commute: t => { t %= 120; if (t < 35) return G; if (t < 45) return ramp((t - 35) / 10); if (t < 70) return O; return t < 85 ? { bw: .5, rtt: 300 } : G; },
};
