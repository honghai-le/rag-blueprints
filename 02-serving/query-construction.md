# Query construction

> **TL;DR** — Split filters into two kinds. **Hard filters** (tenant, ACL, deleted, validity) come from the authenticated session and metadata, always applied as pre-filters, never from the LLM. **Soft filters** (country, year, document type) are extracted from the question. Apply them as pre-filters only when they are explicit, high-confidence and valid against a known catalog. Otherwise use them as boosts, and relax them once if evidence is weak.

## Why it matters

"Filter by metadata first, then hybrid search" is the right instinct: filters narrow the search to relevant, permitted content, which raises precision. But an LLM-extracted filter can be wrong:

> "What's the travel policy for the Hanoi office?"
> Extracted: `office = "Hanoi"`, but documents are tagged `location = "VN-HAN"`.
> Result: zero matches → abstention, although the policy exists.

A wrong pre-filter doesn't produce a slightly worse result. It produces **no** result, and nothing in the logs says why.

## The practice

### Hard vs soft filters

| | Hard filters | Soft filters |
|---|---|---|
| Examples | `tenant_id`, `acl`, `deleted = false`, `effective_from ≤ t < valid_until` | country, office, year, `object_type`, department, product |
| Source | Authenticated session + system rules | The user's question, via the query-understanding call |
| Applied as | Always a pre-filter | Pre-filter **or** boost, by the rules below |
| Can be relaxed? | **Never** | Yes, once, if evidence is weak |

### When a soft filter becomes a pre-filter

All four must be true:

1. **Enumerated field.** The field has a known set of values in the metadata catalog.
2. **Valid value.** The extracted value maps to a catalog value (after normalization: "Hanoi" → `VN-HAN`).
3. **Explicit.** The user said it, as opposed to the model inferring it.
4. **High confidence** from the extraction.

Otherwise, the filter becomes a **boost** (rank matching chunks higher) or is dropped.

### Metadata catalog

Give the query-understanding call a compact catalog in its (cached) prompt:

```yaml
filterable_fields:
  object_type: [policy_document, faq, opportunity, worker, ticket, contract]
  country: {values: [VN, SG, TH, US], aliases: {Vietnam: VN, Singapore: SG, Hanoi: VN, Saigon: VN}}
  department: [hr, finance, sales, engineering, legal]
  year: {type: int, maps_to: effective_from}
```

Generate it from the index's actual values, and refresh it when new values appear. Validate every extracted value against it. Unknown values are dropped, not passed through.

### Time semantics

| Question says | Filter |
|---|---|
| Nothing about time ("the leave policy") | Valid **now**: `effective_from ≤ now < valid_until` |
| "in 2024", "last year's" | Valid **at** that time (as-of query), not "modified in 2024" |
| "latest", "current" | Valid now, prefer the newest `effective_from` |
| "history of", "how has X changed" | No validity filter; sort by `effective_from` |

### Relax once, then stop

```python
def retrieve_with_relaxation(q, user):
    results = retrieve(q.text, hard=hard_filters(user), soft=q.prefilters, boosts=q.boosts)
    if is_sufficient(results):
        return results
    relaxed = retrieve(q.text, hard=hard_filters(user), soft={}, boosts=q.prefilters | q.boosts)
    log_event("soft_filter_relaxed", dropped=q.prefilters)
    return relaxed            # the gate decides whether this is enough
```

Monitor the relaxation rate. A high rate means the catalog or the extraction prompt needs work.

### Structured route safety (text-to-SQL)

When the router picks `structured`:

- Read-only database role, connected to **allowlisted views** only.
- Row-level security bound to the requesting user.
- Parse the generated SQL (AST) and reject anything that isn't a single `SELECT` on allowed views.
- Enforce `LIMIT` and a statement timeout.
- Return results with the SQL used, so the answer can cite "computed from ...".

## Pitfalls

- **LLM-generated security filters.** Never, under any prompt.
- **Pre-filtering on inferred values** ("probably HR") instead of explicit ones.
- **No value normalization.** "Vietnam" vs `VN` vs "Viet Nam" yields zero results.
- **Treating "in 2024" as "modified in 2024"** instead of "valid in 2024".
- **Unlimited relaxation loops.** One retry, then let the gate decide.

## Checklist

- [ ] Hard filters are built only from session and system rules.
- [ ] Soft filters are validated against a metadata catalog generated from real index values.
- [ ] The four rules decide pre-filter vs boost.
- [ ] Temporal questions use as-of validity semantics.
- [ ] Soft filters are relaxed at most once, and every relaxation is logged.
- [ ] Text-to-SQL runs read-only, on allowlisted views, with row-level security.

## Related

- [Retrieval](retrieval.md)
- [Routing](routing.md)
- [Access control](../00-foundations/access-control.md)
- [Enrichment and embedding](../01-ingestion/enrichment-and-embedding.md)
- [ADR 0002 — Filter then hybrid search](../adr/0002-filter-then-hybrid-search.md)
