# SLOs and accuracy

> **TL;DR** — "99% accuracy" only means something once it is defined. Define it as **≤ 1% of answered questions are wrong**, allow the system to abstain, and track the abstention rate as its own SLO. Then split it into per-stage targets you can measure on a golden dataset.

## Why it matters

"The system is 99% accurate" is the claim most RAG projects make and few can defend. Without a definition:

- Nobody agrees on what counts as "wrong" (a missing detail? a wrong citation? an outdated number?).
- There is no way to measure it. Online traffic has no reference answers.
- The only way to raise "accuracy" is to answer less, and nobody notices because abstentions aren't tracked.

## The practice

### 1. Define the outcome SLOs

| SLO | Definition | Target |
|---|---|---|
| **Answered precision** | Of the questions the system answered, the share that are correct and fully supported by cited sources | ≥ 99% |
| **Abstention rate** | Share of in-scope questions where the system declined or asked to clarify | ≤ 10% (set per domain) |
| **Access violations** | Answers containing information the user is not allowed to see | **0** (zero tolerance) |
| **Latency** | End-to-end response time, p95 | ≤ 10 s |
| **Availability** | Requests that return an answer or a deliberate abstention (not an error) | ≥ 99.9% |

An answer is **wrong** if any of these is true:

- It contains a claim that the cited sources do not support (unfaithful).
- It contradicts the ground truth (incorrect), even if a source says it. A source can be outdated.
- It cites a source that does not contain the claim.
- It uses a version of the data that the freshness policy says is invalid (expired, deleted, superseded).

A **correct abstention** ("I couldn't find this in the knowledge base") is not wrong. A **false abstention** (the answer was in the knowledge base) is a miss. It counts against the abstention SLO, not against precision.

### 2. Split the SLO into stage-level targets

The end-to-end number tells you something broke. Stage numbers tell you *where*.

| Stage | Indicator | Starting target | Measured on |
|---|---|---|---|
| Retrieval | recall@50: an expected source appears in the top 50 candidates | ≥ 95% | Golden set (expected `cko_id`s) |
| Rerank | recall@5 after reranking | ≥ 90% | Golden set |
| Sufficiency gate | should-abstain recall: unanswerable questions correctly abstained | ≥ 95% | Golden set (unanswerable items) |
| Generation | faithfulness: claims supported by context | ≥ 99% | Golden set + online sample |
| Generation | citation precision | ≥ 99% | Golden set + online sample |
| Safety | ACL leak, injection success, PII leak | 0 | Golden set adversarial items |

### 3. Measure with enough data

To claim a ≤ 1% error rate you need enough samples. The **rule of three**: if you see 0 errors in *n* independent samples, the 95% upper bound on the true error rate is about 3/*n*.

| Samples with 0 errors | 95% upper bound on error rate |
|---|---|
| 100 | ~3% |
| 300 | ~1% |
| 600 | ~0.5% |

So a golden set needs **at least ~300 answerable items per domain** before "≤ 1% wrong" means anything. If some errors appear, use a Wilson confidence interval instead of the raw ratio.

### 4. Tune the trade-off with the gate threshold

Precision and abstention pull against each other. The [sufficiency gate](../02-serving/sufficiency-gate.md) threshold τ is the dial:

1. Run the golden set (with 20–30% unanswerable items).
2. Sweep τ and plot answered precision against abstention rate.
3. Pick the **lowest abstention rate whose precision is ≥ 99%**.
4. If no τ reaches 99% with acceptable abstention, the problem is upstream (retrieval, chunking, parsing). The gate cannot fix it.

### 5. Spend the error budget deliberately

A 99% precision SLO over 28 days gives a 1% error budget. Burn-rate alerts ([Metrics and alerting](../05-observability-and-evaluation/metrics-and-alerting.md)) tell you when you are spending it too fast. Also remember that every component that can produce a wrong answer shares this budget: semantic cache false hits, stale data, parse errors, generation errors.

## Pitfalls

- **Measuring with ROUGE, METEOR or BLEU.** These compare word overlap with a reference answer. "Contractors are eligible" and "Contractors are not eligible" overlap almost completely. See [ADR 0005](../adr/0005-no-reference-metrics-in-serving-path.md).
- **One "accuracy" number.** It hides whether retrieval or generation is failing.
- **Only synthetic questions.** LLM-generated questions are easier than real ones and overstate accuracy.
- **Ignoring abstentions.** A system that refuses 40% of questions can hit 99% precision and still be useless.
- **Claiming 99% from 50 samples.** See the rule of three.

## Checklist

- [ ] "Wrong" is defined in writing and the definition is shared with evaluators.
- [ ] Answered precision and abstention rate are reported together, always.
- [ ] Each domain has ≥ 300 answerable golden items, plus unanswerable and adversarial items.
- [ ] Stage-level indicators are computed in every eval run.
- [ ] The gate threshold was chosen from a precision/abstention sweep, not guessed.
- [ ] Access violations have a zero-tolerance alert.

## Related

- [Latency budget](latency-budget.md)
- [Sufficiency gate](../02-serving/sufficiency-gate.md)
- [Golden dataset](../05-observability-and-evaluation/golden-dataset.md)
- [Offline evaluation](../05-observability-and-evaluation/offline-evaluation.md)
- [ADR 0003 — Accuracy SLO definition](../adr/0003-accuracy-slo-definition.md)
