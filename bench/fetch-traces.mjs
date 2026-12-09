// Downloads real public cellular traces (not bundled: size and licence). Usage: node bench/fetch-traces.mjs
// Source: Mahimahi repository, traces/ (https://github.com/ravinet/mahimahi/tree/master/traces; repository licensed GPL-3.0).
// Traces recorded with the Saturator tool by K. Winstein, A. Sivaraman, H. Balakrishnan, "Stochastic Forecasts Achieve High Throughput and Low Delay over Cellular Networks", USENIX NSDI 2013.
import fs from 'node:fs';
const FILES = ['Verizon-LTE-short.down', 'ATT-LTE-driving-2016.down', 'TMobile-UMTS-driving.down'], dir = new URL('./traces/', import.meta.url);
fs.mkdirSync(dir, { recursive: true });
for (const f of FILES) {
  const r = await fetch(`https://raw.githubusercontent.com/ravinet/mahimahi/master/traces/${f}`); if (!r.ok) { console.error('failed', f, r.status); process.exitCode = 1; continue; }
  fs.writeFileSync(new URL(f, dir), Buffer.from(await r.arrayBuffer())); console.log('downloaded', f);
}
