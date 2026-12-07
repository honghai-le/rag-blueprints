# Enrichment and embedding

> **TL;DR** — Enrich CKOs with metadata that improves filtering and ranking (entities, dates, categories, summaries, acronym expansions). Any metadata an LLM extracts needs a confidence score before it is used as a filter. Choose the embedding model by recall on *your* golden set, record its version, batch requests and cache vectors by content hash.

## Why it matters

Raw documents rarely carry the metadata that questions depend on. "What's the 2026 travel policy?" needs an effective date. "Show Globex issues" needs a normalized customer entity. Enrichment adds these fields. But a wrong extracted field used as a filter silently hides the right answer. And an embedding model chosen from a public leaderboard may do poorly on your domain's vocabulary.

## The practice

### Enrichment tasks

| Task | Output field | Method | Used for |
|---|---|---|---|
| Language detection | `language` | Fast classifier | Analyzer choice, filter |
| Document classification | `fields.category` | Classifier or LLM | Soft filter, routing |
| Entity extraction + linking | `entities` | NER + matching to known entity lists (customers, products, people) | Boosting, entity checks in the gate |
| Effective date extraction | `effective_from`, `valid_until` | Patterns + LLM for phrases like "valid from 1 Jan 2026" | Temporal filters |
| Summary | `summary` | Small LLM | Contextual chunk headers |
| Acronym and synonym expansion | Extra BM25 terms | Domain glossary | Keyword recall ("PTO" ↔ "paid time off") |
| Injection scan | `fields.injection_risk` | Same classifier as the input guardrail | Flag documents that contain instructions aimed at the model |

### Confidence rules for extracted metadata

Not all metadata is equally trustworthy:

| Origin | Trust | Use as hard pre-filter? |
|---|---|---|
| Source system field (Salesforce `StageName`) | High | Yes |
| Deterministic rule (regex date in a known template) | High | Yes |
| LLM or classifier with confidence ≥ threshold | Medium | Only for soft filters, and only with high confidence |
| LLM or classifier with low confidence | Low | **No.** Store for boosting only, or don't store |

Record where each field came from (`fields_provenance`) so query construction knows which fields are safe to filter on. See [Query construction](../02-serving/query-construction.md).

### Embedding model choice

1. Shortlist 3–4 models (hosted and open source) that support your languages and context length.
2. Embed a sample of your corpus with each and run the golden set retrieval queries.
3. Compare **recall@50** and **recall@5 after reranking**, plus latency and cost.
4. Pick the best on *your* data. Public benchmark rank is only a filter for the shortlist.

Also check:

- **Multilingual needs.** One multilingual model is usually simpler than translating everything.
- **Asymmetric models.** Some expect different prefixes or modes for queries and documents. Use them consistently.
- **Dimension and quantization support.** These affect memory at scale ([Scaling](scaling.md)).

### Embedding operations

- **What to embed:** `header + text` for chunks, the card for records. Never restricted fields.
- **Batching:** send 64–256 texts per request (within provider limits) with rate limiting and retry.
- **Embedding cache:** key = `sha256(model_version + text)`. Unchanged chunks are never re-embedded, which saves most of the cost of refreshes and re-chunking experiments.
- **Normalize** vectors if the index uses cosine or dot-product similarity.
- **Record** `embedding.model` and `embedding.model_version` on every chunk.
- **Changing models means a full reindex** into a new index. Never mix models in one index. See [Reindexing and migrations](../04-knowledge-refresh/reindexing-and-migrations.md).

## Pitfalls

- **Hard filters on LLM-guessed metadata.** One misclassified document becomes invisible.
- **Choosing an embedding model by leaderboard only.**
- **Embedding without a version tag.** Migrations then become guesswork.
- **No embedding cache.** Every refresh re-embeds unchanged text.
- **Forgetting BM25 synonyms.** Dense search covers some paraphrases. Acronyms and internal codes still need keyword help.

## Checklist

- [ ] Every enriched field has a recorded origin and confidence.
- [ ] Only high-trust fields are used as hard pre-filters.
- [ ] The embedding model was chosen by recall on the golden set.
- [ ] Every chunk records its embedding model and version.
- [ ] An embedding cache keyed by content hash exists.
- [ ] A domain glossary feeds acronym and synonym expansion.

## Related

- [Chunking strategy](chunking-strategy.md)
- [Index design](index-design.md)
- [Query construction](../02-serving/query-construction.md)
- [Cache layers](../03-cache-and-memory/cache-layers.md)
