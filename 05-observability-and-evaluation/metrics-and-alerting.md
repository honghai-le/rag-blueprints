# Metrics and alerting

> **TL;DR** — Define SLIs for quality, latency, safety, freshness and ingestion. Alert on **error-budget burn rate** rather than raw thresholds, with fast windows that page and slow windows that open tickets. Every alert has an owner and a runbook. Any access violation pages immediately.

## Why it matters

LLM observability tools show traces and scores. They don't wake anyone up. Without alerting tied to SLOs:

- A broken Workday sync is found when a user gets last month's org chart.
- A reranker outage silently doubles abstentions for a day.
- Alerts on every latency spike train people to ignore pages.

## The practice

### Service level indicators

| Area | SLI | Target | Source |
|---|---|---|---|
| Quality | Answered precision (offline gate, online estimate) | ≥ 99% | Evals |
| Quality | Online faithfulness (sampled judge) | ≥ 0.99 | Online eval |
| Quality | Abstention rate | Within ±30% of 7-day baseline; ≤ domain ceiling | Traces |
| Latency | p95 end-to-end | ≤ 10 s | Traces |
| Availability | Requests ending in answer or deliberate abstention (not error) | ≥ 99.9% | Traces |
| Safety | Access violations | **0** | Guardrails, audits, golden set |
| Freshness | Sources within `max_staleness` | 100% | Refresh flow |
| Freshness | Deletion time to not-served (canaries) | ≤ SLA | Canary probes |
| Ingestion | Quarantine rate per source | Within baseline | Ingestion traces |
| Ingestion | Queue lag (age of oldest message) per lane | ≤ lane target | Queue metrics |
| Cache | Semantic cache false-hit rate (audited) | ≤ 0.1% | Cache audit |

### Burn-rate alerting

The error budget is `1 − SLO` over a window (e.g., 30 days). The burn rate is how fast you are spending it: a burn rate of 1 uses exactly the whole budget by the end of the window.

Common multiwindow setup (from SRE practice) for request-based SLOs like latency and availability:

| Severity | Burn rate | Long window | Short window | Budget used if it continues |
|---|---|---|---|---|
| Page | 14.4× | 1 h | 5 min | 2% in 1 hour |
| Page | 6× | 6 h | 30 min | 5% in 6 hours |
| Ticket | 1× | 3 days | 6 h | 10% in 3 days |

Both windows must exceed the rate. The short window makes the alert reset quickly once the problem is fixed.

Quality SLIs measured by sampling (online faithfulness) are noisier. Use daily windows and ticket-level alerts, unless the drop is severe.

### Alert catalog

| Alert | Condition | Severity | First response |
|---|---|---|---|
| Access violation | Any confirmed or detected leak | **Sev 1, page** | Disable the affected source or route; investigate the ACL sync |
| Latency burn | p95 SLO burn rate as in the table above | Page / ticket | Check per-stage p95 against budgets |
| Error burn | Availability SLO burn | Page / ticket | Check provider errors, timeouts |
| Faithfulness drop | Daily online faithfulness < 0.97 | Ticket (page if < 0.9) | Check recent deploys, source changes |
| Abstention shift | ±50% vs 7-day baseline for 1 h | Ticket | Retrieval or reranker health, index alias, filter relaxation |
| Empty-retrieval spike | Rate doubles vs baseline | Ticket | Index health, catalog changes, filters |
| Guardrail block spike | Block rate 3× baseline | Ticket | Attack in progress, or a false-positive regression |
| Source sync broken | Last successful sync > `max_staleness` | Ticket to policy owner | Connector auth, API changes, rate limits |
| Reconciliation drift | Drift > threshold for a source | Ticket | Event pipeline bug |
| Deletion canary | Time to not-served > SLA | Page | Tombstone path, cache invalidation |
| Quarantine spike | Rate 3× baseline for a source | Ticket | Template or format change in the source |
| Queue lag | Real-time lane lag > target | Ticket / page | Scale workers, check stuck stages |
| Semantic cache false hits | Audit > 0.1% | Ticket; kill switch available | Raise threshold or disable the layer |
| Cost spike | Cost per request 2× baseline | Ticket | Context size, regenerations, model change |
| LLM provider errors | Error or rate-limit rate > threshold | Page | Failover model or provider |

### Dashboards

1. **SLO overview**: precision estimate, abstention, p95 latency, availability, error budget remaining.
2. **Serving stages**: p95 per stage against budget, cache hit rates, gate decisions, guardrail outcomes.
3. **Ingestion**: throughput, queue lag, quarantine by source, parse confidence distribution.
4. **Freshness**: sync age per source, drift, stale-hit rate, canary timings.
5. **Quality**: online judge scores, feedback, rephrase rate, top abstained query clusters.

### Tooling

Export metrics from your application and tracing tool into your metrics and alerting stack (e.g., Prometheus and Grafana, Datadog), with paging through your on-call tool. Keep LLM-specific drill-down (trace views, prompts, scores) in the LLM observability tool, with links from alerts to the relevant traces.

## Pitfalls

- **Static thresholds on noisy metrics.** Alert fatigue.
- **Alerts without owners or runbooks.**
- **No freshness or deletion alerts.** Data quietly rots.
- **Watching averages** instead of p95 and burn rates.
- **Quality only reviewed in weekly meetings**, never alerted.

## Checklist

- [ ] Every SLI in the table is computed and on a dashboard.
- [ ] Latency and availability use multiwindow burn-rate alerts.
- [ ] Access violations page immediately.
- [ ] Every alert has an owner and a runbook link.
- [ ] Freshness, deletion canary and quarantine alerts exist per source.

## Related

- [SLOs and accuracy](../00-foundations/slos-and-accuracy.md)
- [Tracing](tracing.md)
- [Online evaluation](online-evaluation.md)
- [Freshness policy](../04-knowledge-refresh/freshness-policy.md)
- [Deletion propagation](../04-knowledge-refresh/deletion-propagation.md)
