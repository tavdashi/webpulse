# Novelty analysis: what WebPulse contributes, and what it does not

Read with `docs/RELATED_WORK.md` (prior-art matrix, including the closest patent family). **Scope of this analysis:** it rests on the sources listed in RELATED_WORK.md and on the author's knowledge. It is not a systematic literature or patent search, and it makes no "first" claim. Anyone relying on novelty (for example for a patent or a paper) must do their own search.

## 1. What existing approaches already do
| Area | Existing work (examples) | What it covers |
|---|---|---|
| Next-resource prediction + prefetch | Guess.js, Quicklink, TF.js predictive prefetching, Markov prefetching literature | Predict what the user opens next; fetch it early |
| Adaptive serving | Network Information API, `adaptive-serving` patterns | Pick resource quality from the *current* connection hint |
| Offline-first | Service Workers, Workbox, Background Sync | Reactive caching strategies, replay queues |
| Throughput prediction | Sprout (NSDI 2013), RobustMPC, CS2P | Forecast capacity; hedge with a pessimistic bound (mostly video / transport) |
| Online calibration | Adaptive Conformal Inference (Gibbs & Candès 2021) | Keep prediction intervals calibrated under shift |
| Outage-aware precaching | US 9,058,324 B2 family | Predict connectivity loss from context, precache, degrade quality |

## 2. What they do not adequately address (the gap WebPulse targets)
1. Prefetchers rarely know the *network is about to fail*; adaptive-serving rarely knows *what the user needs next*. Each half is usually used alone.
2. Prefetch is usually *unbudgeted*: it can compete with foreground traffic, and nothing bounds a burst when the link recovers.
3. Few open systems report **ablations**: which part of a "predictive" stack actually helps, and which only costs bytes.
4. Forecast reliability is rarely fed back into the decision (a predictor that is *wrong lately* keeps acting aggressively).

## 3. What WebPulse contributes (system level, defensible)
**One decision loop in which two forecasts and one multi-limit budget jointly determine what the app does.**

- **Dual forecast.** (a) A network-degradation *risk score* (regime Markov chain + CUSUM-style precursor) and (b) a user-demand predictor (app prior + learned transitions + learned navigation offset). Neither alone produces a preparation decision: the demand forecast says *what* is worth fetching, the network forecast says *how much* may be spent and *when*.
- **Coordinated Resilience Budget with authority.** `Pulse.planAll` is the single place where prefetch, queued-edit replay (raw/gzip), photo compute placement, media tier and background sync are decided against **six limits**: network bytes, cache memory, CPU ms, request capacity, new transfers per tick, transfers in flight. Cached and in-flight work is deducted first; failed work releases its reservation; the page executes `lastPlan`, so the displayed decisions are the executed ones.
- **Uncertainty-aware behaviour.** A pessimistic, ACI-calibrated bandwidth bound sizes the budget; an optional **self-distrust gate** scores the engine's own past warnings (past data only) and, when they keep failing, blocks Prepare and shrinks the speculative budget. *This gate is experimental and off by default because the evidence is mixed (section 5).*
- **Counterfactual Replay.** The same deterministic simulator (`core/sim.js`) is used by the Node benchmark and by the website. For one trace and seed, ten strategies run side by side, and per-second internal state (state, risk, trust, what was prepared) can be inspected. This turns "it helps" into something a reviewer can re-run.

## 4. Established versus original
| Part | Status |
|---|---|
| Markov regime chain, CUSUM-style precursor, EWMA | Established techniques, applied here |
| Adaptive Conformal Inference update | Established (Gibbs & Candès); applied to the bandwidth lower bound |
| Service Worker caching, IndexedDB queue, idempotency keys, gzip | Established web practice |
| Value-per-byte greedy selection | Standard greedy knapsack heuristic |
| Joint use of both forecasts under one six-limit planner with deduct-first accounting and per-tick start caps | **Engineering contribution of this project** (system integration, not a new algorithm) |
| Self-distrust gate | Simple original mechanism; **not shown to help** |
| Shared-simulator counterfactual replay + ablation suite | **Engineering contribution** (reproducibility) |

Nothing here is claimed as a new algorithm. The claim is the integration and the evidence about it.

## 5. How the contribution is verified (and what the evidence says)
All numbers are in `docs/ABLATIONS.md` (generated from `bench/results.json`). Summary of what is **supported**, **not supported**, and **mixed**:

- **Supported:** preparation beats a strong reactive PWA by a wide margin on every synthetic scenario and every replayed real trace, in degraded-period task success. Costs are reported: roughly 3x the bytes and a large share wasted.
- **Supported (modest):** coordinated allocation versus uncoordinated top-k prefetch reduces bytes and wasted prefetch in every scenario and improves task success on the volatile synthetic trace and on the T-Mobile real trace (largest, most degraded trace).
- **Supported (synthetic only):** the network forecast adds substantial degraded-period success where degradation ramps (tunnel, commute: about +22 to +26 points).
- **Not supported:** on the three real traces the network forecast did **not** change task success (it added bytes). On abrupt outages (lift, flapping) it cannot help. In the ablations the forecast's benefit comes from the precursor term, not the Markov chain.
- **Not supported:** ACI does not change task success; it changes interval coverage.
- **Mixed / experimental:** the self-distrust gate saves a few MB but costs a few points of degraded success on commute and congested; neutral elsewhere.
- **Caveat on the demand forecast:** the simulated user mostly walks jobs in order, which the app-declared prior (n to n+1) predicts well. Demand-prediction gains are therefore an upper bound for this synthetic user, not a field result.

## 6. What would strengthen the claim
Field traces from real sessions; real user navigation logs; a randomized A/B on a live app; a systematic patent and literature search.
