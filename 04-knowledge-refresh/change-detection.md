# Change detection

> **TL;DR** — Use the source's change feed (CDC, webhooks, delta APIs) to pick up changes within minutes, and a scheduled **reconciliation** job (cron) to catch what the feed missed, especially deletions. Make processing idempotent and order-safe, and alert when reconciliation finds drift.

## Why it matters

| Approach alone | What goes wrong |
|---|---|
| Cron full re-ingestion only | Data is stale for up to a full cycle; cost scales with corpus size, not change volume; rate limits get hit |
| Events only | A missed event (outage, retention window passed, bug) causes **silent, permanent drift**. Deletions are the most often missed |

Together, events give speed and reconciliation gives a guarantee.

## The practice

### Change mechanisms by source type (examples)

| Source | Real-time mechanism | Reconciliation input |
|---|---|---|
| Salesforce | Change Data Capture events | Query IDs + `SystemModstamp`; query deleted records |
| Workday | Incremental extracts of changes since the last run (including effective-dated changes) | Full ID list from a scheduled report |
| SharePoint / OneDrive | Microsoft Graph delta queries + change notifications | Delta from a stored token, or a full listing |
| Google Drive | Changes API with a page token | Full file listing |
| Confluence | Webhooks; search by last-modified | Full page listing per space |
| Object storage (S3, GCS, Azure Blob) | Event notifications | Object inventory listing |
| Databases | CDC from the transaction log (e.g., Debezium, logical replication) | Primary-key snapshot comparison |

### Event processing rules

1. **At-least-once delivery → idempotent processing.** Key by `(cko_id, source version or modstamp)`. A duplicate does nothing.
2. **Order safety.** Ignore an event whose source modstamp is older than the one stored on the CKO.
3. **Store the cursor** (replay ID, delta token, page token) only after processing succeeds.
4. **Know your retention window.** Change feeds keep events for a limited time (Salesforce CDC, for example, keeps them for about three days). If an outage is longer than the window, trigger a full reconciliation for that source.
5. **Permission changes are events too.** Group membership and sharing changes must flow like content changes ([Access control](../00-foundations/access-control.md)).
6. **Priority lane.** Refresh events go to the real-time queue, ahead of bulk backfills.

### Reconciliation job

Runs per source on a schedule set by its freshness policy ([Freshness policy](freshness-policy.md)):

```python
def reconcile(source: str) -> DriftReport:
    src = connector(source).list_all_ids_with_versions()       # {source_id: modstamp_or_hash}
    ours = cko_store.list_active(source)                       # {source_id: (cko_id, modstamp, deleted)}

    missing   = src.keys() - ours.keys()                       # never ingested or lost
    orphaned  = ours.keys() - src.keys()                       # deleted in source, still active here
    outdated  = {i for i in src.keys() & ours.keys() if src[i] != ours[i].modstamp}

    enqueue_ingest(missing | outdated)
    enqueue_tombstone(orphaned)
    mark_verified(src.keys() & ours.keys() - outdated)         # updates last_verified_at
    return DriftReport(source, len(missing), len(orphaned), len(outdated))
```

- **Drift should be near zero.** Consistent drift means the event pipeline has a bug. Alert on it.
- `last_verified_at` is updated for unchanged items too. That is what makes freshness measurable.
- For huge sources, reconcile by partition (per space, per object type, per date range) across the day.

### Effective-dated changes

HR and policy systems often record future-dated changes ("new leave policy effective 1 Jan"). Ingest them as soon as they're known, with `effective_from` set. The serving filter `effective_from ≤ now < valid_until` makes them visible at the right moment, with no special job on that date.

### Don't trust file timestamps

Copies, migrations and restores keep or reset modification times. For files, compare **content hashes**, not timestamps ([Incremental updates](incremental-updates.md)).

## Pitfalls

- **Cron-only full re-ingestion.**
- **Events-only with no reconciliation.**
- **Ignoring permission-change events.**
- **Advancing the cursor before processing succeeds**, which loses events on crash.
- **No drift metric**, so the event pipeline can fail silently for weeks.

## Checklist

- [ ] Every source has a real-time mechanism, or a documented reason why not.
- [ ] Every source has a reconciliation job scheduled within its freshness policy.
- [ ] Processing is idempotent and ignores out-of-order events.
- [ ] Cursors are stored after successful processing, and retention windows are known.
- [ ] Drift is reported per source and alerted on.

## Related

- [Incremental updates](incremental-updates.md)
- [Deletion propagation](deletion-propagation.md)
- [Freshness policy](freshness-policy.md)
- [Single pipeline design](../01-ingestion/single-pipeline-design.md)
