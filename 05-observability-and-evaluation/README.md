# 05 — Observability and evaluation

How we know the system works, find out quickly when it doesn't, and turn every failure into a test.

```mermaid
flowchart LR
  P[Production traffic] --> T["Traces (e.g., Langfuse)"]
  T --> M["Metrics + SLO alerts"]
  T --> OE["Online eval: sampled, async LLM judge"]
  U[User feedback] --> RQ
  OE --> RQ[Human review queue]
  RQ --> GS[(Golden dataset)]
  CH["Change: prompt, model, chunking, index, threshold"] --> CI[Offline eval in CI]
  GS --> CI
  CI -- pass --> DEP[Deploy] --> P
  CI -- regression --> X([Block merge])
```

## Docs

| Doc | Summary |
|---|---|
| [Tracing](tracing.md) | One trace per request, one span per stage, with scores, IDs and versions |
| [Golden dataset](golden-dataset.md) | The versioned test set: composition, size, sources and upkeep |
| [Offline evaluation](offline-evaluation.md) | Metrics per layer, LLM-as-judge done right, and the CI gate |
| [Online evaluation](online-evaluation.md) | Reference-free quality signals on sampled production traffic |
| [Metrics and alerting](metrics-and-alerting.md) | SLIs, burn-rate alerts and the alert catalog |
| [Feedback loop](feedback-loop.md) | Attribute each failure to a stage, fix it, and add it to the golden set |
| [Continuous improvement](continuous-improvement.md) | The flywheel: data assets to grow, fine-tuning order, recalibration and safe rollout |

## Offline vs online

| | Offline evaluation | Online evaluation |
|---|---|---|
| Data | Golden dataset with references and expected sources | Live traffic, no references |
| When | Every change (CI), nightly | Continuously, on a sample |
| Metrics | Recall@k, answered precision, faithfulness, correctness, safety | Faithfulness, relevance, abstention, feedback, behavior signals |
| Purpose | **Gate**: prevent regressions | **Monitor**: detect drift and unknown failures |
| On the request path? | No | No (async) |

Neither goes on the request path. The only quality decision made inline is the [sufficiency gate](../02-serving/sufficiency-gate.md) plus the [output guardrails](../02-serving/output-guardrails.md).
