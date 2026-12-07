# Retrieval

> **TL;DR** — Apply hard filters (and qualifying soft filters) **inside** the search. Run BM25 and dense search in parallel for every query variant, fuse the lists with Reciprocal Rank Fusion (RRF), and pass 50–100 candidates to the reranker. Optimize retrieval for **recall**. The reranker and the gate take care of precision.

## Why it matters

Retrieval sets the ceiling for the whole system. If the right chunk is not among the candidates, no reranker, prompt or model can produce a correct answer. The best the system can do then is abstain.

Dense and keyword search fail in different ways:

| Query | Dense (vectors) | BM25 (keywords) |
|---|---|---|
| "Can I take time off after my child is born?" | ✅ matches "parental leave" | ❌ no shared words |
| "Status of INV-2026-00417" | ❌ codes embed poorly | ✅ exact token match |
| "PTO carry-over" | ⚠️ depends on the model | ✅ with acronym synonyms |
| "Globex renewal next steps" | ✅ | ✅ |

Hybrid search catches what each misses on its own.

## The practice

### Algorithm

```python
def retrieve(query_variants: list[str], user: Principal, q: QueryPlan, k: int = 100) -> list[Candidate]:
    hard = {
        "tenant_id": user.tenant_id,
        "acl.allow": {"any": user.principals},
        "acl.deny": {"none": user.principals},
        "deleted": False,
        "valid_at": q.as_of or now(),            # effective_from <= t < valid_until
    }
    filters = hard | q.soft_prefilters           # see query-construction.md

    ranked_lists = parallel([
        *[lambda v=v: index.bm25(v, filters=filters, top=k) for v in query_variants],
        *[lambda v=v: index.knn(embed(v), filters=filters, top=k) for v in query_variants],
    ])
    fused = rrf(ranked_lists, k_rrf=60)
    fused = apply_boosts(fused, q.boosts)        # soft filters that didn't qualify as pre-filters
    fused = collapse_duplicates(fused)           # same content_hash → keep one
    return fused[:k]
```

`query_variants` = the original query + the standalone rewrite + any sub-queries ([Query translation](query-translation.md)). For decomposed questions, keep candidates grouped by sub-query so the gate can check each one.

### Reciprocal Rank Fusion

```
RRF_score(d) = Σ over lists L containing d of  1 / (k_rrf + rank_L(d))     with k_rrf = 60
```

- Uses **ranks**, not raw scores. BM25 scores and cosine similarities sit on different scales, so adding them needs fragile normalization. RRF doesn't.
- Documents ranked well by **both** methods rise to the top.
- Add per-list weights later if eval shows one method is consistently better for your data.

### Candidate count

| Candidates to rerank | Effect |
|---|---|
| 20 | Fast, but recall suffers on hard queries |
| **50–100** | Good default within a 300 ms rerank budget |
| 200+ | Small recall gain, rerank latency grows linearly |

Pick using recall@k on the golden set: the smallest *k* where recall@k stops improving.

### Boosts

- Soft filters that weren't safe as pre-filters ([Query construction](query-construction.md)).
- Exact-match boost when a code or ID in the query matches the chunk's `codes` field.
- **No generic recency boost** for policy-like content. Use validity dates instead: a 2019 policy that is still valid is correct, and a 2026 draft that isn't effective yet is not.

### After retrieval

1. [Rerank](reranking.md) the candidates (children, if you use parent-child).
2. Expand the top results to their **parent** sections.
3. Deduplicate parents.
4. Pass to the [sufficiency gate](sufficiency-gate.md).

### Measure it

- **recall@k** (k = 50 and 100) on the golden set, using expected `cko_id`s. This is the most diagnostic number in the system.
- **Empty-result rate** and **relaxation rate** in production.
- p95 latency per search type.

## Pitfalls

- **Dense-only retrieval.** It misses codes, names and rare terms.
- **Weighted sum of raw scores** with no normalization.
- **Post-filtering** for permissions or tenant.
- **Too few candidates** to save rerank time.
- **Recency boosts** that prefer newer drafts over valid policies.
- **Measuring only end-to-end accuracy**, so retrieval failures look like LLM failures.

## Checklist

- [ ] Hard filters are applied inside the search, built from the session.
- [ ] BM25 and dense search run in parallel for every query variant.
- [ ] Lists are fused with RRF.
- [ ] Candidate count was chosen from recall@k on the golden set.
- [ ] Duplicates are collapsed by content hash.
- [ ] recall@k is part of every eval run.

## Related

- [Query construction](query-construction.md)
- [Reranking](reranking.md)
- [Index design](../01-ingestion/index-design.md)
- [Chunking strategy](../01-ingestion/chunking-strategy.md)
- [ADR 0002 — Filter then hybrid search](../adr/0002-filter-then-hybrid-search.md)
