# Latency budget

> **TL;DR** — Give every serving stage a p95 budget that adds up to less than 10 s, with about 25% headroom. Generation takes roughly half. Run independent stages in parallel, use one LLM call for query understanding, and define what each stage does when it runs out of time.

## Why it matters

Latency targets that are only checked at the end get missed. Every team adds "just 300 ms" (one more guardrail, one more rewrite, a second rerank) until p95 hits 14 s. A written budget makes every added millisecond a trade-off someone has to approve.

## The budget (p95, 10 s total)

| Stage | Budget | How to stay inside it |
|---|---|---|
| Input guardrail + PII detection | 300 ms | Run both in parallel. Small classifiers, not LLM calls |
| Exact cache lookup | 20 ms | Redis GET on a normalized key |
| Query understanding (route + rewrite + filters) | 1,000 ms | **One** structured-output call to a small, fast model |
| Semantic cache lookup | 50 ms | Vector search over past queries, scoped by tenant |
| Retrieval | 300 ms | BM25 and dense in parallel; sub-queries in parallel |
| Rerank | 300 ms | ≤ 100 candidates, batched, GPU or hosted API |
| Sufficiency gate | 50 ms | Deterministic rules. Add ~500 ms only for borderline cases checked by an LLM |
| Generation | 4,500 ms | Strong model, 5–8 context chunks, capped output tokens |
| Output guardrail | 800 ms | Deterministic citation check plus one groundedness check |
| Network, serialization, **headroom** | ~2,700 ms | Don't spend it in the design. It absorbs spikes |
| **Total** | **10,000 ms** | |

Adding up stage p95s is conservative, because the stages rarely all hit their p95 on the same request. That is fine. It leaves extra headroom.

## The practice

### Parallelize what doesn't depend on each other

- Input guardrail ∥ PII detection
- BM25 search ∥ dense search
- Retrieval for sub-query 1 ∥ sub-query 2 ∥ original query
- Trace export, online evaluation, cache writes → **after** the response, off the request path

### Collapse LLM calls

Routing, query rewriting, decomposition and filter extraction all read the same input. Do them in **one** call that returns a JSON object. See [Routing](../02-serving/routing.md). Four separate calls cost ~3–4 s; one call costs ~0.7–1 s.

### Shrink generation time

Generation time grows with input and output tokens:

- Send 5–8 reranked chunks (or their parents), not 20.
- Cap `max_tokens` for the answer.
- Use prompt caching for the static part of the prompt (system instructions, metadata catalog).

### Define timeout behavior for every stage

| Stage times out | Behavior | Why |
|---|---|---|
| Input guardrail | **Refuse** (fail closed) | Unsafe input must not pass because a service is slow |
| PII detection | **Refuse** or use a regex-only fallback | Raw PII must not reach an external LLM |
| Cache | Treat as a miss (fail open) | Caches only affect speed |
| Query understanding | Use the original query with hard filters only | Still correct, possibly less precise |
| Retrieval | Abstain with a "try again" message | No evidence means no answer |
| Rerank | Abstain, or use fused order with a **stricter** gate threshold | Unreranked order is less reliable |
| Generation | Abstain with a "try again" message | |
| Output guardrail | **Withhold the answer** (fail closed) | An unchecked answer may be ungrounded or leak data |

### Streaming

Accuracy-first serving buffers the full answer, checks it, then returns it. That fits in the budget above. If time-to-first-token matters more for your product, see the trade-offs in [ADR 0007](../adr/0007-buffer-answers-before-output-check.md).

## Pitfalls

- **Budgeting averages.** Users feel p95 and p99, not the mean.
- **Sequential LLM calls** for routing, rewriting and filter extraction.
- **Too much context.** 20 chunks barely improve accuracy and add seconds to generation.
- **No timeouts.** One slow dependency then breaks the whole SLO.
- **Doing slow work inline.** Online evaluation, analytics and cache warming belong after the response.

## Checklist

- [ ] Every stage has a p95 budget and a timeout set slightly above it.
- [ ] Every stage has documented timeout behavior (fail closed or fail open).
- [ ] Query understanding is a single LLM call.
- [ ] Traces record per-stage latency, and a dashboard shows p95 per stage against its budget.
- [ ] Any new stage comes with a budget taken from another stage or from headroom.

## Related

- [SLOs and accuracy](slos-and-accuracy.md)
- [Serving overview](../02-serving/README.md)
- [Tracing](../05-observability-and-evaluation/tracing.md)
- [ADR 0007 — Buffer answers before output check](../adr/0007-buffer-answers-before-output-check.md)
