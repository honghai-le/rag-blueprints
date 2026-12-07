# Index design

> **TL;DR** — Use one engine that does **filtered vector search** (the filter is applied during graph traversal, not after), **BM25 full-text search**, and indexed metadata fields, with aliases and atomic upserts and deletes. Store IDs and codes as exact keyword fields as well as text. Tune HNSW parameters for recall on your golden set, not for speed alone.

## Why it matters

The plan "filter by metadata, then hybrid search" only works if the index supports it well. Two failure modes are common:

- **Filtered search returns too few results.** With a plain HNSW index, a restrictive filter (one tenant, one department, one year) can leave the graph search with almost no reachable matching nodes. You ask for 50 results and get 6, or the wrong 50.
- **Exact terms are missed.** Dense vectors are bad at exact strings like `INV-2026-00417`, `HR-POL-012` or rare product names. Without BM25 or keyword fields, these questions fail.

## The practice

### Engine requirements

| Capability | Why |
|---|---|
| Filter-aware vector search | Pre-filtering without recall collapse |
| BM25 / full-text with language analyzers | Exact terms, names, codes, acronyms |
| Indexed metadata fields (keyword, range, boolean) | Fast hard filters (tenant, ACL, dates, deleted) |
| Upsert and delete by ID, in batches | Incremental updates and tombstones |
| Aliases | Zero-downtime reindexing and rollback |
| Quantization + rescoring | Memory at scale |
| Horizontal sharding and replicas | Growth in corpus and QPS |

### Engine options (examples, not endorsements)

| Engine | Good fit | Watch out for |
|---|---|---|
| Postgres + pgvector + full-text search | Up to a few million chunks; transactional with the CKO store; one system to operate | Use pgvector ≥ 0.8 iterative index scans for filtered queries; BM25 quality depends on the extension used |
| Qdrant | Filter-aware HNSW with payload indexes; switches to exact search for very selective filters | BM25 via sparse vectors; plan text analysis carefully |
| Weaviate | Built-in hybrid search and filter strategies | Operating at very large scale |
| OpenSearch / Elasticsearch | Mature BM25 and analyzers, filtered kNN, aliases | Vector memory and tuning |
| Vespa | Very large scale, rich ranking expressions | Steeper learning curve |

Choose by running your golden set on a realistic sample, not by feature lists alone.

### Schema

| Field | Index type | Purpose |
|---|---|---|
| `chunk_id`, `cko_id` | Keyword (ID) | Upsert, delete, dedupe |
| `tenant_id`, `acl.allow`, `acl.deny` | Keyword | Hard security filters |
| `deleted` | Boolean | Tombstone filter |
| `effective_from`, `valid_until` | Date range | Validity filter |
| `object_type`, `source_system`, `language`, `sensitivity` | Keyword | Common filters |
| A few business fields (region, department, ...) | Keyword | Soft filters |
| `header + text` | Full-text (BM25), per-language analyzer | Keyword retrieval |
| `codes` (IDs and codes extracted from the text) | Keyword (exact) | Exact-match boosting |
| `embedding.vector` | Vector (HNSW, cosine) | Dense retrieval |
| `parse_confidence`, `cko_version`, `index_version` | Stored / numeric | Serving logic and audit |

### Handling selective filters

| Filter selectivity | Approach |
|---|---|
| Broad (most of the corpus matches) | Normal filtered HNSW |
| Selective (a small share matches) | Filter-aware traversal; raise `ef_search`; pgvector iterative scans |
| Very selective (a few thousand chunks) | **Exact (brute-force) search over the filtered set.** It's fast at that size and has perfect recall |
| A tenant is always the filter | Physical partition per large tenant ([Data organization](data-organization.md)) |

Some engines choose between graph search and exact search automatically from estimated filter cardinality. Know which yours does.

### HNSW tuning

| Parameter | Effect | Practice |
|---|---|---|
| `M` (graph degree) | Higher = better recall, more memory | Start at 16–32 |
| `ef_construction` | Higher = better graph, slower build | Start at 100–200 |
| `ef_search` | Higher = better recall, slower queries | Tune: raise until recall@50 on the golden set stops improving |

Measure recall of approximate search against exact search on a sample. Accept no more than ~1–2 points of loss.

### BM25 analysis

- Use a language analyzer per language (stemming, stop words) for `text`.
- Keep codes and IDs untokenized in a keyword field.
- Add synonyms and acronyms from the domain glossary.
- Index the contextual header with the text, so "Vietnam" in the header matches even if the paragraph doesn't say it.

## Pitfalls

- **Post-filtering vector results** ("get top 100, then drop non-matching"). Recall collapses for selective filters, and it is a security risk.
- **Dense-only retrieval.** IDs, codes and rare names get missed.
- **Default HNSW parameters never checked against recall.**
- **No aliases.** Rebuilds cause downtime or risky in-place changes.
- **Every field indexed.** Memory and write cost grow with little benefit.

## Checklist

- [ ] The engine supports filter-aware vector search, BM25, aliases and batch delete.
- [ ] Hard filter fields (tenant, ACL, deleted, validity) are indexed.
- [ ] Codes and IDs are indexed as exact keywords.
- [ ] Approximate-search recall was measured against exact search.
- [ ] Very selective filters fall back to exact search or a dedicated partition.

## Related

- [Data organization](data-organization.md)
- [Retrieval](../02-serving/retrieval.md)
- [Scaling](scaling.md)
- [ADR 0002 — Filter then hybrid search](../adr/0002-filter-then-hybrid-search.md)
