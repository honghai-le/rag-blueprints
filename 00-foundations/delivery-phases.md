# Delivery phases: what to optimize, and when

> **TL;DR** — Optimize in the order errors flow, and only what you can measure. Start with a baseline and a golden set, then fix accuracy and access control together, then latency and cost, then freshness and scale, then continuous improvement. Every optimization must pass the evaluation gate. Security is never a later phase.

## Why it matters

Teams often optimize what is visible (the prompt, the LLM) instead of where errors come from. A better prompt can't fix a table that was parsed into garbage, and a faster reranker can't recover a chunk that was never retrieved. Optimizing in the wrong order wastes weeks and can make the system worse while looking better on a demo.

## The practice

### 1. Follow the error funnel

Errors flow downstream. Each stage can only lose quality, so **fix the earliest stage that is losing it**:

```mermaid
flowchart LR
  P["Parsing: is the text right?"] --> CH["Chunking: is the answer in one chunk?"]
  CH --> R["Retrieval: is it in the top 50?"]
  R --> RR["Rerank: is it in the top 5?"]
  RR --> G["Gate: do we answer only when we should?"]
  G --> GEN["Generation: is the answer faithful?"]
```

How to find the leaking stage for a failed question:

1. Is the expected source in the index, parsed correctly? If not → **parsing / ingestion**.
2. Is the answer contained in one chunk (or one parent section)? If not → **chunking**.
3. Is the expected chunk in the top 50 candidates? If not → **retrieval** (filters, hybrid weights, query rewrite).
4. Is it in the top 5–8 after reranking? If not → **reranking**.
5. Did the gate answer when it should have abstained, or abstain when evidence was good? → **gate threshold**.
6. Was the right chunk in context but the answer wrong? → **generation** (prompt, model, context order).

This is the same attribution used by the [feedback loop](../05-observability-and-evaluation/feedback-loop.md).

**Accuracy leverage, highest first:** parsing → chunking → retrieval recall → rerank → gate → generation prompt.

**Latency leverage, highest first:** generation (context size, output length, prompt caching, model choice) → number of sequential LLM calls → caching → rerank and retrieval. See [Latency budget](latency-budget.md).

### 2. Where to optimize, and for what

| Step | Optimize for | Main levers | Metric |
|---|---|---|---|
| Parsing | Accuracy | Better parser per format, layout/vision re-parse, confidence thresholds | Parse error rate on a labeled sample; quarantine rate |
| Chunking | Accuracy | Strategy by object type, contextual headers, parent-child | Answer-in-one-chunk rate; recall@50 |
| Enrichment | Accuracy (filters) | Confidence on extracted metadata, glossary | Filter precision on labeled queries |
| Query understanding | Accuracy + latency | One call, small model, few-shot examples, fast path for frequent intents | Route accuracy; rewrite safety; p95 |
| Retrieval | Recall | Hard pre-filters, hybrid BM25 + dense, RRF, soft filters as boosts | Recall@50 |
| Rerank | Precision | Cross-encoder choice, candidate count, calibration, fine-tuning | nDCG@5; precision@5 |
| Gate | Honesty | τ sweep on the golden set | Answered precision vs abstention curve |
| Generation | Faithfulness + latency | Context size (5–8 chunks), citation format, output length, model size | Faithfulness; p95 generation time |
| Output guardrail | Safety + latency | Parallel checks, small judge model | Violation catch rate; p95 |
| Caches | Latency + cost | Exact, semantic (strict), retrieval, embedding | Hit rate; false-hit rate ≤ 0.1% |

### 3. Phases

```mermaid
flowchart LR
  P0["Phase 0: Baseline"] --> P1["Phase 1: Accuracy + access control"]
  P1 --> P2["Phase 2: Latency + cost"]
  P2 --> P3["Phase 3: Freshness + scale"]
  P3 --> P4["Phase 4: Continuous improvement"]
  P4 -.->|"new failure modes"| P1
```

#### Phase 0 — Baseline

- **Build:** golden set v1 (start with ~100 real questions, grow to ≥300 per domain), tracing on every stage, the simplest end-to-end pipeline, offline eval in CI.
- **Exit criteria:** baseline numbers recorded for recall@50, answered precision, abstention rate and p95 latency. Without a baseline, no later change can be proven to help.

#### Phase 1 — Accuracy + access control

- **Build:** parse confidence and quarantine, chunking by object type, CKO with ACL, hard pre-filters, hybrid search, cross-encoder rerank, sufficiency gate, groundedness check, PII tokenization, ownership catalog, negative access tests.
- **Exit criteria:** recall@50 ≥ 95%, answered precision ≥ 99% on the golden set, **zero access leaks** in negative tests.

#### Phase 2 — Latency + cost

- **Build:** single query-understanding call, router (structured questions to SQL), parallel guardrails and searches, context tuning, exact/semantic/retrieval/embedding caches, timeouts and fallbacks per stage.
- **Exit criteria:** p95 ≤ 10 s end to end, with answered precision unchanged (within the golden set's confidence interval).

#### Phase 3 — Freshness + scale

- **Build:** change feeds plus reconciliation, freshness policy and serving-time check, deletion propagation and canaries, cache invalidation, partitioning, quantization, blue/green reindex.
- **Exit criteria:** freshness and deletion SLAs met; reconciliation drift ≈ 0; load test at projected volume within the latency SLO.

#### Phase 4 — Continuous improvement

- **Build:** online evaluation, feedback triage, burn-rate alerts, domain fine-tuning (reranker first), regular recalibration. See [Continuous improvement](../05-observability-and-evaluation/continuous-improvement.md).
- **Exit criteria:** none, this phase never ends. Success looks like a weekly online precision estimate and failure counts trending down by stage.

### 4. Rules that apply in every phase

1. **Every optimization passes the eval gate.** A latency or cost change that lowers answered precision is a regression, not an optimization. See [Offline evaluation](../05-observability-and-evaluation/offline-evaluation.md).
2. **Security ships in Phase 1.** Access control, PII handling and ownership are not features to add later. Retrofitting ACLs means reindexing everything.
3. **One change at a time**, measured against the baseline, so you know which change helped.
4. **Fix the earliest leaking stage first**, even if a later stage is easier to change.

## Pitfalls

- **Prompt tuning first.** It's the cheapest change and usually the lowest leverage.
- **Optimizing latency before accuracy is stable.** Every later accuracy fix will move the latency numbers again.
- **No baseline.** "It feels better" is not a result.
- **Bundling many changes into one release**, then not knowing which one caused a regression.
- **Treating access control as a Phase 3 hardening task.**

## Checklist

- [ ] A baseline exists for recall@50, answered precision, abstention and p95.
- [ ] Each failure is attributed to the earliest stage that lost quality.
- [ ] Each phase has written exit criteria, checked before moving on.
- [ ] Access control and PII handling are part of Phase 1.
- [ ] Every optimization is gated by offline evaluation.

## Related

- [SLOs and accuracy](slos-and-accuracy.md)
- [Latency budget](latency-budget.md)
- [Feedback loop](../05-observability-and-evaluation/feedback-loop.md)
- [Offline evaluation](../05-observability-and-evaluation/offline-evaluation.md)
- [Key design questions](../key-questions.md)
