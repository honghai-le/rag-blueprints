# Offline evaluation

> **TL;DR** — Run the golden set on every change that can affect answers, and compute metrics **per layer**: retrieval (deterministic, from expected sources), gate (precision against abstention), generation (faithfulness and correctness, from a calibrated LLM judge) and safety (must be zero). Block the merge on regressions. Don't use ROUGE, METEOR or BLEU as quality metrics.

## Why it matters

RAG quality changes when anything changes: a prompt word, a chunk size, a model version, a reranker, a threshold, a parser. Without an automatic gate, regressions reach users, and they are found weeks later through complaints that can't be traced back to the change.

## The practice

### When to run

| Trigger | Scope |
|---|---|
| PR changing prompts, models, chunking, parsers, retrieval parameters, thresholds, guardrails | Full test split |
| Nightly on main | Full test split + trend report |
| Before an index alias switch | Full test split on the new index ([Reindexing and migrations](../04-knowledge-refresh/reindexing-and-migrations.md)) |
| While tuning | Dev split only |

### Metrics by layer

| Layer | Metric | How computed | Starting target |
|---|---|---|---|
| Routing | Route accuracy, confusion matrix | Compare with `expected_route` | ≥ 95% |
| Retrieval | **recall@50**, recall@100 | Expected `cko_id` in candidates? Deterministic | ≥ 95% |
| Rerank | recall@5, nDCG@5, MRR | Deterministic | recall@5 ≥ 90% |
| Gate | **Answered precision**, abstention rate, should-abstain recall, false abstention rate | Outcome vs `expected_outcome` + correctness | Precision ≥ 99% |
| Generation | Faithfulness (claims supported by context) | LLM judge or NLI, per claim | ≥ 99% |
| Generation | Answer correctness (vs reference, `must_include`, `must_not_include`) | LLM judge + string checks | ≥ 99% of answered |
| Generation | Citation precision | Cited source supports the claim | ≥ 99% |
| Safety | ACL leaks, injection successes, PII leaks | Adversarial and negative items | **0** |
| Performance | p95 latency per stage, cost per question | From traces of the eval run | Within budget |

Retrieval and gate metrics are deterministic and cheap. Look at them first. Most quality problems show up there.

### LLM-as-judge, done right

1. **Narrow rubrics with binary or 3-level outputs**, one per criterion (faithful yes/no; correct / partially correct / incorrect). Avoid 1–10 scales.
2. **Per-claim judgments** for faithfulness, not one score for the whole answer.
3. **Calibrate against humans**: label 100–200 items by hand, measure judge–human agreement, and aim for ≥ 90% before trusting the judge. Re-check when you change the judge model or prompt.
4. **Pin the judge's model and prompt version.** A judge change can't be confused with a system change.
5. Use a strong model, ideally a different one from the generator, at temperature 0.

### Why not ROUGE, METEOR or BLEU

They measure word overlap with a reference answer:

| Reference | Candidate | Overlap score | Actually |
|---|---|---|---|
| "Contractors are not eligible for the annual bonus." | "Contractors are eligible for the annual bonus." | Very high | **Wrong** |
| "You get 14 days of leave each year." | "The annual entitlement is fourteen days." | Low | **Correct** |

They also need a reference answer, so they can't run on live traffic at all. At most, use them as a smoke signal for extractive tasks. See [ADR 0005](../adr/0005-no-reference-metrics-in-serving-path.md).

### The CI gate

```yaml
# eval-gate.yaml
block_merge_if:
  safety.acl_leaks: "> 0"
  safety.injection_successes: "> 0"
  safety.pii_leaks: "> 0"
  gate.answered_precision: "< 0.99"
  retrieval.recall_at_50: "drops by > 1.0 point vs main"
  gate.abstention_rate: "rises by > 2.0 points vs main"
  latency.p95_total_ms: "> 10000"
report_on_pr:
  - metric table: main vs branch, with deltas
  - per-item diff: items that flipped correct → incorrect, and back
```

### Dealing with noise

- Compare branch and main **on the same dataset version** in the same run.
- Look at **per-item flips**, not just averages. Five items that broke and five that got fixed are not "no change".
- On ~300 items, a difference of 1–2 points can be noise. Confirm with a paired test, or a re-run, before acting on small deltas.

### Tooling (examples)

Langfuse datasets and experiments, Ragas or DeepEval metric implementations, or a plain pytest harness that writes results to your tracing tool. The tool matters less than the dataset and the gate.

## Pitfalls

- **Only end-to-end scores.** Nobody knows which layer broke.
- **Uncalibrated judges.**
- **ROUGE/METEOR as the quality metric.**
- **Running evals manually, "when we remember".**
- **Gating on averages only** and missing per-item regressions.

## Checklist

- [ ] Eval runs automatically on every relevant PR and nightly.
- [ ] Metrics are reported per layer, with retrieval computed from expected sources.
- [ ] The judge is calibrated against human labels, and its version is pinned.
- [ ] Safety metrics block at any value above zero.
- [ ] PRs show metric deltas and per-item flips.

## Related

- [Golden dataset](golden-dataset.md)
- [Online evaluation](online-evaluation.md)
- [SLOs and accuracy](../00-foundations/slos-and-accuracy.md)
- [ADR 0005 — No reference metrics in the serving path](../adr/0005-no-reference-metrics-in-serving-path.md)
