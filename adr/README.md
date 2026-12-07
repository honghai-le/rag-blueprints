# Architecture decision records

An ADR records one significant decision: the context, what we chose, what we gave up, and what we rejected. When someone asks "why don't we just...?", the answer should be here.

| # | Decision | Status |
|---|---|---|
| [0001](0001-single-ingestion-pipeline.md) | One ingestion pipeline with pluggable adapters, not one pipeline per source or format | Accepted |
| [0002](0002-filter-then-hybrid-search.md) | Hard metadata pre-filter, then hybrid (BM25 + dense) search with RRF, then rerank | Accepted |
| [0003](0003-accuracy-slo-definition.md) | Accuracy SLO = ≤ 1% wrong among answered questions, with abstention tracked separately | Accepted |
| [0004](0004-semantic-cache-policy.md) | Semantic cache only after query understanding, with exact entity and filter match | Accepted |
| [0005](0005-no-reference-metrics-in-serving-path.md) | No ROUGE/METEOR in the serving path; sufficiency gate inline, quality metrics offline and async | Accepted |
| [0006](0006-reversible-pii-tokenization.md) | Reversible PII tokenization instead of irreversible masking | Accepted |
| [0007](0007-buffer-answers-before-output-check.md) | Buffer the full answer and check it before returning; no raw token streaming | Accepted |
| [0008](0008-router-before-query-translation.md) | Route first, translate only when needed, all in one LLM call | Accepted |
| [0009](0009-metadata-based-freshness-check.md) | Serving checks freshness from metadata, never by calling sources | Accepted |
| [0010](0010-source-data-before-vision.md) | Read charts and diagrams from the file's own data first; vision models are a labeled fallback | Accepted |
| [0011](0011-llm-extraction-with-human-review.md) | Frontier models extract what nothing else can read; every content change is reviewed in a staging index before publishing | Accepted |

## Status values

`Proposed` → `Accepted` → (`Superseded by NNNN` | `Deprecated`)

Never edit the decision of an accepted ADR. Write a new ADR that supersedes it, and update both statuses.

## Template

```markdown
# NNNN — <Decision title>

- **Status:** Proposed | Accepted | Superseded by NNNN | Deprecated
- **Date:** YYYY-MM-DD

## Context
The problem and the forces at play: requirements, constraints, SLOs.

## Decision
What we will do, stated plainly.

## Consequences
**Positive:** what gets better.
**Negative:** what we accept as the cost.

## Alternatives considered
| Option | Why not |
|---|---|

## Related
Links to practice docs.
```
