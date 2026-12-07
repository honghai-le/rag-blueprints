# 0003 — Accuracy SLO definition

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

The target is "99% accuracy". As "99% of all questions answered correctly" it can't be reached for open-ended questions (some answers aren't in the corpus), and it can't be measured on live traffic (no reference answers). Without a precise definition, teams can't agree on what counts as wrong, and the system can game the number by answering less.

## Decision

1. **Answered precision ≥ 99%**: of the questions the system answers, at most 1% are wrong.
2. **Abstention rate is a separate SLO**, set per domain (starting at ≤ 10%), always reported next to precision.
3. **Wrong** means any of: unfaithful to cited sources; incorrect against ground truth; a citation that doesn't support its claim; or use of data the freshness policy marks invalid.
4. **Access violations** have a separate zero-tolerance SLO.
5. Measured **offline** on a golden set (≥ 300 answerable items per domain, plus unanswerable and adversarial items) as a release gate, and **online** by a sampled, calibrated judge as a monitor.
6. Stage-level indicators (recall@k, faithfulness, should-abstain recall) are tracked to locate failures.

## Consequences

**Positive**

- The number is measurable, and it can be defended statistically.
- Abstention becomes a legitimate, tunable way to protect accuracy.
- Stage indicators show where to invest.

**Negative**

- Requires a sizable, maintained golden set with unanswerable and negative-access items.
- Requires LLM-judge calibration against human labels.
- Abstention must be designed as a product experience, not an error.

## Alternatives considered

| Option | Why not |
|---|---|
| "99% of all questions correct" | Unreachable and unmeasurable |
| ROUGE/METEOR/BLEU thresholds | Measure word overlap, not correctness |
| User satisfaction only | Sparse, biased, lagging |
| Precision without tracking abstention | Easy to game by refusing |

## Related

- [SLOs and accuracy](../00-foundations/slos-and-accuracy.md)
- [Sufficiency gate](../02-serving/sufficiency-gate.md)
- [Golden dataset](../05-observability-and-evaluation/golden-dataset.md)
