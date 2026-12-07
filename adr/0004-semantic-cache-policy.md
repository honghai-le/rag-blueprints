# 0004 — Semantic cache policy

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

A semantic cache returns a stored answer when a new question is similar enough to a past one. It can save ~5–6 s and most LLM cost per hit. But questions that differ by one entity, number, date or negation ("leave policy Vietnam" vs "Singapore", "enable" vs "disable MFA") often score high similarity. Every false hit is a wrong answer that counts against the 1% error budget.

## Decision

1. The semantic cache runs **after query understanding**, on standalone rewritten queries, not raw user text.
2. A hit requires **all** of:
   - similarity ≥ a high threshold tuned on labeled pairs (starting around 0.97)
   - exact match of extracted entities, numbers, dates, negation, filters and as-of time
   - same tenant, ACL fingerprint, route, index version and prompt version
3. Only answers that **passed the output guardrail** are cached. Never user-specific answers.
4. Entries are invalidated by source `cko_id` on content, ACL and deletion events.
5. Target false-hit rate ≤ 0.1%, verified by a daily audit of sampled hits, with a kill switch.

## Consequences

**Positive**

- False hits become rare and measurable.
- Conversational follow-ups can hit the cache safely, because they are resolved to standalone queries first.

**Negative**

- Lower hit rate than a permissive cache.
- The query-understanding call (~1 s) is paid before the semantic lookup.
- Needs labeled pairs for tuning and an ongoing audit.

## Alternatives considered

| Option | Why not |
|---|---|
| Semantic cache on raw text before query understanding, threshold ~0.85–0.90 | High false-hit rate; unresolved follow-ups |
| No semantic cache, exact cache only | Safe, but gives up savings on paraphrased repeats. Remains the fallback if the audit fails |
| Global cache across tenants or ACL groups | Leaks data |

## Related

- [Semantic cache safety](../03-cache-and-memory/semantic-cache-safety.md)
- [Cache layers](../03-cache-and-memory/cache-layers.md)
- [Cache invalidation](../03-cache-and-memory/cache-invalidation.md)
