# 01 — Ingestion

How every file becomes accurate, searchable knowledge, through **one** pipeline.

**Scope today: files.** Every source delivers files: PDF, Office (DOCX, PPTX, XLSX), HTML, Markdown and images. Most of the hard work is *inside* those files: sheets and tables, charts and diagrams, embedded files, hidden content. SaaS records (CRM, HR systems) are not a source yet. The design leaves room for them: they would enter at the Normalize step, so adding them later doesn't need a second pipeline.

```mermaid
flowchart LR
  Q[[Ingestion queue]] --> CON[Connector]
  CON --> SUP{Supported format?}
  SUP -- no --> CONV["Convert to a supported format"] --> PARSE
  SUP -- yes --> PARSE["Parse text, tables, sheets"]
  PARSE --> PARTS["Extract charts, diagrams, images"]
  PARSE -. embedded files .-> Q
  PARTS --> POL["Apply content policy"] --> CONF{Parse confidence}
  CONF -- high --> NORM[Normalize to CKO]
  CONF -- medium --> REP["Re-parse with layout or vision model"] --> CONF2{Confidence}
  CONF2 -- high --> NORM
  CONF2 -- low --> LLM["LLM-assisted extraction of the failing parts"]
  CONF -- low --> LLM
  LLM -- usable --> NORM
  LLM -- "unusable or not allowed" --> QUAR[(Quarantine)]
  NORM --> STORE[(CKO store)]
  NORM --> ENR[Enrich] --> CHK["Chunk by content type"] --> EMB[Embed] --> STG[(Staging index)]
  STG --> REV{Human review}
  REV -- approve --> IDX[(Live hybrid index)]
  REV -- reject --> QUAR
```

Nothing reaches the live index without a person approving it. Deletions and permission changes are the exception: they apply at once. See [Review and publish](review-and-publish.md).

## Stages

| Stage | Input → Output | Key practice | Doc |
|---|---|---|---|
| Connect | Source → raw file + ACL | Pull ACLs together with content | [Single pipeline design](single-pipeline-design.md) |
| Convert | Unsupported format → supported format | Convert only when no native parser exists. Run in a sandbox | [Format conversion](format-conversion.md) |
| Parse | Bytes → text blocks, tables, layout + confidence | Score every parse. Never index a bad parse | [Parse confidence](parse-confidence.md) |
| Read spreadsheets | Workbook → sheet kinds, tables with real headers, table profiles | Index the values people see. Never convert a workbook to PDF | [Spreadsheets (XLSX)](spreadsheets.md) |
| Extract visuals | Charts, diagrams, images → figure chunks | The file's own data first, OCR next, vision models last and labeled | [Charts, diagrams and images](charts-diagrams-and-images.md) |
| Apply content policy | Embedded, hidden and draft content → indexed, child item or skipped | One written policy; a content manifest per file | [Embedded and hidden content](embedded-and-hidden-content.md) |
| Extract hard parts | Pages and figures nothing else could read → structured blocks | A frontier multimodal model transcribes, never summarizes. Always reviewed | [LLM-assisted extraction](llm-assisted-extraction.md) |
| Normalize | Parsed file → CKO | Format-specific code ends here. SaaS records would join at this step | [Canonical Knowledge Object](../00-foundations/canonical-knowledge-object.md) |
| Organize | CKO → placement in stores and index | One logical index, partitioned by tenant | [Data organization](data-organization.md) |
| Enrich | CKO → CKO + entities, dates, summary | LLM-extracted metadata needs confidence before it is used as a filter | [Enrichment and embedding](enrichment-and-embedding.md) |
| Chunk | CKO → chunks | Strategy by content type: sections, tables, slides, figures | [Chunking strategy](chunking-strategy.md) |
| Embed | Chunks → vectors | Choose the model by your own eval. Cache by content hash | [Enrichment and embedding](enrichment-and-embedding.md) |
| Index | Chunks → hybrid index | Filterable vector search + BM25 in one engine | [Index design](index-design.md) |
| Review and publish | Staging index → live index | A steward checks new content against the original. Depth follows risk. Deletions and ACL changes skip review | [Review and publish](review-and-publish.md) |
| Scale | — | Queue-based workers, quantization, partitioning | [Scaling](scaling.md) |
| Integrity (all stages) | — | Stage contracts, a ledger with one terminal state per item, daily reconciliation | [Data integrity](data-integrity.md) |

## Start with a corpus profile

Before building handlers, scan the files you actually have. The scan reads only file structure (no models), so it is cheap enough to run over everything:

- files by format, and PDFs without a text layer
- workbooks with charts, pivots, hidden sheets or formulas without cached values
- documents with SmartArt, embedded files or tracked changes
- images: how many are decorative, how many carry content

The counts decide what to build first and what vision models will cost. See [Embedded and hidden content](embedded-and-hidden-content.md#5-profile-the-corpus-before-building).

## Golden rules

1. **One pipeline, many adapters.** A new format means a new adapter, not a new pipeline. See [ADR 0001](../adr/0001-single-ingestion-pipeline.md).
2. **Accuracy beats coverage.** A document that parsed badly never goes straight into the index: it goes to LLM-assisted extraction and review, or to quarantine. A missing document causes an abstention. A garbled document causes a wrong answer.
3. **Read the data, not the picture.** A chart's numbers come from its data, a workbook's from its cells. Vision models are the fallback, and their numbers are marked approximate. See [ADR 0010](../adr/0010-source-data-before-vision.md).
4. **Idempotent everywhere.** Processing the same item twice produces the same result (deterministic IDs, content hashes).
5. **Keep the original.** Raw bytes are stored so a better parser can re-process them later.
6. **Permissions come in with content.** No ACL means not indexed. Embedded files inherit their parent's ACL.
7. **Nothing disappears silently.** Every item ends in exactly one recorded state, and every part of a file (sheet, chart, image, embedded file) is in its content manifest. See [Data integrity](data-integrity.md).
8. **A person approves new knowledge.** Every content change waits in staging until a steward approves it. That review is what makes it safe to use the strongest models on the hardest files. See [ADR 0011](../adr/0011-llm-extraction-with-human-review.md).
