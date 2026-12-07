# 0002 — Filter, then hybrid search, then rerank

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Accuracy is the first priority, within a 10 s p95 latency budget. The corpus mixes documents and structured records across tenants, with per-document permissions. Questions include paraphrases (where dense retrieval is strong) and exact identifiers, names and codes (where keyword retrieval is strong). Some constraints in a question ("in Vietnam", "in 2025") narrow the relevant set a lot.

## Decision

Retrieval runs in this order:

1. **Hard pre-filters**, built from the authenticated session and system rules, applied **inside** the search: `tenant_id`, ACL, `deleted = false`, validity window. Never relaxed. Never produced by an LLM.
2. **Soft pre-filters** from the question, applied only when the field is enumerated, the value is valid in the catalog, it was stated explicitly, and extraction confidence is high. Otherwise used as boosts. Relaxed at most once if evidence is weak.
3. **Hybrid search**: BM25 and dense vector search in parallel for each query variant.
4. **Reciprocal Rank Fusion** (k = 60) to combine the ranked lists.
5. **Cross-encoder reranking** of 50–100 candidates down to 5–8.
6. **Sufficiency gate** on calibrated rerank scores.

The search engine must support filter-aware vector search (filtering during traversal, or exact search for very selective filters).

## Consequences

**Positive**

- Security is enforced by the search itself, not by prompts or post-filters.
- Hybrid search covers both paraphrase and exact-term questions.
- RRF needs no score normalization.
- The reranker gives precision; retrieval can focus on recall.

**Negative**

- Requires an engine with good filtered ANN and BM25, which limits choices.
- Wrong soft filters can still hurt recall. Mitigated by the four-condition rule, the relaxation retry and the relaxation-rate metric.
- Two searches per query variant, plus reranking, add ~600 ms. This fits the budget.

## Alternatives considered

| Option | Why not |
|---|---|
| Dense-only search | Misses IDs, codes, rare names |
| Post-filtering (search, then drop) | Recall collapse for selective filters; leakage risk |
| LLM-generated filters for everything | One wrong filter silently returns nothing; never acceptable for security |
| Weighted sum of raw BM25 and cosine scores | Incomparable scales; fragile normalization |
| No reranker | Largest precision loss per millisecond saved |

## Related

- [Retrieval](../02-serving/retrieval.md)
- [Query construction](../02-serving/query-construction.md)
- [Reranking](../02-serving/reranking.md)
- [Index design](../01-ingestion/index-design.md)
- [Access control](../00-foundations/access-control.md)
