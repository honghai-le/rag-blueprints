# 0010 — Read visual content from source data before using vision models

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

Every source today delivers files: PDF, DOCX, PPTX, XLSX, HTML and images. Many key facts live in charts, diagrams and images inside those files. A vision-language model can describe any image, but it estimates unlabeled values, can invent labels, costs far more per page than text parsing, and behaves differently with each model version. The accuracy SLO allows at most 1% wrong answered questions ([ADR 0003](0003-accuracy-slo-definition.md)).

Office files often contain the data behind their visuals: chart series that point to cells, SmartArt with text and structure, connectors that record which shapes they join.

## Decision

1. Extract each visual with the most faithful method available, in this order: the file's own data (chart series, SmartArt, connectors, shape text), then OCR, then a vision model.
2. Vision models run only on visuals that are not decorative and have no native data, deduplicated by image hash.
3. Every figure chunk records `derived_by` (`source`, `ocr` or `model:<name>@<version>`). Numbers a model estimated from pixels are marked `approximate`.
4. In the sufficiency gate, `approximate` values never answer an exact-value question on their own.
5. Model output is cross-checked against OCR text before indexing. On failure, only the caption and context are indexed and the figure goes to review.

## Consequences

**Positive**

- Chart numbers are exact whenever the file has the data.
- Vision cost is limited to raster visuals that matter.
- When a vision model changes, `derived_by` identifies exactly which chunks to re-process.

**Negative**

- More adapter code: readers for chart parts, SmartArt and connectors per Office format.
- Raster-only visuals (scans, charts in PDFs) stay approximate, so exact-value questions about them are answered with "about" or abstained.

## Alternatives considered

| Option | Why not |
|---|---|
| Vision model on every page or image | Cost; estimated numbers presented as exact; results shift with model versions |
| Skip visuals and index text only | Misses answers that exist only in charts and diagrams |
| Render native charts to images, then read them with a vision model | Throws away exact data the file already contains |

## Related

- [Charts, diagrams and images](../01-ingestion/charts-diagrams-and-images.md)
- [Spreadsheets (XLSX)](../01-ingestion/spreadsheets.md)
- [Sufficiency gate](../02-serving/sufficiency-gate.md)
- [Parse confidence](../01-ingestion/parse-confidence.md)
- [ADR 0011 — LLM-assisted extraction with human review](0011-llm-extraction-with-human-review.md): extends this decision; values a reviewer checked count as exact
