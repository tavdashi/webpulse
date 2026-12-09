# Experiments

## What is simulated
`core/sim.js` (`runTrace`) models one user on one trace: every 6 s the user opens a 150 kB job (10% random jumps) and every 45 s saves a note. Transfers are paced by the trace's bandwidth and latency (latency for real traces is **modelled** from capacity: 40 ms + 300/(Mbps + 0.05)). Every system sees the same trace, the same seed (jitter and user actions) and the same starting state. 30 seeds; 95% CI by normal approximation.

Three kinds of evidence are kept apart: **synthetic scenarios**, **real-trace replay** (public cellular traces; fetched by `node bench/fetch-traces.mjs`, not redistributed), and **real-world measurement: none**.

**Model v2 (this version)** adds link *contention*: an open that overlaps active prefetch gets a fair share of the link (coordinated allocation allows at most 2 concurrent streams; the uncoordinated ablation up to 6). It also adds edit-loss and edit-delay metrics. Numbers are therefore not comparable with model v1. Setting `contention:false` reproduces v1 exactly (checked on 76 values).

## Systems compared
| System | What it is / removes |
|---|---|
| Naive | No cache, no edit queue |
| Reactive PWA (B1) | Caches what was opened; persistent edit queue replayed on a 5 s timer |
| WebPulse | Full engine |
| - no network forecast | Network risk is purely reactive (only the current regime is known) |
| - no demand prediction | Nothing speculative to prepare (network forecast, tier and sync still run) |
| - no uncertainty handling | Median bandwidth instead of the pessimistic bound; no ACI |
| - no coordinated allocation | Same forecasts, top-k prefetch with no byte, memory, CPU, request or reserve limits and up to 6 streams |
| - no precursor, - no ACI | Single-component ablations |
| + self-distrust gate | Experimental trust gate on |

Edit metrics: Naive makes one attempt and loses the edit if the link is down. Reactive and WebPulse persist and replay. "Edit delay" averages only delivered edits (so Naive's 0.0 is not a benefit).

## Reproduce
```
npm test                       # unit tests (36)
node bench/fetch-traces.mjs    # optional: real traces
npm run bench                  # benchmark -> bench/results.{md,json}, docs/ABLATIONS.md
python3 test/e2e_home.py       # homepage end to end (needs playwright; serve the repo on :8124)
python3 test/e2e_offline.py    # offline durability and recovery
```
Or use the Counterfactual Replay section on the site for one trace and seed.

## Findings (see docs/ABLATIONS.md for all numbers; star marks differences beyond the CI)
1. **Dual forecast.** Network forecast alone ("no demand prediction") equals the reactive PWA for opens: it has nothing to prepare. Demand forecast alone ("no network forecast") recovers most of the benefit; adding the network forecast gives a further large gain only where degradation ramps (synthetic tunnel and commute) and no gain on abrupt outages or on the three real traces. The combined system is therefore *complementary on ramps* and *redundant elsewhere*; it is not uniformly better.
2. **Where the network forecast comes from.** "- no precursor" and "- no network forecast" give the same results in the ramp scenarios: the early-warning value is in the precursor term.
3. **Coordinated allocation** reduces bytes and waste in every scenario and improves success on the volatile synthetic trace and the T-Mobile real trace; elsewhere the byte budget rarely binds and success is unchanged.
4. **Uncertainty handling** (pessimistic bound) saves a few MB with no loss in success; it does not improve success.
5. **ACI** changes interval coverage only.
6. **Self-distrust gate**: saves bytes, loses a few points of degraded success on commute and congested. Left off by default.
7. **Costs.** Preparation moves roughly 3x the bytes of a reactive PWA and a large fraction is never used.
8. **Planner defect found and fixed during this work.** The old planner respected the byte budget but could start 29 jobs in one second in Prepare and up to 10 on recovery. Two new limits (new transfers per tick by state, and transfers in flight) cap this; the effect on task success was within noise (tunnel degraded 77% to 76%).

## Limitations of the experiments
Single synthetic user whose browsing matches the app's prior; latency is modelled for real traces; some real traces have few degraded seconds (small degraded subsets, wide CIs); one scenario family; no conflict-resolution workload; no field data.
