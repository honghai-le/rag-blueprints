# Query translation

> **TL;DR** — Rewrite follow-up questions into standalone queries, and decompose only questions the router flags as complex (comparisons, multi-part, multi-hop) into 2–4 independent sub-queries. Always keep the original query in the retrieval set as a safety net, and check that rewrites keep every entity, number and negation.

## Why it matters

Users don't write search queries:

- **Follow-ups depend on history.** "And for Singapore?" retrieves nothing useful by itself.
- **Complex questions need several pieces of evidence.** "Compare leave in Vietnam and Singapore" needs two policies. One embedding of the whole question often retrieves only one of them.
- **Rewrites can break things.** A rewrite that drops "not", changes "2025" to "2026" or replaces a product name with a synonym retrieves the wrong evidence with full confidence.

## The practice

### Techniques and when to use them

| Technique | Use when | Example | Notes |
|---|---|---|---|
| **Standalone rewrite** | Any turn with conversation history | "And for Singapore?" → "What is the annual leave entitlement in Singapore?" | Uses short-term memory |
| **Decomposition** | Router sets `complex: true` | "Compare X and Y" → "X ...", "Y ..." | 2–4 sub-queries max |
| **Step-back** | Very specific question whose answer sits under a general rule | "Can I carry over 7 days in 2026?" + "Leave carry-over rules" | Add as an extra query, never as a replacement |
| **HyDE** (hypothetical answer embedding) | Vague, exploratory questions with vocabulary mismatch | — | **Avoid for factual lookups.** Invented details bias retrieval |

All of these come out of the **same** query-understanding call as routing ([Routing](routing.md)), not from separate calls.

### Decomposition rules

1. Each sub-query must be retrievable on its own (no "it", "they", "the above").
2. At most 3–4 sub-queries. More usually means the question needs clarifying, not more searches.
3. Run retrieval for all sub-queries **in parallel**.
4. Keep a mapping `sub-query → evidence`. The [sufficiency gate](sufficiency-gate.md) checks that **each** sub-query has evidence, and generation uses the mapping to structure the answer.

### Keep the original query

Retrieve for `original + standalone rewrite + sub-queries`, then fuse the results with RRF ([Retrieval](retrieval.md)). If the rewrite is bad, the original query still brings in the right evidence. The cost is one more parallel search (~tens of ms).

### Guard the rewrite

A cheap deterministic check after the call:

```python
def rewrite_is_safe(original: str, rewritten: str, history_entities: set[str]) -> bool:
    orig = extract_entities_numbers_dates(original)   # NER + regex
    new = extract_entities_numbers_dates(rewritten)
    if not orig <= (new | history_entities):          # nothing dropped or changed
        return False
    if has_negation(original) != has_negation(rewritten):
        return False
    return True
```

If the check fails, use the original query (plus history context) instead of the rewrite, and log the event.

### Conversation context

- Use the last few turns and the **resolved entity slots** from [short-term memory](../03-cache-and-memory/short-term-memory.md) ("it" = Opportunity Globex Renewal).
- Don't pass the whole history to the rewriter. Older turns add noise and tokens.

## Pitfalls

- **Decomposing everything.** It adds latency and noise to simple questions.
- **Replacing the original query** with the rewrite instead of adding to it.
- **HyDE for specific facts.** The invented answer ("employees get 15 days") pulls in documents that say 15, true or not.
- **Lost negations and numbers.**
- **Separate LLM calls** for each technique.

## Checklist

- [ ] Follow-ups are rewritten into standalone queries using session memory.
- [ ] Decomposition runs only when the router flags complexity, and is capped at 3–4 sub-queries.
- [ ] The original query is always part of the retrieval set.
- [ ] A deterministic check protects entities, numbers, dates and negations.
- [ ] Sub-query → evidence mapping is passed to the gate and to generation.

## Related

- [Routing](routing.md)
- [Retrieval](retrieval.md)
- [Short-term memory](../03-cache-and-memory/short-term-memory.md)
- [ADR 0008 — Router before query translation](../adr/0008-router-before-query-translation.md)
