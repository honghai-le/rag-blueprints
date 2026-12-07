# 0005 — No reference-based metrics in the serving path

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

An early design put an "evaluate with ROUGE / METEOR" step between the reranker and answer generation, to judge quality on every request. Two problems:

1. ROUGE, METEOR and BLEU compare a candidate text with a **reference** text. A live request has no reference answer, so the metric can't be computed.
2. Even offline, these metrics measure word overlap, not correctness. "Contractors are not eligible" and "Contractors are eligible" overlap almost completely. A correct paraphrase scores low.

The underlying need is real, though: decide on each request whether the system has enough evidence to answer.

## Decision

- **Inline (request path):** a [sufficiency gate](../02-serving/sufficiency-gate.md) before generation. It uses calibrated rerank scores, sub-query and entity coverage, freshness and parse confidence, and decides between answer, partial answer, clarify and abstain. After generation, [output guardrails](../02-serving/output-guardrails.md) check citations and groundedness.
- **Offline:** quality is measured on the golden set with retrieval metrics (recall@k from expected sources), answered precision, and a calibrated LLM judge for faithfulness and correctness.
- **Online (async):** reference-free judge metrics (faithfulness, relevance) on sampled traffic, written back to traces.
- ROUGE, METEOR and BLEU are not used as quality metrics. At most, they are a smoke signal for extractive tasks.

## Consequences

**Positive**

- The inline decision is fast (milliseconds), tunable (one threshold) and explainable.
- Quality metrics measure correctness and faithfulness rather than wording.
- No added latency for metrics on the request path.

**Negative**

- Requires reranker calibration and a golden set with unanswerable items to tune the gate.
- LLM judges need calibration against human labels.

## Alternatives considered

| Option | Why not |
|---|---|
| ROUGE/METEOR inline | Impossible without a reference; measures overlap, not truth |
| LLM judge inline on every request | +0.5–1 s per request; used only for borderline gate cases and the groundedness check |
| Prompt-only "say I don't know" | Not measurable or tunable |

## Related

- [Sufficiency gate](../02-serving/sufficiency-gate.md)
- [Offline evaluation](../05-observability-and-evaluation/offline-evaluation.md)
- [Online evaluation](../05-observability-and-evaluation/online-evaluation.md)
