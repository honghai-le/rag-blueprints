# Scaling

> **TL;DR** — Scale along four separate axes: corpus size (quantization, partitioning, sharding), ingestion throughput (queue-based stateless workers, batching, separate backfill lane), query load (replicas, caching, batched reranking) and tenants (dedicated partitions for big ones). Because the index is rebuildable from the CKO store, you can change engines later without re-ingesting from sources.

## Why it matters

A design that works at 200k chunks can fail at 50M in ways that hurt accuracy, not just speed: filtered recall drops, ingestion lag makes data stale, and a full re-embed for a model upgrade takes weeks. Planning the scaling path early costs little. Retrofitting it under load costs a lot.

## The practice

### Know which axis is growing

| Axis | Symptom when it hits the limit | Main levers |
|---|---|---|
| Corpus size | Memory pressure, slower retrieval, lower filtered recall | Quantization, partitioning, sharding, tiering |
| Ingestion throughput | Queue lag grows, freshness SLA missed | More workers, batching, priority lanes |
| Query load (QPS) | p95 latency rises at peak | Replicas, caching, batched reranking |
| Tenants | Noisy neighbors, slow per-tenant operations | Dedicated partitions for large tenants |

### Corpus size

**Memory math.** For 10M chunks at 1,024 dimensions:

| Representation | Vector memory | Note |
|---|---|---|
| float32 | ~41 GB | Baseline |
| int8 (scalar quantization) | ~10 GB | Usually negligible recall loss |
| binary (1 bit per dimension) | ~1.3 GB | Needs rescoring with full vectors |

HNSW graph links add roughly `M × 2 × 4 bytes` per vector on top of this.

- **Quantize and rescore.** Search with quantized vectors, then rescore the top candidates with full-precision vectors (kept on disk). The reranker recovers any small loss that remains.
- **Reduce dimensions** if the model supports it (Matryoshka-style embeddings can be truncated). Re-check recall on the golden set.
- **Partition** by tenant ([Data organization](data-organization.md)) and **shard** large partitions.
- **Tier** cold data: archived or superseded document versions move to a cheaper index that is searched only when explicitly asked for.

### A rough engine ladder

| Chunks | Typical setup |
|---|---|
| < ~5M | Postgres + pgvector + full-text search. One database, simplest operations |
| ~5M – 500M | Dedicated search engine, sharded, quantized, replicated |
| > 500M | Engines built for very large scale, aggressive quantization, tiering |

These are orders of magnitude, not hard limits. Move when *measured* recall or latency on your golden set degrades, not on a schedule.

### Ingestion throughput

- **Queues + stateless workers**, autoscaled on queue depth and age of the oldest message.
- **Split stages into separate worker pools**: download, OCR/vision parsing (GPU, slow), normalization (fast), embedding (rate-limited API or GPU). Slow stages must not block fast ones.
- **Two lanes:** real-time changes get priority over bulk backfills.
- **Batch embedding** requests, and respect provider rate limits with a token bucket.
- **Embedding cache** by content hash, so re-runs and re-chunking experiments mostly hit the cache.
- **Backpressure:** if the index write rate is saturated, slow consumers down instead of failing writes.

### Query load

- **Index replicas** for read throughput.
- **Reranker on GPU with dynamic batching**, or a hosted API with enough concurrency.
- **Caches** ([Cache layers](../03-cache-and-memory/cache-layers.md)) absorb repeated questions.
- **Separate pools** for interactive serving and batch evaluation runs, so evals never slow production.

### Plan for migrations from day one

- Deterministic IDs + CKO store as source of truth → any index can be rebuilt from the CKO store, faster than re-crawling sources.
- Aliases → switch indexes without deploys.
- Golden set → prove the new setup is at least as accurate before switching.

See [Reindexing and migrations](../04-knowledge-refresh/reindexing-and-migrations.md).

### Watch these numbers

- p95 retrieval latency against corpus size
- recall@50 on the golden set after every quantization or sharding change
- queue lag and age of oldest message per lane
- full index rebuild time (your recovery time if an index is lost)
- cost per 1,000 ingested documents and per 1,000 queries

## Pitfalls

- **Scaling the engine before measuring.** Many systems at a few million chunks run fine on Postgres.
- **Quantizing without re-checking recall.**
- **One worker pool for every stage.** OCR backlogs then delay everything.
- **Backfills sharing a queue with real-time changes.** Freshness SLAs break during every migration.
- **No rebuild plan.** The first embedding model upgrade becomes a crisis.

## Checklist

- [ ] Vector memory is estimated for the next 12 months of growth.
- [ ] Quantization is evaluated on the golden set before rollout.
- [ ] Ingestion stages have separate worker pools and autoscaling signals.
- [ ] Real-time and backfill lanes are separate.
- [ ] A full rebuild from the CKO store is tested and timed.

## Related

- [Data organization](data-organization.md)
- [Index design](index-design.md)
- [Single pipeline design](single-pipeline-design.md)
- [Reindexing and migrations](../04-knowledge-refresh/reindexing-and-migrations.md)
