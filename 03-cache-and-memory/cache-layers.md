# Cache layers

> **TL;DR** — Use four layers. The **embedding cache** is the safest and cheapest. The **exact response cache** is next. The **semantic response cache** is the riskiest. The **retrieval cache** stores chunk IDs, not text. Put tenant, ACL fingerprint, index version and prompt version in every response-level key, and never cache user-specific or unverified answers.

## Why it matters

Caching can cut latency from seconds to milliseconds and remove most LLM cost for repeated questions. Done carelessly, it serves answers to the wrong user, keeps serving deleted content, or returns "Vietnam" answers to "Singapore" questions. Each layer has a different risk, so each needs its own rules.

## The practice

### The four layers

| Layer | Key | Value | Saves | Risk |
|---|---|---|---|---|
| **Embedding cache** | `sha256(model_version + text)` | Vector | Embedding calls (ingestion and queries) | Very low: deterministic |
| **Exact response cache** | `sha256(tenant, acl_fp, index_ver, prompt_ver, route, normalized_query)` | Answer + citations + `cko_id`s | Whole pipeline after guardrails | Low, if scoped and invalidated |
| **Semantic response cache** | Vector of standalone query, scoped by tenant + acl_fp + versions; plus entities and filters | Answer + citations + `cko_id`s | Retrieval, rerank, generation | **High.** See [Semantic cache safety](semantic-cache-safety.md) |
| **Retrieval cache** | `sha256(tenant, acl_fp, index_ver, query_text, filters)` | List of `(chunk_id, score)` | Search time | Medium: chunk list can go stale |

### Key design

```python
def acl_fingerprint(user) -> str:
    return sha256(user.tenant_id + "|".join(sorted(user.groups + user.roles)))

def exact_key(user, q, versions) -> str:
    return "resp:exact:" + sha256("|".join([
        user.tenant_id, acl_fingerprint(user),
        versions.index, versions.prompt, versions.llm,
        q.route, normalize(q.text),
    ]))
```

- **Normalization**: lowercase, trim, Unicode NFKC, collapse whitespace, strip trailing punctuation. **Don't** stem or remove stop words. "Can I" and "Can't I" must stay different.
- **Versions in the key**: deploying a new prompt, model or index automatically gives fresh keys. Old entries simply expire.
- **ACL fingerprint**: answers are shared only between users with identical group and role sets ([Access control](../00-foundations/access-control.md)).

### Retrieval cache reads chunks fresh

The retrieval cache stores **IDs only**. Chunk text and metadata are fetched from the index at read time, and the hard filters (`deleted = false`, validity, ACL) are checked again. A deleted chunk can't come back through the cache.

### What never to cache

| Don't cache | Why |
|---|---|
| User-specific answers ("my leave balance", "my open tickets") | Correct for one person only |
| Answers from chunks with individual-user ACLs | The fingerprint doesn't cover them |
| Answers that failed or skipped the output guardrail | Unverified |
| Raw conversational follow-ups ("and for Singapore?") | Meaning depends on history. Cache by the standalone rewrite instead |
| Live structured results (pipeline totals, stock levels) | Changes constantly. Don't cache, or use a TTL of 1–5 minutes |
| Abstentions | Content may be added soon. Don't cache, or use a short TTL |

### Redis practices

- **Separate instances (or at least separate eviction policies)** for caches (`allkeys-lru`) and memory (`noeviction`). An eviction must never drop a session.
- Prefix keys by layer and version: `emb:`, `resp:exact:`, `resp:sem:`, `ret:`.
- Store the reverse index for invalidation: `cko:{cko_id}:keys → set of cache keys` ([Cache invalidation](cache-invalidation.md)).
- Use Redis vector search (or your vector engine) for the semantic layer, with one index per tenant scope.
- Set TTLs on everything as a backstop.

### Starting TTLs (tune by source volatility)

| Content | TTL |
|---|---|
| Embeddings | Long (days to weeks). Deterministic, evicted by LRU |
| Answers over policy and wiki content | ~24 h |
| Answers over CRM or HR records | 15 min – 1 h |
| Retrieval cache | Same as the answer TTL for that source, or shorter |

## Pitfalls

- **No ACL fingerprint in the key.** One user's answer is served to another.
- **No versions in the key.** A prompt fix doesn't take effect until TTLs expire.
- **Caching chunk text in the retrieval cache.** Deletions stay served.
- **Sharing a Redis instance with LRU** between caches and session memory.
- **Caching follow-ups by raw text.**

## Checklist

- [ ] Embedding cache keyed by model version + text hash.
- [ ] Response keys include tenant, ACL fingerprint, index, prompt and model versions.
- [ ] Retrieval cache stores IDs only and re-checks hard filters on read.
- [ ] The never-cache list is enforced in code.
- [ ] Caches and memory use separate eviction policies.
- [ ] Every entry has a TTL and is registered for `cko_id` invalidation.

## Related

- [Semantic cache safety](semantic-cache-safety.md)
- [Cache invalidation](cache-invalidation.md)
- [Access control](../00-foundations/access-control.md)
- [Enrichment and embedding](../01-ingestion/enrichment-and-embedding.md)
