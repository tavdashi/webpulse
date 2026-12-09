# Related work, comparison matrix, attribution and the contribution WebPulse can actually support

> **v2 note:** the planner now has six limits (adds new transfers per tick and transfers in flight); where this document says "four budgets" read "four resource budgets plus two rate limits". Current ablation numbers are in `ABLATIONS.md`; see `NOVELTY.md` and `EXPERIMENTS.md`.

WebPulse does **not** claim to have invented predicting connectivity loss, predicting user needs, prefetching/precaching, adaptive media quality, offline caching or deferred sync. Each has prior art, including patent literature. This document states what overlaps, what the implementation adds, and what remains a limitation.

## The closest prior art: the "predictive precaching based on context" patent family

WO2014052841A1, EP2901333A1 and US20140095943A1 (granted as US 9,058,324 B2, "Predictive precaching of data based on context") belong to one family. As described in the titles, abstracts and claim summaries I reviewed, the family covers predicting a connectivity outage from contextual data (such as location, coverage information and connectivity history), identifying the application(s) affected, precaching content before the outage, and adapting streaming behaviour. It also covers sizing what to precache from the predicted outage and the available bandwidth.
Sources: https://patents.google.com/patent/US9058324 · https://data.epo.org/gpi/EP2901333A1 · https://patents.justia.com/patent/20140095943.
**Overlap with WebPulse, stated plainly:** "predict an outage, then precache, sized from bandwidth × time, and degrade media quality" is the same *idea*. WebPulse's byte budget (planning window × pessimistic bandwidth × (1 − reserve)) is a close cousin of the sizing step. **Differences that the code supports:** WebPulse is a browser-resident controller using only *in-band* measurements available to a web page (probe RTT/throughput, timeouts), not location or coverage-map context; it works per web application through a service worker; it coordinates more actions through one planner with four separate budgets; and it is evaluated openly against a strong reactive PWA with ablations and negative results. I have not analysed the claims in detail and this is not legal advice. Read the claims yourself, and consider asking a patent professional before any commercial use or claim of freedom to operate.
Other items that surfaced in the same search and were **not reviewed in detail**: US 9,578,495 (handling impaired wireless connection), US 8,799,494 (application streaming proactive failover), and the TANGO paper (SRDS 2016) https://engineering.purdue.edu/dcsl/publications/papers/2016/final_tango_srds16_submitted.pdf.

## Comparison matrix

| # | Existing system / research | What it already does | What WebPulse does differently | Genuinely implemented here | Remaining limitation |
|---|---|---|---|---|---|
| 1 | Patent family above (Intel; US 9,058,324 B2) | Predicts outages from context, identifies affected apps, precaches, adapts streaming | In-band browser measurements only; web-app level; one planner over prefetch, quality, sync, compression, compute placement | `core/engine.js` (Forecaster, `planAll`), `sw.js` broker | Idea overlap is real; no location/coverage prior; claims not legally analysed |
| 2 | Guess.js / web.dev predictive prefetching https://web.dev/articles/predictive-prefetching | Predicts the next page from navigation data and prefetches | Adds a *network-risk* forecast and a shared byte budget; learns a navigation *offset* that adapts to route changes | `Need` (prior + learned + offset), measured top-1 accuracy | Single-user, in-memory; routes are simulated, not real user data |
| 3 | TensorFlow.js predictive prefetching https://www.tensorflow.org/js/tutorials/applications/predictive_prefetching | Next-page prediction in a service worker, gated by a connection-speed check | Uses forecast risk and an explicit budget instead of a static speed gate | Same as above | No ML model for demand; simple counts |
| 4 | web.dev adaptive serving; Network Information API https://web.dev/adaptive-serving-based-on-network-quality · https://developer.mozilla.org/en-US/docs/Web/API/NetworkInformation | Chooses resources from current connection hints | Own probes (works without the Chromium-only API); acts *before* a predicted drop | Sense loop in `app.js` | Probes cost bytes/battery; no cross-browser testing beyond Chromium |
| 5 | Service Worker / Workbox https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API · https://developer.chrome.com/docs/workbox | Reactive caching strategies, background-sync queues | Baseline in the benchmark imitates this style; WebPulse adds forecast-driven preparation | `sw.js` (both modes), persistent queue, idempotent replay | Baseline is a model, not Workbox itself |
| 6 | RobustMPC, Yin et al. (SIGCOMM 2015) https://xia.cs.cmu.edu/resources/Documents/Yin_sigcomm15.pdf | Harmonic-mean throughput prediction with a hedging discount for video bitrate control | Borrows the pessimistic-bound idea; extends control to non-video resources | Pessimistic bandwidth bound (ACI-adjusted quantile) | No MPC optimisation; heuristic planner |
| 7 | CS2P, Sun et al. (SIGCOMM 2016) https://researchers.mq.edu.au/en/publications/cs2p-improving-video-bitrate-selection-and-adaptation-with-data-d/ | Stateful, data-driven throughput prediction learned across sessions | A tiny online regime Markov chain for one user | `Forecaster.T` transitions | Far simpler than CS2P; not trained on corpora |
| 8 | ACI, Gibbs & Candès (NeurIPS 2021) https://arxiv.org/abs/2106.00170; Zaffran et al. (ICML 2022) https://arxiv.org/abs/2202.07282 | Online adjustment of prediction-interval level under distribution shift | Applies the update rule to the bandwidth lower bound | `Forecaster.lvl`; coverage measured | Improves coverage in some scenarios; **no measurable task-success gain**; coverage stays below target under regime change |
| 9 | Network traces: Winstein et al. (NSDI 2013) via the Mahimahi repository https://github.com/ravinet/mahimahi/tree/master/traces (GPL-3.0); Riiser et al. https://datasets.simula.no/hsdpa/ | Public cellular capacity traces | Replayed in a separately labelled benchmark | `bench/fetch-traces.mjs`, section 2 of `bench/results.md` | Capacity only: latency is modelled; not redistributed; not field measurements |

## Contribution that the implementation supports

An **application-level predictive resilience controller** whose control loop is explainable end to end:

1. **Network-risk scoring and user-demand prediction in one loop.** Value per byte is `P(need) × criticality`; the byte budget comes from the network forecast and an explicit reserve.
2. **One planner, four separate budgets** (network bytes, cache memory, CPU ms, request capacity; never converted into each other). Actions evaluated in one pass: background sync, queued-edit replay (with a gzip variant), photo compute placement, media quality and prefetch. Committed resources (cached jobs, in-flight requests) are deducted first.
3. **An explicit preparation lifecycle** (requested → downloading → confirmed or failed → used) with outcomes confirmed by the service worker; only confirmed jobs count as prepared or "saved".
4. **Offline continuity:** persistent queue, idempotent replay, reload survival, recovery sync.
5. **Transparency:** every action has cost, benefit, priority, eligibility, rule, decision, status and reason; the Decision Ledger shows observation → forecast → decision → execution → result; measured, forecast, estimate and unavailable values are visually distinct.
6. **Open evaluation:** a reactive-PWA baseline, ablations, 30 seeds with confidence intervals, forecast-quality diagnostics, and a separately labelled real-trace replay, including the costs and negative findings.

### Where the planner is and is not "complete"
Coordinated through the shared planner and executed from its decisions: prefetch selection and sizes, background sync (deferred when degraded), queued-edit replay and its gzip choice, photo compute placement, and the media-quality tier used for sizing. **Not** coordinated: the service worker's own cache strategy switch (it follows the engine state, not a planner budget); cache eviction (none; the memory budget only gates new work); and the benchmark simulates caching/prefetch rather than the full browser.

## Findings that limit the claims (see `bench/results.md`)

- **The risk score is not a calibrated probability.** Mean ECE is about 0.24 and Brier skill versus the base rate is negative in several scenarios. It is therefore called a *risk score* everywhere. The precursor term raises event recall but hurts calibration.
- Precursor detection improves degraded-network task success in tunnel, commute, congested and volatile scenarios. It does nothing for abrupt or flapping outages. On the real T-Mobile UMTS driving trace, disabling the precursor did **not** change task success but removed many false alarms; the benefit there comes from always-warm preparation and learned demand, not from the precursor.
- ACI changes lower-bound coverage but not task success; the byte budget rarely binds, so calibration cannot change which jobs are prepared.
- WebPulse transfers roughly 2.5–3× the bytes of the reactive baseline and wastes some prefetch. That is the price of preparation.
- Real traces are replayed with *modelled* latency; some traces have very few degraded seconds, so degraded-success subsets are small.
- Next-job prediction: the demo prior (n → n+1) is **not learned**. After a route reversal the prior alone scores 0% top-1; the learned offset recovers.
- The time-to-degradation shown is `none within 30 s` when the score never crosses 0.5; the 15 s planning window is a planning choice and is labelled so.
- Engine cost is about 0.06 ms per second, so a Web Worker is not justified by measurement.

## Provenance and licensing
All source in this repository was written for WebPulse. The techniques (EWMA, CUSUM-style detection, a Markov chain, marching squares for isolines, greedy knapsack, the ACI update rule) are standard and attributed above or well known. No third-party code, images, icons or layouts are bundled. Fonts (Space Grotesk, Inter, IBM Plex Mono) load at runtime from Google Fonts under their open licences. Real traces are fetched, not bundled, because of size and the GPL-3.0 repository licence; credit Winstein et al. if you show results from them. Demo imagery is generated by the service worker and labelled illustrative. Check your competition's rules on AI-assisted work and disclose any assistance.
