# WebPulse
### Predictive Network Resilience Through Intelligent Resource Coordination

<p align="center">
  Anticipate network degradation. Prepare before disruption. Keep applications usable.
</p>

<p align="center">
  [Live Demo](https://tavdashi.github.io/webpulse/) · [Source Code](https://github.com/tavdashi/webpulse)
</p>

---

## 01. Overview

Modern web applications are built around an assumption: the network will be available when it is needed.

In reality, connectivity is unpredictable. Networks fluctuate, bandwidth drops, latency increases, requests fail, and devices move between different connectivity conditions. Most applications respond only after these problems have already affected the user.

WebPulse explores a different approach.

**WebPulse is a predictive network resilience system that attempts to anticipate connectivity degradation, estimate what a user is likely to need next, and prepare application resources before they become unavailable.**

Instead of treating network failures as isolated events, WebPulse treats resilience as an ongoing decision-making problem.

It observes network conditions, forecasts short-term risk, estimates upcoming resource demand, and coordinates actions such as prefetching, caching, bandwidth allocation, and offline preparation. When connectivity deteriorates, the application can continue operating with resources already available locally. When the network recovers, queued operations can be synchronized.

The objective is not simply to make an application work offline. It is to reduce the amount of disruption a user experiences in the first place.

**Live application:** https://tavdashi.github.io/webpulse/

---

## 02. The Problem

Most web applications use reactive network strategies.

A typical application follows a sequence like this:

1. A user requests a resource.
2. The application sends a network request.
3. The request becomes slow or fails.
4. The application displays an error, retries, or falls back to cached content.
5. The user waits or loses functionality.

These approaches are useful, but they begin responding after a problem has already occurred.

There is an opportunity to move beyond this model.

What if an application could recognize early signs of network deterioration, estimate what the user is likely to request next, and prepare the necessary resources while connectivity is still available?

That is the central question behind WebPulse.

---

## 03. The Core Idea: Predictive Resilience

WebPulse approaches network resilience through three connected capabilities:

- **Network prediction:** Estimate the likelihood and severity of upcoming connectivity degradation.
- **User-demand prediction:** Estimate which resources or application actions are likely to be needed next.
- **Resource coordination:** Decide how available network, cache, processing, and request capacity should be used to prepare for possible disruption.

These capabilities feed into a unified decision process.

Rather than independently triggering every possible optimization, WebPulse attempts to coordinate preparation according to predicted risk, expected demand, uncertainty, and available resources.

This is the central architectural idea behind the project.

---

## 04. Technical Innovation

WebPulse is built around a system-level contribution: bringing predictive network intelligence, demand estimation, resource negotiation, offline continuity, and counterfactual evaluation into one application-level resilience controller.

The individual techniques used by the system have foundations in existing research and engineering. The focus is on how they are combined, coordinated, evaluated, and exposed as an operational decision system.

### 4.1 Dual-Forecast Decision Engine

A network forecast alone is not enough.

Knowing that connectivity may deteriorate does not tell an application which resources are worth preparing. Similarly, predicting user demand without understanding network conditions can lead to unnecessary transfers.

WebPulse therefore considers two connected forecasts:

**A. Network-risk forecasting**

The system observes network-related signals and estimates the possibility of upcoming degradation.

Its forecasting pipeline incorporates:

- Historical network observations.
- Short-term trend estimation.
- Regime-based network modelling.
- Change detection using CUSUM-style techniques.
- Risk estimation and uncertainty-aware calibration.

The purpose is to identify developing conditions that may justify preparation before a disruption becomes severe.

**B. User-demand forecasting**

The second forecasting path estimates what the user may need next.

Rather than preparing every available resource, WebPulse uses application interaction patterns and observed transitions to estimate likely upcoming demand.

This allows preparation to be more selective and context-dependent.

The two forecasts are considered together:

- Network risk indicates how urgently preparation may be needed.
- Demand prediction indicates what may be worth preparing.
- Resource availability determines what can realistically be prepared.

This dual-forecast design is an important part of WebPulse's approach.

### 4.2 Shared Resilience Budget

Predictive preparation creates a resource-allocation problem.

Prefetching more resources may improve availability during an outage, but it can also consume bandwidth, cache memory, CPU time, and request capacity. Aggressive preparation can therefore make the application less efficient.

WebPulse addresses this through a **Shared Resilience Budget**.

Instead of allowing each optimization to consume resources independently, the planner considers multiple constraints together:

| Resource constraint | What it controls |
|---|---|
| Network-byte budget | How much data can be transferred |
| Cache-memory budget | How much local storage can be used |
| CPU-time budget | How much processing can be allocated |
| Request-capacity budget | How many requests can be handled |
| New-transfer limit | How many new transfers can begin |
| In-flight transfer limit | How many transfers can run simultaneously |

The planner evaluates preparation actions against these constraints and records alternatives and decision reasons.

This makes resource allocation an explicit part of resilience rather than an afterthought.

The goal is to prioritize useful preparation while avoiding uncontrolled prefetching and resource exhaustion.

### 4.3 Uncertainty-Aware Preparation

Predictions are not guarantees.

A system that acts too confidently on uncertain forecasts can waste resources, prepare irrelevant content, or make poor decisions during unexpected network changes.

WebPulse explores uncertainty-aware decision-making through calibrated prediction and adaptive safety margins.

Its design incorporates Adaptive Conformal Inference (ACI)-style calibration to help account for changing prediction errors.

The broader principle is that preparation should depend not only on the predicted risk, but also on how much confidence the system should place in that prediction.

This is particularly important in dynamic environments where network behaviour can change quickly.

### 4.4 Counterfactual Resilience Replay

A resilience system should be evaluated against alternatives, not just shown working in isolation.

WebPulse includes a Counterfactual Replay environment that allows different strategies to be evaluated against the same simulated network conditions.

The replay system uses a shared simulation model so that strategies can be compared under consistent conditions.

It supports comparison across multiple approaches, including reactive and predictive strategies, as well as alternative configurations and ablations.

This makes it possible to investigate questions such as:

- Does early preparation improve task completion?
- How much additional bandwidth does prediction consume?
- Which parts of the system contribute to the observed result?
- Does network forecasting help in every scenario?
- When does proactive preparation become wasteful?
- What happens when the forecast is wrong?

The goal is to make the system's trade-offs observable and testable rather than relying on a demonstration alone.

### 4.5 Decision Ledger

WebPulse also emphasizes explainability at the system level.

Its Decision Ledger records important decisions and their associated reasoning.

This helps connect a visible application behaviour to the underlying engine:

- What did the system observe?
- What risk did it estimate?
- Which resources did it prioritize?
- Why was an action accepted or rejected?
- Did preparation actually help?

This provides a more inspectable account of system behaviour than a simple status indicator.

---

## 05. System Architecture

WebPulse separates observation, decision-making, and execution.

```text
                 ┌─────────────────────────┐
                 │       Application       │
                 │                         │
                 │  User Interface         │
                 │  User Interaction       │
                 │  Resilience Field       │
                 └────────────┬────────────┘
                              │
                              ▼
                 ┌─────────────────────────┐
                 │      Engine Worker     │
                 │                         │
                 │  Network Observation   │
                 │  Network Forecast      │
                 │  Demand Forecast       │
                 │  Risk Assessment       │
                 │  Resource Planning     │
                 └────────────┬────────────┘
                              │
                              ▼
                 ┌─────────────────────────┐
                 │   Shared Resilience    │
                 │        Budget          │
                 │                         │
                 │  Resource Constraints  │
                 │  Action Prioritization │
                 │  Decision Reasoning    │
                 └────────────┬────────────┘
                              │
                              ▼
                 ┌─────────────────────────┐
                 │  Service Worker Broker │
                 │                         │
                 │  Cache Management      │
                 │  Offline Handling      │
                 │  Request Interception  │
                 │  Queued Operations     │
                 │  Recovery and Sync     │
                 └────────────┬────────────┘
                              │
                              ▼
                 ┌─────────────────────────┐
                 │      Network Layer     │
                 │                         │
                 │  Requests              │
                 │  Connectivity Changes  │
                 │  Resource Transfers    │
                 └─────────────────────────┘

             Weather Lab → Network Conditions
             Counterfactual Replay → Evaluation
```

The architecture separates three important responsibilities:

**Observation and prediction:** The engine interprets available network and application signals.

**Planning:** The resilience planner evaluates potential actions against predicted demand, risk, uncertainty, and resource constraints.

**Execution:** The Service Worker and browser storage mechanisms support caching, offline access, request handling, and recovery.

This separation makes the system easier to reason about, test, and extend.

---

## 06. Resilience State Machine

WebPulse models network resilience as a changing process rather than a simple online/offline switch.

Its operational states include:

| State | Purpose |
|---|---|
| Healthy | Normal network operation |
| Watch | Potential deterioration is being monitored |
| Prepare | Resources are being prepared proactively |
| Degraded | Connectivity is impaired |
| Offline | Network access is unavailable |
| Recovering | Connectivity has returned and queued work can be reconciled |

The state machine provides a structure for coordinating preparation and recovery.

For example, a transition into a preparation state can trigger resource prioritization before the application becomes fully disconnected.

When connectivity returns, recovery mechanisms can process queued operations and restore consistency.

---

## 07. Offline Continuity and Recovery

Offline support is often treated as a fallback feature. WebPulse treats it as part of the larger resilience lifecycle.

The system uses browser capabilities to support:

- Service Worker-based request interception.
- Cache API for locally available resources.
- IndexedDB for persistent client-side data and queued operations.
- Offline application loading.
- Deferred operations when connectivity is unavailable.
- Synchronization attempts after connectivity returns.

This is important because network resilience is not only about surviving the moment connectivity disappears.

A useful system must also consider what happens to user activity during that period and how the application returns to a consistent state afterward.

WebPulse therefore considers both disruption and recovery.

---

## 08. Weather Lab and Interactive Resilience Field

WebPulse includes an interactive environment for exploring network behaviour.

### Weather Lab

The Weather Lab provides a way to experiment with different network conditions and observe how the system responds.

It helps demonstrate scenarios such as:

- Gradual bandwidth deterioration.
- Increasing latency.
- Unstable connectivity.
- Sudden disconnection.
- Network recovery.

This makes it possible to explore the relationship between changing network conditions and the system's decisions.

### Resilience Field

The Resilience Field provides a visual representation of system activity.

It connects the underlying resilience process to an interactive interface, helping users understand changes in network conditions, preparation, and system behaviour.

The visual layer is intended to represent the operation of the system rather than simply decorate a dashboard.

### Counterfactual Replay

The replay environment makes it possible to inspect how alternative strategies behave under comparable simulated conditions.

Together, these components make WebPulse both an operational prototype and an environment for studying predictive resilience.

---

## 09. Evaluation and Experimental Approach

A predictive system should be evaluated on outcomes and trade-offs, not just on whether its predictions look convincing.

WebPulse includes benchmarking and replay-based evaluation to examine the effects of proactive preparation.

The evaluation considers several dimensions:

| Metric | What it measures |
|---|---|
| Task success | Whether application tasks complete |
| Degraded-network success | Task completion during impaired connectivity |
| Failed requests | Requests that fail during execution |
| Latency | Time required to complete operations |
| Data transferred | Network overhead introduced by preparation |
| Forecast quality | How well predictions correspond to observed conditions |
| Calibration | Whether prediction uncertainty is appropriately represented |
| Preparation waste | Resources spent on content that is not needed |
| Recovery time | How quickly normal operation resumes |
| Consistency | Whether queued operations are reconciled successfully |

The project also includes comparisons between different strategies and ablation experiments intended to investigate the contribution of individual components.

Importantly, WebPulse does not assume that every predictive mechanism improves every outcome.

For example, forecasting may provide limited benefit when a network failure happens without an observable warning signal. Proactive preparation may also increase bandwidth consumption compared with a purely reactive application.

These trade-offs are part of the problem being studied.

The purpose of the experiments is to understand where predictive resilience helps, where it does not, and what costs it introduces.

**Experimental note:** Simulation and trace replay are not equivalent to a real-world field trial. Results from simulated conditions should be interpreted within the limits of the model and evaluated scenarios.

---

## 10. What Makes WebPulse Different?

WebPulse is not simply a network-speed monitor, an offline-first application, or a predictive prefetching demo.

Its main contribution is the attempt to coordinate several traditionally separate capabilities within one resilience-oriented decision process.

| Conventional approach | WebPulse approach |
|---|---|
| React after requests fail | Prepare using estimated network risk |
| Prefetch based only on fixed rules | Consider predicted user demand |
| Optimize each resource independently | Coordinate actions through shared constraints |
| Treat forecasts as certain | Consider uncertainty and calibration |
| Treat offline mode as a fallback | Include preparation, continuity, and recovery |
| Demonstrate one strategy | Compare alternatives through replay |
| Show a status indicator | Record decisions and their reasoning |

The novelty should be understood at the system-integration and decision-coordination level, rather than as a claim that the underlying algorithms or browser APIs were invented by this project.

The central research direction is:

**Can an application become more resilient by jointly predicting network risk and user demand, then coordinating preparation under explicit resource and uncertainty constraints?**

WebPulse is an implementation and experimental exploration of that question.

---

## 11. Technology Stack

WebPulse uses browser-native technologies and a lightweight JavaScript architecture.

| Technology | Role |
|---|---|
| HTML5 | Application structure |
| CSS3 | Interface and visual presentation |
| JavaScript | Application logic and resilience engine |
| Web Workers | Background computation |
| Canvas API | Interactive visual rendering |
| Service Workers | Request interception and offline behaviour |
| Cache API | Local resource caching |
| IndexedDB | Persistent client-side data |
| Web APIs | Browser and network capabilities |
| Node.js | Development and benchmarking |
| Playwright | Browser-based testing |
| Git and GitHub | Version control and hosting |
| GitHub Actions | Automated testing and CI |

The application is designed around browser-native capabilities without requiring a large application framework.

---

## 12. Running Locally

Clone the repository:

```bash
git clone https://github.com/tavdashi/webpulse.git
cd webpulse
```

For a simple local development server, use Python:

```bash
py -m http.server 8124
```

Then open:

```text
http://localhost:8124
```

Service Workers require a secure context, which includes `localhost` and HTTPS.

### Running tests

If Node.js is installed:

```bash
npm install
npm test
```

### Running benchmarks

```bash
npm run bench
```

Refer to the repository's package scripts and documentation for the exact development and testing requirements.

---

## 13. Project Limitations and Future Work

Predictive network resilience is a difficult problem because network behaviour and human activity are both uncertain.

There are several areas that deserve further investigation:

- Evaluating demand prediction against more varied and unpredictable user behaviour.
- Improving forecast performance under abrupt and unannounced network failures.
- Studying the effect of calibration and uncertainty on actual task outcomes.
- Improving coordination between prefetching, cache policy, and eviction.
- Expanding evaluation across more network traces and usage patterns.
- Conducting real-world measurements on different devices and connectivity conditions.
- Investigating the balance between task success, bandwidth overhead, and local resource consumption.

These are not merely implementation details. They are central research questions for any system attempting to make applications resilient to unpredictable connectivity.

---

## 14. Project Philosophy

WebPulse is built around a simple idea:

**A resilient application should not wait for a failure to decide what matters.**

It should understand its environment, anticipate what may happen, prepare what is useful, preserve important user activity, and recover intelligently when conditions improve.

The broader motivation is to make web applications more dependable in environments where connectivity cannot be taken for granted.

This matters for mobile users, field workers, remote environments, unreliable infrastructure, and anyone who depends on web applications while moving between changing network conditions.

WebPulse explores how predictive intelligence and coordinated resource management can move applications from reactive failure handling toward proactive resilience.

---

<p align="center">

**WebPulse — Prepare for the network you might have, not just the network you have now.**

</p>

<p align="center">
  Live: https://tavdashi.github.io/webpulse/
</p>
