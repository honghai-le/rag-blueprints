# Short-term memory

> **TL;DR** — Keep per-session state in Redis (no eviction, sliding TTL): the last few turns, a running summary, and **resolved entity slots** ("it" = Opportunity Globex Renewal). Use it to rewrite follow-ups into standalone queries. Don't dump the raw history into the generation prompt. Bind it to one user, keep PII tokenized, and delete it when the session ends.

## Why it matters

Conversations are full of references to earlier turns:

> User: "What's the status of the Globex renewal?"
> Assistant: "It's in Negotiation, amount 52,000 USD, closing 20 Dec [1]."
> User: "Who owns **it**, and what was the **last activity**?"

Without memory, the second question can't be answered. With too much memory (the full transcript in every prompt), latency and cost grow, and old turns confuse retrieval.

## The practice

### What to store

| Item | Example | Used by |
|---|---|---|
| Last N turns (N ≈ 3–5), tokenized | Question, final answer, cited `cko_id`s | Query rewrite |
| Running summary | "User is asking about the Globex renewal opportunity" | Query rewrite, when history exceeds N turns |
| **Entity slots** | `{opportunity: 7aa0...12, account: "Globex"}` | Resolving "it", "that customer", "the same policy" |
| Active filters | `{country: VN}` set earlier in the conversation | Default soft filters for follow-ups |
| Last route | `rag` | Continuity hints for the router |

### Storage

```
key:    session:{tenant_id}:{user_id}:{session_id}
type:   Redis hash (turns as a capped list, slots and filters as JSON fields)
TTL:    sliding, 30–60 minutes of inactivity
policy: noeviction instance or keyspace, separate from caches
```

### How it is used

1. Query understanding receives the **summary + last turns + slots**, not the full transcript.
2. It produces a **standalone query** ([Query translation](../02-serving/query-translation.md)).
3. Retrieval, caching and generation work on the standalone query. Generation gets the conversation only as far as the question needs.
4. After the response, update slots and turns (async, off the request path).

### Security and privacy

- Bound to **one user and one session**. Never shared, never used for other users' caches.
- Stored **tokenized** ([PII handling](../02-serving/pii-handling.md)). The vault mapping has the same lifetime as the session.
- Deleted on logout or session end. The TTL handles abandoned sessions.
- Session memory is not a source of truth. Facts in it came from cited sources, which may change. Re-retrieve rather than re-using an old answer as evidence.

## Pitfalls

- **Full transcript in every prompt.** Slow, costly, and noisy for retrieval.
- **Using a previous *answer* as evidence** for a new one. Errors compound, and the source may have changed.
- **Sharing a Redis instance with LRU caches.** Sessions vanish under memory pressure.
- **Raw PII in session storage.**
- **No entity slots**, so pronouns are resolved by guesswork.

## Checklist

- [ ] Session state is stored per user and session with a sliding TTL.
- [ ] The memory store doesn't evict under cache pressure.
- [ ] Query understanding gets summary + last turns + slots, not the full transcript.
- [ ] Stored content is tokenized.
- [ ] Previous answers are never used as evidence.

## Related

- [Long-term memory](long-term-memory.md)
- [Query translation](../02-serving/query-translation.md)
- [PII handling](../02-serving/pii-handling.md)
- [Cache layers](cache-layers.md)
