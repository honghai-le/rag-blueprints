# Serving-time freshness check

> **TL;DR** — Every request checks that its evidence is still valid using **metadata**, not live calls to the sources: hard filters exclude deleted, not-yet-effective and expired content; after reranking, each top chunk's staleness is compared with its freshness policy; stale evidence is excluded or caveated; and a stale hit triggers a priority refresh. A per-source health status acts as a circuit breaker when a sync is broken.

## Why it matters

The goal: "each time the serving flow runs, it checks that the knowledge is still good." The obvious version, calling Salesforce or Workday for every retrieved chunk, fails:

| Live source check | Problem |
|---|---|
| Latency | +0.5–3 s per call; breaks the 10 s budget |
| Rate limits | SaaS APIs have daily limits that serving traffic would exhaust |
| Availability | A source outage takes the assistant down with it |
| Permissions | Each check needs the user's delegated credentials |

Checking metadata gives almost the same safety in milliseconds, as long as the refresh flow keeps `last_verified_at` current. See [ADR 0009](../adr/0009-metadata-based-freshness-check.md).

## The practice

### Steps per request

```mermaid
flowchart LR
  A["Hard filters in retrieval: deleted = false, valid now"] --> B[Rerank]
  B --> C{"For each top chunk: staleness > policy max?"}
  C -- no --> OK[Use as evidence]
  C -->|"yes, policy = exclude"| X[Drop + emit stale_hit]
  C -->|"yes, policy = caveat"| CV["Use + add 'as of' note + emit stale_hit"]
  X --> G[Sufficiency gate]
  OK --> G
  CV --> G
```

1. **Retrieval hard filters** (inside the search): `deleted = false AND effective_from ≤ now AND (valid_until IS NULL OR valid_until > now)` and `superseded_by IS NULL` unless history was asked for.
2. **After reranking**, for each candidate going to generation:

   ```python
   def apply_freshness(chunks, policies, source_health, now):
       kept = []
       for c in chunks:
           p = policies.resolve(c)
           stale = (now - c.last_verified_at) > p.max_staleness or source_health[c.source_system].broken
           if not stale:
               kept.append(c)
               continue
           emit("stale_hit", cko_id=c.cko_id, source=c.source_system)   # triggers priority refresh
           if p.on_stale == "exclude":
               continue
           if p.on_stale == "caveat":
               c.caveat = f"as of {c.last_verified_at:%Y-%m-%d %H:%M} UTC"
           kept.append(c)
       return kept
   ```
3. **The gate** decides with what is left. If exclusion removed the evidence, the abstention says the information is being refreshed.
4. **Generation** shows the caveat ("According to the CRM as of 07 Dec 09:00 UTC ...").

### Self-healing: stale hits trigger refresh

A `stale_hit` event puts the CKO at the front of the refresh queue. Frequently asked-about content therefore gets refreshed first, and the next request finds it fresh.

### Source health as a circuit breaker

The refresh flow publishes a health record per source:

```yaml
source_health:
  salesforce: {last_successful_sync: "2026-12-07T08:55:00Z", drift: 0, broken: false}
  workday:    {last_successful_sync: "2026-12-05T02:00:00Z", drift: 0, broken: true}   # sync failing for 2 days
```

When a source's last successful sync is older than its policy's `max_staleness`, mark it `broken`. Serving then treats **all** its content as stale (exclude or caveat by policy), and an alert goes to the policy owner. Without it, a broken sync keeps serving "fresh-looking" data whose `last_verified_at` silently ages.

### When live data really is needed

Some questions need the current value ("What's the current stage of the Globex deal?" for a sales manager in a meeting). These go to the **structured route** with a live API call, by design ([Routing](../02-serving/routing.md)). That is a tool call with its own latency budget, not a freshness check on RAG evidence.

### Metrics

- Stale-hit rate per source (should be low; spikes mean refresh lag).
- Exclusions that caused abstentions.
- Source health status and sync age.

## Pitfalls

- **Calling sources on every request.**
- **Checking only `last_modified`** (when the source changed), not `last_verified_at` (when we last confirmed). Unchanged content looks stale, or broken syncs look fresh.
- **No source-level circuit breaker.**
- **Silent exclusion.** Users see an abstention with no explanation.
- **Caveats that never show up in answers** because the prompt ignores them.

## Checklist

- [ ] Deleted, not-yet-effective, expired and superseded content is excluded by hard filters.
- [ ] Top chunks are checked against their freshness policy after reranking.
- [ ] Stale hits emit events that trigger priority refresh.
- [ ] A broken source sync marks all its content stale and alerts the owner.
- [ ] Caveats appear in generated answers.

## Related

- [Freshness policy](freshness-policy.md)
- [Change detection](change-detection.md)
- [Sufficiency gate](../02-serving/sufficiency-gate.md)
- [Retrieval](../02-serving/retrieval.md)
- [ADR 0009 — Metadata-based freshness check](../adr/0009-metadata-based-freshness-check.md)
