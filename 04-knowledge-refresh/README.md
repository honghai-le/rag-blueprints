# 04 — Knowledge refresh

How the index stays correct as sources change, permissions move and documents get deleted, and how serving knows whether what it found is still good.

```mermaid
flowchart LR
  subgraph Detect
    EV["Change events: CDC, webhooks, delta APIs"]
    CR["Scheduled reconciliation (cron)"]
  end
  EV --> Q[[Refresh queue]]
  CR --> Q
  Q --> F["Fetch + normalize + hash"]
  F --> D{What changed?}
  D -- nothing --> T[Update last_verified_at]
  D -- content --> RE[Re-chunk, embed changed chunks only]
  D -- ACL or metadata --> MD["Update metadata, no re-embedding"]
  D -- deleted --> TB["Tombstone now, purge later"]
  RE --> INV[Invalidate caches by cko_id]
  MD --> INV
  TB --> INV
```

## Docs

| Doc | Summary |
|---|---|
| [Change detection](change-detection.md) | Events first for speed, scheduled reconciliation for completeness |
| [Incremental updates](incremental-updates.md) | Content and metadata hashes; re-embed only what changed; no half-updated documents |
| [Deletion propagation](deletion-propagation.md) | Tombstones, purging every copy, and canary documents to prove it works |
| [Freshness policy](freshness-policy.md) | Per-source rules for maximum staleness and what to do when it's exceeded |
| [Serving-time freshness check](serving-time-freshness-check.md) | How each request checks that its evidence is still valid, without calling the sources |
| [Reindexing and migrations](reindexing-and-migrations.md) | Blue/green rebuilds for embedding model, chunker, parser or engine changes |

## Two kinds of "outdated"

| | Sync staleness | Content staleness |
|---|---|---|
| Meaning | Our copy is older than the source | The source itself is out of date |
| Example | Salesforce updated an hour ago, our index still has yesterday's stage | A wiki page nobody has reviewed since 2021 |
| Measured by | `now − last_verified_at` | `review_after`, `superseded_by`, owner reviews |
| Fixed by | Change detection + reconciliation | Content owners, with signals from this system |

## Rules

1. **Events for speed, cron for completeness.** Neither alone is enough.
2. **Deletion is a first-class event**, with its own SLA and tests.
3. **Hash everything.** Unchanged content is never re-embedded.
4. **Freshness policy is configuration**, per source, with an owner.
5. **Serving never calls the source** to check freshness. It checks metadata. See [ADR 0009](../adr/0009-metadata-based-freshness-check.md).
