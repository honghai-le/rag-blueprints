# 03 — Cache and memory

How to get faster and cheaper without serving wrong, stale or leaked answers. Plus how the system remembers context within a session and across sessions.

Caches and memory both often live in Redis, but they are **different things**:

| | Cache | Memory |
|---|---|---|
| Purpose | Speed and cost | Context and personalization |
| Losing it | Slower, still correct | Behavior changes (lost context) |
| Eviction | Fine (LRU) | **Not fine.** Separate instance or keyspace, no eviction |
| Scope | Tenant + ACL fingerprint | One user |

## Where caches sit in serving

```mermaid
flowchart LR
  Q["Normalized query + scope"] --> E{Exact cache hit?}
  E -- yes --> A([Verified cached answer])
  E -- no --> QU[Query understanding]
  QU --> S{"Semantic hit: similarity ≥ τ AND entities and filters match?"}
  S -- yes --> A
  S -- no --> R{Retrieval cache hit?}
  R -- yes --> RR[Rerank, gate, generate]
  R -- no --> RET["Full retrieval (embedding cache inside)"] --> RR
  RR --> W["Write caches only if the answer passed the output guardrail"]
```

The semantic cache runs **after** query understanding. It compares standalone, rewritten queries plus their structured filters, which is much safer than comparing raw user text. See [Semantic cache safety](semantic-cache-safety.md).

## Docs

| Doc | Summary |
|---|---|
| [Cache layers](cache-layers.md) | The four cache layers, their keys, values, TTLs and what never to cache |
| [Semantic cache safety](semantic-cache-safety.md) | Why similar questions can have different answers, and the rules that prevent false hits |
| [Cache invalidation](cache-invalidation.md) | Version-based, event-based (by `cko_id`) and TTL invalidation, and race conditions |
| [Short-term memory](short-term-memory.md) | Session state: recent turns, resolved entities, active filters |
| [Long-term memory](long-term-memory.md) | Durable user preferences, with consent, provenance and deletion |

## Rules

1. **Cache only verified answers**: ones that passed the output guardrail.
2. **Scope every entry** by tenant, ACL fingerprint, index version and prompt version.
3. **Invalidate by source.** Every cached answer knows which `cko_id`s it used.
4. **Cache failures are misses** (fail open). They never break serving.
5. **Semantic cache false hits count against the 1% error budget.** Tune for near-zero false hits, not for hit rate.
