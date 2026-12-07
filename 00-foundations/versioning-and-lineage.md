# Versioning and lineage

> **TL;DR** — Record the version of every moving part (data, parser, chunker, embedding model, index, prompt, LLM, reranker, guardrails) on every trace. Then any answer can be reproduced, any regression can be blamed on a specific change, and any audit question ("what did the system know on 3 March?") has an answer.

## Why it matters

A RAG answer depends on more than ten independently changing parts. When answer quality drops on Tuesday, possible causes include a prompt edit, a new embedding model, a parser upgrade, a source that changed its export format, or a reranker update. Without versions on the trace, finding the cause turns into guesswork.

## The practice

### Version everything that can change an answer

| Component | Version identifier | Changes when |
|---|---|---|
| Source content | `cko_id@version`, `content_hash` | Source content changes |
| Parser | `parse.parser_version` | Parser library or configuration upgrades |
| Chunker | `chunk_strategy_version` (part of `chunk_id`) | Chunk size, overlap or rules change |
| Embedding model | `embedding.model_version` | Model change. **Requires a full reindex** |
| Index | `index_version`, e.g. `kb_v7` | Any rebuild |
| Prompts | `prompt_version` (e.g., in a prompt registry) | Any prompt text change |
| LLMs | Exact model ID per call | Model upgrade |
| Reranker | Model ID + version | Model upgrade |
| Gate | Threshold set version | Recalibration |
| Guardrails | Classifier model + threshold version | Model or threshold change |

### Put versions on every trace

Each serving trace records the set of versions it used ([Tracing](../05-observability-and-evaluation/tracing.md)). Each citation records `chunk_id` and `cko_id@version`.

### The lineage chain

```
answer
 └─ citation [2]
     └─ chunk_id 5e1c...  (index kb_v7, chunker v3, embedding model-x@2)
         └─ cko_id c1f3...@v4  (parser docling 2.x, confidence 0.94)
             └─ source sharepoint drive-123/item-456, last_modified 2025-12-15
                 └─ raw blob s3://raw/acme/c1f3.../v4.pdf
```

From any bad answer you can walk down to the exact document version and parse output, and see whether the problem is the source, the parse, the chunk, the retrieval or the generation.

### Rules

1. **Immutable versions.** Never change what a version means. New behavior gets a new version.
2. **Configuration as code.** Prompts, thresholds, freshness policies and chunking rules live in version control and are deployed like code.
3. **Aliases for switching.** Serving reads `kb_current`, an alias pointing to `kb_v7`. Rollback means pointing the alias back.
4. **Version in cache keys.** Deploying a new prompt or index version automatically invalidates old cached answers. See [Cache layers](../03-cache-and-memory/cache-layers.md).
5. **Keep history.** The CKO store keeps previous versions (or a history table) for an audit retention period.

## Pitfalls

- **"Latest" as a version.** It can't be reproduced.
- **Prompts edited in a UI without versioning.**
- **Re-embedding in place**, so one index mixes vectors from two models.
- **Golden set without a version**, so two eval runs can't be compared.

## Checklist

- [ ] Every trace records index, prompt, LLM, reranker and guardrail versions.
- [ ] Every citation records `chunk_id` and `cko_id@version`.
- [ ] Prompts and thresholds are in version control.
- [ ] Serving reads indexes through an alias.
- [ ] The golden dataset is versioned, and eval reports state which version they used.

## Related

- [Canonical Knowledge Object](canonical-knowledge-object.md)
- [Reindexing and migrations](../04-knowledge-refresh/reindexing-and-migrations.md)
- [Tracing](../05-observability-and-evaluation/tracing.md)
