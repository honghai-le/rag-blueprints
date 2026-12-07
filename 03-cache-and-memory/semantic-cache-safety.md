# Semantic cache safety

> **TL;DR** — High embedding similarity does not mean "same answer". Run the semantic cache **after** query understanding, on standalone queries, and require all of: similarity ≥ a high, tuned threshold; **exact match** of extracted entities, numbers, dates, negation and filters; the same tenant, ACL fingerprint and versions; and a cached answer that passed the output guardrail. Tune for near-zero false hits, not for hit rate.

## Why it matters

Every semantic cache false hit is a wrong answer, delivered fast and with citations that look valid. These pairs can score very high similarity with most embedding models, yet need different answers:

| Query A | Query B | Difference |
|---|---|---|
| Annual leave policy in **Vietnam** | Annual leave policy in **Singapore** | Entity |
| Q3 **2025** revenue for Globex | Q3 **2024** revenue for Globex | Number/date |
| How do I **enable** MFA? | How do I **disable** MFA? | Action |
| Are **contractors** eligible for the bonus? | Are **employees** eligible for the bonus? | Subject |
| Can I carry over leave? | Can't I carry over leave **anymore**? | Negation/time |

A typical threshold of 0.85–0.90 matches most of these. With a 1% error budget, the semantic cache can easily become the largest source of errors.

## The practice

### Rule 1 — Look up after query understanding

The cache compares **standalone rewritten queries** plus **structured filters and entities**, not raw user text:

- Follow-ups are resolved ("and for Singapore?" → the full question).
- Entities and filters are already extracted, so they can be compared exactly.
- It costs the ~1 s query-understanding call, but still saves retrieval, rerank and generation (~5–6 s).

### Rule 2 — All conditions must hold

```python
def semantic_hit(q, user, versions) -> CachedAnswer | None:
    candidates = sem_index.search(
        vector=embed(q.standalone_query),
        filter={"tenant": user.tenant_id, "acl_fp": acl_fingerprint(user),
                "index_ver": versions.index, "prompt_ver": versions.prompt, "route": q.route},
        top=3,
    )
    for c in candidates:
        if c.similarity < TAU_SEM:                       # high, tuned threshold, e.g. starting at 0.97
            continue
        if c.entities != q.entities:                     # exact set equality after normalization
            continue
        if c.numbers_dates != q.numbers_dates:
            continue
        if c.negation != q.negation:
            continue
        if c.filters != q.filters or c.as_of != q.as_of:
            continue
        return c.answer
    return None
```

### Rule 3 — Only cache what is safe to share

- Only answers that **passed the output guardrail**.
- Never user-specific answers, and never answers built from individual-user ACLs ([Cache layers](cache-layers.md)).
- Time-relative questions ("this week", "latest") only with a short TTL, or not at all.

### Rule 4 — Invalidate by source

Every entry stores the `cko_id`s it used. Updates and deletions evict it ([Cache invalidation](cache-invalidation.md)).

### Tuning the threshold

1. Collect a few thousand pairs of real queries from logs whose similarity is above ~0.85.
2. Label each pair: **same answer** or **different answer**. Include the hard cases above.
3. For each candidate threshold (with the entity/filter checks on), measure the **false-hit rate**: different-answer pairs that would hit.
4. Choose the lowest threshold with a false-hit rate of about **≤ 0.1%**. The cache's share of the 1% error budget should be small.
5. Re-tune when the embedding model changes.

### Audit in production

- Sample a slice of semantic hits daily. Have an LLM judge (calibrated) or a human check "do these two questions have the same answer?".
- Alert if the measured false-hit rate exceeds its budget. The quick mitigation is to raise the threshold or switch the semantic layer off. The exact cache keeps working.

## Pitfalls

- **Threshold chosen for hit rate** (0.8–0.9).
- **Comparing raw user text**, including unresolved follow-ups.
- **No entity, number or negation check.**
- **Global cache across tenants or ACL groups.**
- **No audit**, so false hits are invisible until a user complains.

## Checklist

- [ ] Semantic lookup runs after query understanding, on standalone queries.
- [ ] Entities, numbers, dates, negation and filters must match exactly.
- [ ] Scope includes tenant, ACL fingerprint, route and versions.
- [ ] Threshold was tuned on labeled pairs for a false-hit rate around 0.1% or lower.
- [ ] Daily audit of a sample of hits, with an alert and a kill switch.

## Related

- [Cache layers](cache-layers.md)
- [Cache invalidation](cache-invalidation.md)
- [Query translation](../02-serving/query-translation.md)
- [SLOs and accuracy](../00-foundations/slos-and-accuracy.md)
- [ADR 0004 — Semantic cache policy](../adr/0004-semantic-cache-policy.md)
