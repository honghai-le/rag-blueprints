# 0011 — Use frontier models for hard files, and review all new content before publishing

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

Some files are in a supported format but can't be read reliably by native parsing, OCR or a layout or vision re-parse: scans with stamps and handwriting, screenshots of dashboards, ticked forms, tables that span pages. Until now they were quarantined, so the knowledge base couldn't answer questions about them.

Frontier multimodal models (for example Claude, GPT or Gemini) read these files much better than OCR, but they make mistakes that look right, and the accuracy SLO allows at most 1% wrong answered questions ([ADR 0003](0003-accuracy-slo-definition.md)). The organization already expects a person to check new knowledge before it is published.

[ADR 0010](0010-source-data-before-vision.md) decided that visual content is read from the file's own data first, and that model-estimated numbers are `approximate`.

## Decision

1. **Every content change is reviewed before it is published.** New and changed versions are written to a staging index that serving never queries. A steward of the collection approves, corrects, excludes parts or rejects. Review depth follows risk. ACL changes, deletions, end of validity and metadata-only changes are not reviewed and apply at once.
2. **A frontier multimodal model is the last automated extraction tier.** It runs only on the parts that native parsing, OCR and the re-parse could not read. It is asked for a structured transcription, not a summary, and its output is always reviewed block by block.
3. **The collection's LLM policy applies.** If `external_llm_allowed` is false, a self-hosted model is used, or the file is quarantined.
4. **Checked values count as exact.** A value a reviewer checked against the original, or corrected, gets `verified_by` and counts as exact evidence in the sufficiency gate. A value estimated from pixels that the reviewer could not check stays `approximate`. ADR 0010 is otherwise unchanged.
5. **Corrections are stored in the CKO store**, carried forward to later versions when the part is unchanged, and used by rebuilds.

## Consequences

**Positive**

- Files that used to be quarantined become answerable.
- Unreviewed content can't reach an answer through a missed filter, because serving has no route to the staging index.
- Reviewer corrections measure extraction quality per parser, model and prompt version, and become test data.

**Negative**

- Content changes wait for a person, so review time adds to freshness lag. Needs owners, SLAs and queue alerts.
- Reviewer time is a real cost, and it grows with the share of files that need deep review.
- A staging index to run, plus a review screen to build.
- Model calls cost money and, for external providers, send pages outside the company under the collection's policy.

## Alternatives considered

| Option | Why not |
|---|---|
| OCR the whole hard file and index the text | OCR returns characters, not structure: which cell, which box is ticked, which arrow. Wrong numbers end up in answers |
| Keep quarantining hard files | Questions about them are never answered |
| Publish frontier-model output without review | Model mistakes look right and would count against the accuracy SLO |
| Send every file to a frontier model | Cost, and exact source data replaced by a model's reading of it (ADR 0010) |
| One live index with a `review_status` filter | One missed filter on any query path publishes unreviewed content |

## Related

- [LLM-assisted extraction](../01-ingestion/llm-assisted-extraction.md)
- [Review and publish](../01-ingestion/review-and-publish.md)
- [ADR 0010 — Source data before vision models](0010-source-data-before-vision.md)
- [Data ownership and isolation](../00-foundations/data-ownership-and-isolation.md)
- [Sufficiency gate](../02-serving/sufficiency-gate.md)
