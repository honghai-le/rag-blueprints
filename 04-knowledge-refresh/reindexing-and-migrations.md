# Reindexing and migrations

> **TL;DR** — Never re-embed or re-chunk in place. Build a new index from the CKO store (blue/green), keep it in sync with live changes during the backfill, prove it on the golden set, then switch the alias. Keep the old index for a rollback window.

## Why it matters

You will rebuild the index more often than you expect:

| Trigger | Why it needs a full rebuild |
|---|---|
| New embedding model | Old and new vectors live in different spaces; similarity between them is meaningless |
| New chunking strategy | Chunk boundaries and IDs change |
| New parser version | Text and structure change; re-parse from raw originals |
| New contextual header template | Every chunk's embedded text changes |
| New search engine or schema | Different storage |

Doing this in place mixes old and new vectors during the migration. Retrieval quality drops unpredictably, and there's no clean rollback.

## The practice

### Blue/green flow

```mermaid
flowchart LR
  A["kb_v7 (live, alias kb_current)"] --- B["Build kb_v8 from CKO store"]
  B --> C["Dual-write live changes to v7 and v8"]
  C --> D{"Golden set: v8 ≥ v7?"}
  D -- no --> E[Fix, or abandon v8]
  D -- yes --> F["Shadow traffic (optional)"]
  F --> G[Switch alias kb_current → kb_v8]
  G --> H["Keep v7 for rollback window, then delete"]
```

1. **Build** the new index from the **CKO store**, not from the sources. It's faster, doesn't hit source rate limits, and is consistent.
2. **Keep it in sync** during the backfill:
   - **Dual-write**: the refresh flow writes changes to both indexes, or
   - **Watermark + replay**: record the time the backfill started, then replay all changes since that time before switching.
3. **Evaluate** on the golden set: recall@k, end-to-end answered precision, abstention rate, latency. The new index must be at least as good on the metrics that matter. See [Offline evaluation](../05-observability-and-evaluation/offline-evaluation.md).
4. **Shadow traffic** (optional): run a sample of production queries against both and compare the retrieved sets and gate decisions.
5. **Switch the alias** atomically. Caches roll over automatically because `index_version` is in their keys ([Cache layers](../03-cache-and-memory/cache-layers.md)).
6. **Keep the old index** for a rollback window (e.g., 7 days), then delete it.

### Re-calibrate what depends on the index

After a model or chunking change, re-check:

- The reranker calibration and the gate threshold τ ([Sufficiency gate](../02-serving/sufficiency-gate.md)).
- The semantic cache threshold, if the embedding model changed ([Semantic cache safety](../03-cache-and-memory/semantic-cache-safety.md)).
- HNSW parameters and quantization recall ([Index design](../01-ingestion/index-design.md)).

### Parser upgrades

- Re-parse from **raw originals** in the blob store.
- Compare confidence distributions between old and new parser versions.
- Only re-chunk and re-embed CKOs whose `content_hash` actually changed.
- Watch the quarantine rate. A parser upgrade can fix some documents and break others.

### Plan the cost and time

```
chunks × avg tokens per chunk × embedding price  = cost
chunks / (embedding throughput per second)        = time
```

For example, 10M chunks × 300 tokens = 3B tokens to embed. Check provider rate limits and run the backfill in the low-priority lane so it never delays real-time freshness ([Scaling](../01-ingestion/scaling.md)).

## Pitfalls

- **In-place re-embedding.** Mixed vector spaces.
- **Rebuilding from sources** instead of the CKO store.
- **Switching without an eval gate.**
- **Forgetting changes made during the backfill.** The new index is missing them.
- **Not re-calibrating thresholds** that depend on the model.

## Checklist

- [ ] Serving reads through an alias.
- [ ] Rebuilds run from the CKO store into a new index.
- [ ] Live changes are dual-written or replayed from a watermark.
- [ ] The golden set gates the alias switch.
- [ ] Gate, rerank calibration and semantic cache thresholds are re-checked after model changes.
- [ ] The old index is kept for a rollback window.

## Related

- [Versioning and lineage](../00-foundations/versioning-and-lineage.md)
- [Incremental updates](incremental-updates.md)
- [Index design](../01-ingestion/index-design.md)
- [Scaling](../01-ingestion/scaling.md)
