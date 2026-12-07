# Continuous improvement

> **TL;DR** — Accuracy improves through a flywheel: collect signals from real usage, attribute each confirmed failure to a stage, fix it, add it to the golden set, and grow domain assets (glossary, router examples, labeled pairs with hard negatives). Fine-tune the reranker before the embedding model. Recalibrate thresholds after every model or index change, and ship every change through offline gate → shadow → canary.

## Why it matters

A RAG system doesn't get better by itself. Content changes, users ask new kinds of questions, and models are replaced. Without a deliberate loop, accuracy slowly decays: the golden set stops representing real traffic, thresholds drift out of calibration, and the same failure is fixed twice because nobody wrote a test for it.

The [feedback loop](feedback-loop.md) explains how to triage a single failure. This practice is about the system around it: **which data assets to grow, how to use them, and how to ship improvements safely**.

## The practice

### 1. The flywheel

```mermaid
flowchart LR
  U[Real usage] --> S["Signals: feedback, rephrases, judge scores, abstentions"]
  S --> T["Triage: attribute to a stage"]
  T --> F["Fix: data, parser, chunking, retrieval, rerank, gate, prompt"]
  F --> G["Golden set grows"]
  T --> A["Domain assets grow: glossary, router examples, labeled pairs"]
  A --> M["Tune models and thresholds"]
  G --> GATE{"Offline gate"}
  M --> GATE
  GATE -->|pass| SH["Shadow, then canary"]
  SH --> U
  GATE -->|fail| T
```

### 2. Data assets to grow

| Asset | Where it comes from | What it improves | Cadence |
|---|---|---|---|
| **Golden set items** | Every confirmed failure, plus a monthly sample of real questions | Regression protection; representativeness | Continuous; review monthly |
| **Glossary and synonyms** | Rephrases, zero-result queries, owner input | BM25 recall, query rewriting, enrichment | Weekly |
| **Router examples** | Misrouted questions from triage | Route accuracy; fast-path coverage | Weekly |
| **Labeled query–chunk pairs** | Golden set, reviewed judge results, clicked citations | Reranker and embedding fine-tuning | Monthly batches |
| **Hard negatives** | Chunks the reranker ranked high that reviewers marked irrelevant | Reranker precision (the most valuable training data) | Monthly batches |
| **Content gap list** | Abstained topics, "no answer" feedback | Coverage, handed to content owners | Weekly report |
| **Conflict list** | Questions where retrieved sources disagree | Content quality, handed to content owners | Weekly report |

### 3. Use the signals you already have

| Signal | Strength | Use |
|---|---|---|
| Explicit thumbs down with reason | Strong but sparse | Triage queue |
| Rephrase within 60 s | Medium, implicit | Retrieval and routing failures |
| Online judge: low faithfulness | Medium, needs calibration | Triage queue, generation issues |
| Abstention clusters | Strong for gaps | Content gap list |
| Citation clicks | Weak positive | Candidate positive pairs |
| Copy / no follow-up | Weak positive | Don't use alone |

Implicit signals are noisy. Use them to **prioritize review**, and only add data to training or the golden set after a human confirms it. See [Online evaluation](online-evaluation.md).

### 4. Fine-tuning: in this order

1. **Reranker first.** It has the highest precision leverage, needs relatively little data (a few thousand labeled pairs with hard negatives), and **doesn't require reindexing**: swap the model and you're done.
2. **Embedding model second**, only if recall@50 is the bottleneck after fixing parsing, chunking and hybrid weights. A new embedding model means a full reindex through [blue/green](../04-knowledge-refresh/reindexing-and-migrations.md).
3. **Query-understanding model**, if route accuracy or rewrite quality is limiting and few-shot examples are no longer enough.
4. **Generator last.** Most generation errors are fixed by better evidence or prompts, not fine-tuning.

Rules for any fine-tuning:

- Keep a **held-out test split** that is never used for training, separate from the golden set used for gating.
- Mine **hard negatives** from your own retriever's mistakes, not random chunks.
- Re-check **calibration** after fine-tuning: a new reranker changes the score distribution, so the gate threshold must be re-swept. See [Reranking](../02-serving/reranking.md) and [Sufficiency gate](../02-serving/sufficiency-gate.md).

### 5. Recalibrate after every change

| Change | Recalibrate |
|---|---|
| New reranker or reranker version | Calibration mapping; gate τ |
| New embedding model | Semantic cache threshold; retrieval candidate count |
| New generator or prompt | Faithfulness judge agreement; output guardrail thresholds |
| Large content change (new domain) | Golden set coverage; freshness policies |

### 6. Ship safely

```mermaid
flowchart LR
  C[Change] --> OG{"Offline gate on golden set"}
  OG -->|fail| X([Blocked])
  OG -->|pass| SH["Shadow: run on live traffic, don't serve"]
  SH --> CMP{"Compare with production: judge scores, abstention, latency"}
  CMP -->|worse| X
  CMP -->|"same or better"| CAN["Canary: 5% of traffic"]
  CAN --> MON{"SLOs hold?"}
  MON -->|no| RB["Roll back to previous version"]
  MON -->|yes| FULL[Full rollout]
```

- Every component (prompts, models, thresholds, index) is **versioned**, so rollback is a config change. See [Versioning and lineage](../00-foundations/versioning-and-lineage.md).
- Shadow runs never write to user-visible caches or memory.
- Canary metrics are compared against the control group, not against last week.

### 7. Report the trend monthly

| Metric | Why |
|---|---|
| Answered precision (offline and online estimate) | The main SLO |
| Abstention rate and false abstention rate | Honesty vs helpfulness |
| Failure counts by stage | Shows where to invest next |
| Golden set size and share from real traffic | Is the test still representative? |
| Content gaps closed by owners | Is the content side improving? |
| p95 latency and cost per answer | Improvements must not trade these away silently |

## Pitfalls

- **Training on unreviewed feedback.** Implicit signals contain a lot of noise and some adversarial input.
- **Fine-tuning the embedding model first.** Expensive (full reindex) and often not the bottleneck.
- **Testing on training data.** Without a held-out split, fine-tuning gains are illusory.
- **Forgetting to recalibrate** after a model swap. The gate starts answering or abstaining at the wrong rate.
- **A golden set that stops growing.** It slowly stops representing what users ask.
- **Fixing content problems in the model.** Conflicting or missing documents need their owners, not a better prompt.

## Checklist

- [ ] Every confirmed failure becomes a golden set item.
- [ ] Glossary, router examples and labeled pairs are owned and updated on a cadence.
- [ ] Hard negatives are mined from the system's own mistakes.
- [ ] The reranker is fine-tuned before the embedding model.
- [ ] Thresholds are re-swept after every model or index change.
- [ ] Changes ship through offline gate → shadow → canary, with versioned rollback.
- [ ] A monthly trend report goes to the team and to content owners.

## Related

- [Feedback loop](feedback-loop.md)
- [Golden dataset](golden-dataset.md)
- [Online evaluation](online-evaluation.md)
- [Offline evaluation](offline-evaluation.md)
- [Delivery phases](../00-foundations/delivery-phases.md)
