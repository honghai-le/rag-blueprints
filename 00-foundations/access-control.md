# Access control

> **TL;DR** — Security is a filter, not a prompt. Sync permissions from every source into the CKO, apply them as a **hard pre-filter** in retrieval, scope every cache and memory entry by them, and check the output again. The target for access violations is zero.

## Why it matters

Once Salesforce, Workday or HR documents are in the index, a RAG system can become the easiest way to read data you're not allowed to see:

> "What is the salary range for the engineering managers in my team?"

If the retriever finds a compensation document and the LLM is told "don't reveal confidential data", the data has already entered the prompt. Prompt instructions are not a security boundary. Filters are.

## The practice

### Model

- **Principals** for the requesting user are resolved at request time from the identity provider: `user:<id>`, `group:<id>`, `role:<id>`.
- **Each CKO** carries `acl.allow` and `acl.deny` lists, synced from the source system's permission model.
- **A user can see a chunk** if `(principals ∩ allow ≠ ∅) AND (principals ∩ deny = ∅)`.

### Enforce at every point where data can leak

| Point | Enforcement |
|---|---|
| **Ingestion** | Reject CKOs without an ACL. Map source permissions to principals. Treat permission changes as change events. |
| **Retrieval** | Hard pre-filter on `tenant_id`, `acl`, `deleted`. Built from the authenticated session, **never** from LLM output. See [Retrieval](../02-serving/retrieval.md). |
| **Cache** | Every response and retrieval cache key includes the tenant and an **ACL fingerprint**. See [Cache layers](../03-cache-and-memory/cache-layers.md). |
| **Memory** | Session and long-term memory are bound to one user and never shared. |
| **Structured route** | Text-to-SQL runs with the user's row-level security, read-only, on allowlisted views. |
| **Output** | Check the answer for sensitive values that didn't come from entitled sources. See [Output guardrails](../02-serving/output-guardrails.md). |
| **Observability** | Traces store tokenized PII. Access to traces is itself permissioned. |

### Early binding vs late binding

| | Early binding (ACL stored in index) | Late binding (check source at query time) |
|---|---|---|
| Latency | Fast: part of the vector/BM25 query | Slow: one API call per candidate or batch |
| Freshness of permissions | As fresh as the ACL sync | Always current |
| Recall | Filtering happens inside the search | Post-filtering can drop all top results |
| Complexity | Needs reliable ACL sync | Couples serving to source availability and rate limits |

**Recommendation:** early binding for everything, with ACL changes propagated as fast as content changes ([Change detection](../04-knowledge-refresh/change-detection.md)). Add a late check only for a small set of `restricted` objects where a few minutes of permission lag is unacceptable.

### Field-level security

Records often mix public and restricted fields. A Workday worker has a name and department (widely visible) and a salary (restricted).

- **Don't render restricted fields into a widely visible card.** A vector built from text that includes the salary leaks it to anyone who can retrieve the card.
- Split restricted fields into a **separate chunk with a stricter ACL**, or keep them out of the index and serve them only through the structured route with field-level checks.

### ACL fingerprint for caches

Per-user caches are safe but have low hit rates. Group-based fingerprints are shared safely by people with identical access:

```
acl_fingerprint = sha256(tenant_id + sorted(user.groups + user.roles))
```

If a document's ACL includes individual users (`user:<id>`), answers built from it must be cached per user, or not at all.

### Test it like a feature

Add **negative access tests** to the golden set: ask questions as a user who must *not* see the answer. The expected result is an abstention. Any other result is a sev-1 failure. See [Golden dataset](../05-observability-and-evaluation/golden-dataset.md).

## Pitfalls

- **Post-filtering** (search everything, drop forbidden results afterwards). It leaks through scores, timing and caches, and it destroys recall when most top results are forbidden.
- **Letting the LLM build security filters** from the user's question.
- **Sharing caches** across users or tenants.
- **Permission changes that don't trigger reindexing**, so a user removed from a group still sees the group's documents.
- **Citation links** that bypass the source system's own permissions.

## Checklist

- [ ] Hard filters are built only from the authenticated session.
- [ ] Ingestion rejects CKOs without an ACL.
- [ ] ACL changes are propagated as metadata updates within the freshness SLA.
- [ ] Restricted fields are never embedded into broadly visible chunks.
- [ ] Cache keys include tenant and ACL fingerprint.
- [ ] The golden set contains negative access tests, and the CI gate requires zero leaks.

## Related

- [Canonical Knowledge Object](canonical-knowledge-object.md)
- [Query construction](../02-serving/query-construction.md)
- [PII handling](../02-serving/pii-handling.md)
- [Cache invalidation](../03-cache-and-memory/cache-invalidation.md)
- [ADR 0002 — Filter then hybrid search](../adr/0002-filter-then-hybrid-search.md)
