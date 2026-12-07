# Deletion propagation

> **TL;DR** — When a source item is deleted, archived or revoked, set a **tombstone** (`deleted = true`) right away so retrieval excludes it in seconds. Then purge every copy (index, CKO store, blobs, caches, embeddings, memory, traces, eval data) within a defined SLA. Prove it works every day with **canary documents** that are created, deleted and probed automatically.

## Why it matters

Documents are usually deleted for a reason: wrong, superseded, legally withdrawn, or shared by mistake. Serving a deleted document is worse than serving a stale one:

- An **accuracy** incident: the content was withdrawn because it was wrong.
- A **compliance** incident: erasure requests ("right to be forgotten") and legal takedowns have deadlines.
- A **security** incident: a file shared by mistake is still answerable after it was unshared.

Deletions are also the change type most often missed: a delete doesn't always emit an event, and a missing item is invisible to a crawler that only looks at what exists.

## The practice

### Types of deletion

| Type | Example | Treat as |
|---|---|---|
| Hard delete in source | Page deleted | Delete |
| Archive / soft delete | Opportunity archived | Delete (or move to an archive index, if the product needs it) |
| Permission revoked | File unshared from a group | ACL change. For the affected users, it is a deletion |
| Expiry | `valid_until` passed | Filtered at serving; no purge needed |
| Superseded | New version of a policy published | Old version gets `superseded_by`; retrieval prefers current |
| Erasure / legal request | Data subject request | Delete + purge everywhere within the legal deadline |

### Two phases: tombstone, then purge

```mermaid
sequenceDiagram
  participant S as Source
  participant R as Refresh worker
  participant C as CKO store
  participant I as Index
  participant K as Caches
  participant P as Purge job
  S->>R: delete event (or reconciliation finds orphan)
  R->>C: deleted = true, deleted_at = now
  R->>I: set deleted = true on all chunks
  R->>K: invalidate by cko_id
  Note over I: Retrieval hard filter excludes it from now on
  P->>I: physically delete chunks (within SLA)
  P->>C: delete content or keep minimal tombstone record
  P->>P: purge blobs, embedding cache, memory, traces, eval items
```

- **Phase 1 (seconds to minutes):** tombstone + cache invalidation. Serving stops using the content.
- **Phase 2 (hours, or per legal deadline):** physical purge of every copy.

Keep a minimal tombstone record (`cko_id`, `deleted_at`, reason) without content, so late or replayed events can't resurrect the item.

### Where copies live (purge checklist)

| Location | Contains | Purge action |
|---|---|---|
| Search index | Chunks, vectors | Delete by `cko_id` |
| CKO store | Content + version history | Delete content; keep minimal tombstone |
| Raw blob store | Originals, converted files | Delete all versions |
| Embedding cache | Vectors of the text (vectors can leak content) | Delete by chunk hashes |
| Response, semantic, retrieval caches | Answers built from it | Invalidate by `cko_id` |
| Long-term memory | Facts derived from it | Delete linked memories (erasure requests) |
| Traces and logs | Retrieved text in spans | Retention policy; targeted deletion for erasure requests |
| Golden dataset | Questions and expected answers about it | Flag items for review; remove for erasure |
| Backups | Everything | Expire on the backup retention schedule; document it |

### Canary documents

Test deletion end to end, every day, automatically:

1. Create a synthetic document in each source with a unique phrase ("Canary policy 7f3a9: the sky is green on Tuesdays").
2. Wait for ingestion. Probe with a query until it's answerable, and record the time to available.
3. Delete it in the source.
4. Probe until the system stops answering from it, and record the **time to not-served**.
5. Alert if time to not-served exceeds the deletion SLA, or if the canary never appears.

### Deletion SLOs (starting points)

| Path | Target |
|---|---|
| Event-driven delete → not served | ≤ 15 minutes |
| Missed event → caught by reconciliation → not served | ≤ reconciliation interval (e.g., 24 h) |
| Physical purge of all copies | ≤ 7 days, or the legal deadline if shorter |

## Pitfalls

- **Relying on crawls** that only see what exists.
- **Purging the index but not the caches**, or the embedding cache, or traces.
- **Deleting the tombstone record**, so a replayed old event resurrects the document.
- **Forgetting permission revocations.**
- **No end-to-end test.** Deletion bugs are found by users or auditors.

## Checklist

- [ ] Deletions set a tombstone that retrieval filters on immediately.
- [ ] Reconciliation detects orphans (active here, missing in source).
- [ ] A purge job removes every copy listed above within the SLA.
- [ ] Minimal tombstone records prevent resurrection.
- [ ] Canary documents measure time to not-served daily, with alerts.

## Related

- [Change detection](change-detection.md)
- [Cache invalidation](../03-cache-and-memory/cache-invalidation.md)
- [Long-term memory](../03-cache-and-memory/long-term-memory.md)
- [Golden dataset](../05-observability-and-evaluation/golden-dataset.md)
