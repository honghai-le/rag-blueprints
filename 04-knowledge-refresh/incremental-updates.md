# Incremental updates

> **TL;DR** — Keep two hashes per CKO: `content_hash` (text and content fields) and `meta_hash` (ACL and filterable metadata), plus a hash per chunk. Content changed → re-chunk, re-embed only chunks with new hashes. Metadata changed → update metadata only. Nothing changed → just update `last_verified_at`. Write new chunks before deleting old ones, so readers never see a half-updated document.

## Why it matters

A typo fix in a 300-page manual shouldn't re-embed 900 chunks. A permission change shouldn't re-embed anything. Without hashing, refresh cost grows with corpus size instead of change volume, and teams respond by refreshing less often, which hurts freshness.

## The practice

### Decision table

| `content_hash` | `meta_hash` | Action | Re-embedding | Review |
|---|---|---|---|---|
| same | same | Update `last_verified_at` | None | None |
| same | changed | Update metadata on CKO and all its chunks (ACL, dates, fields); invalidate caches | None | None: applies at once, also to a version waiting in staging |
| changed | any | Re-chunk; diff chunk hashes; embed new hashes only; write the new version to **staging**; bump `version` | Changed chunks only | The changed chunks are reviewed as a diff. The approved version keeps serving until then |

Content changes go through [Review and publish](../01-ingestion/review-and-publish.md): on approval, the staged chunks are copied to the live index with the steps below and caches are invalidated. Metadata changes never wait, because a permission removal or an expiry must take effect now.

### Flow for a content change

The same steps run when an approved version is published from staging (`index` is then the live index, and the vectors are copied from staging instead of embedded again):

```python
def apply_content_change(cko: CKO) -> None:
    new_chunks = chunk(cko)                                   # deterministic chunk_ids
    old_chunks = index.chunks_of(cko.cko_id)

    old_by_hash = {c.content_hash: c for c in old_chunks}
    to_embed = [c for c in new_chunks if c.content_hash not in old_by_hash]
    vectors = embed_with_cache(to_embed)                      # embedding cache hit for anything seen before

    index.upsert(new_chunks, vectors)                         # 1. write new / updated chunks first
    stale_ids = {c.chunk_id for c in old_chunks} - {c.chunk_id for c in new_chunks}
    index.delete(stale_ids)                                   # 2. then remove chunks that no longer exist

    cko_store.save(cko, version=cko.version + 1)              # 3. record the new version
    invalidate_caches(cko.cko_id)                             # 4. after the index write commits
```

### Atomicity: no half-updated documents

Readers must never see a document with some old and some new chunks missing.

| Engine supports transactions (e.g., Postgres) | Engine doesn't |
|---|---|
| Upsert + delete in one transaction | **Insert new, then delete old.** A brief window with both versions is acceptable. Deduplicate by `cko_id` + highest `cko_version` at retrieval. A window with *neither* is not acceptable |

### Hash what matters

- `content_hash` = sha256 of normalized `body_md` + content-bearing fields. Normalize whitespace and line endings first, so formatting-only changes don't trigger re-embedding.
- `meta_hash` = sha256 of ACL + filterable fields + validity dates.
- Chunk `content_hash` = sha256 of `header + text`. If a section heading changes, the header changes, so the chunk is re-embedded. That's correct, because the context changed.

### When incremental isn't enough

Some changes affect every chunk and need a full rebuild into a new index ([Reindexing and migrations](reindexing-and-migrations.md)):

- New embedding model
- New chunking strategy version
- New parser version (re-parse from raw originals)
- Changes to the contextual header template

## Pitfalls

- **Re-embedding whole documents** on any change.
- **One hash for content and metadata.** ACL changes then trigger full re-embedding, or worse, get skipped.
- **Delete-then-insert** on engines without transactions. The document briefly disappears.
- **Random chunk IDs.** Unchanged chunks can't be matched, so everything is rewritten.
- **Invalidating caches before the write commits** ([Cache invalidation](../03-cache-and-memory/cache-invalidation.md)).

## Checklist

- [ ] CKOs have separate `content_hash` and `meta_hash`; chunks have their own hash.
- [ ] Only new chunk hashes are embedded.
- [ ] Metadata-only changes never re-embed.
- [ ] Writes are atomic, or insert-then-delete with deduplication at retrieval.
- [ ] Cache invalidation follows the index write.

## Related

- [Change detection](change-detection.md)
- [Review and publish](../01-ingestion/review-and-publish.md)
- [Reindexing and migrations](reindexing-and-migrations.md)
- [Enrichment and embedding](../01-ingestion/enrichment-and-embedding.md)
- [Cache invalidation](../03-cache-and-memory/cache-invalidation.md)
