# Cache invalidation

> **TL;DR** — Combine three mechanisms. **Versions in keys** invalidate on deploys. **Event-based eviction by `cko_id`** invalidates on content, ACL or deletion changes. **TTLs** are the backstop. Evict *after* the index write commits, and evict again a few seconds later to catch requests that were in flight.

## Why it matters

A cache that isn't invalidated keeps serving answers built from deleted, revoked or outdated documents for as long as the TTL allows. If refresh is fast but caching is slow to forget, the system is effectively as stale as the longest TTL.

## The practice

### Three mechanisms

| Mechanism | Triggers | Handles |
|---|---|---|
| **Version in key** | Deploy of a new index, prompt, LLM or reranker version | Behavior changes |
| **Event-based by `cko_id`** | Refresh flow: content update, ACL change, deletion | Data changes |
| **TTL** | Time | Anything missed (backstop only) |

### Reverse index: `cko_id` → cache keys

On every cache write, register which sources the entry used:

```python
def cache_write(key: str, answer: Answer, ttl_s: int) -> None:
    pipe = redis.pipeline()
    pipe.set(key, serialize(answer), ex=ttl_s)
    for cko_id in answer.source_cko_ids:
        pipe.sadd(f"cko:{cko_id}:keys", key)
        pipe.expire(f"cko:{cko_id}:keys", ttl_s + 3600)   # outlive the entries it points to
    pipe.execute()
```

On a change event from the refresh flow:

```python
def invalidate(cko_id: str) -> None:
    keys = redis.smembers(f"cko:{cko_id}:keys")
    if keys:
        redis.delete(*keys)
    redis.delete(f"cko:{cko_id}:keys")
    sem_index.delete(filter={"cko_ids": cko_id})          # semantic cache entries, if stored separately
```

### Ordering and races

The classic race:

```
t0  request R reads index (old content)
t1  refresh writes new content to index
t2  refresh invalidates cache
t3  request R writes its answer (built from old content) into the cache   ← stale entry is back
```

Mitigations:

1. **Invalidate after the index write commits**, never before.
2. **Delayed second invalidation** ("double delete"): evict again after a delay longer than your p99 request time (e.g., 15–30 s).
3. **Version check on write**: store the `cko_version`s used in the entry. On write, skip caching if any of those CKOs has a newer version in the CKO store (a cheap batched lookup).

### What to invalidate on which event

| Event | Embedding cache | Exact / semantic response cache | Retrieval cache |
|---|---|---|---|
| Content change | Not needed (new hash = new key) | Evict by `cko_id` | Evict entries containing the CKO's chunks |
| ACL change | Not needed | **Evict by `cko_id`** (someone may have lost access) | Evict |
| Deletion / tombstone | Purge vectors of deleted text (see [Deletion propagation](../04-knowledge-refresh/deletion-propagation.md)) | Evict by `cko_id` | Evict |
| Prompt / model deploy | Not needed | Automatic through versioned keys | Not needed |
| Index rebuild | Not needed | Automatic through versioned keys | Automatic through versioned keys |

### Monitor it

- Invalidations per minute, by event type.
- **Stale-hit audit**: sample cache hits, and check that every source `cko_id@version` is still current. Should be ~0.
- Gap between source change time and cache eviction time.

## Pitfalls

- **TTL as the only mechanism.**
- **Invalidating before the index write.** The cache refills with old data immediately.
- **Forgetting ACL changes**, so a user removed from a group keeps getting cached answers from that group's documents.
- **Reverse-index sets that expire before their entries.** Invalidation then misses keys.
- **Forgetting the semantic cache**, which often lives in a different store.

## Checklist

- [ ] Every cache entry registers its source `cko_id`s.
- [ ] Refresh events trigger eviction for content, ACL and deletion changes.
- [ ] Eviction happens after the index write, with a delayed second eviction.
- [ ] Versions are part of every response and retrieval cache key.
- [ ] A stale-hit audit runs regularly.

## Related

- [Cache layers](cache-layers.md)
- [Change detection](../04-knowledge-refresh/change-detection.md)
- [Deletion propagation](../04-knowledge-refresh/deletion-propagation.md)
- [Versioning and lineage](../00-foundations/versioning-and-lineage.md)
