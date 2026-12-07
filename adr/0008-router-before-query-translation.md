# 0008 — Route first; translate only when needed; one LLM call

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

An early pipeline ran query translation (decomposing complex queries into simple ones) **before** routing, as separate steps. Then query construction (filters) and routing each used their own LLM calls. Problems:

- Most questions are simple. Decomposing them adds latency and can distort them.
- Some questions shouldn't reach the RAG pipeline at all (aggregations, chitchat, out of scope), and translating them first wastes time.
- Three or four sequential LLM calls cost ~3 s of a 10 s budget.

## Decision

- A single **query-understanding** call to a small, fast model with structured output returns: route, `complex` flag, standalone rewrite, sub-queries (only if complex), soft filters with confidence, entities, time scope and an optional clarification.
- **Routing decides first** inside that call. Decomposition is produced only when `complex = true` and route = `rag`.
- The output is schema-validated. On failure, fall back to route = `rag` with the original query and hard filters only.
- Optional embedding-based fast path for frequent intents, skipping the call when confident.

## Consequences

**Positive**

- ~0.7–1 s instead of ~3 s for query processing.
- Structured and chitchat questions skip retrieval.
- Simple questions aren't distorted by unnecessary decomposition.

**Negative**

- One prompt does several jobs, so it needs careful evaluation (route confusion matrix, rewrite safety checks).
- A small model may struggle with very complex decompositions. Monitor, and escalate to a larger model only for `complex` cases if needed.

## Alternatives considered

| Option | Why not |
|---|---|
| Translate → construct → route as separate calls | Latency; translation wasted on non-RAG routes |
| Always decompose | Latency and distortion for simple questions |
| No router | Vector search asked to aggregate; chitchat runs full RAG |

## Related

- [Routing](../02-serving/routing.md)
- [Query translation](../02-serving/query-translation.md)
- [Query construction](../02-serving/query-construction.md)
- [Latency budget](../00-foundations/latency-budget.md)
