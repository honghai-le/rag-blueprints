# LLM-assisted extraction

> **TL;DR** — When the parser, OCR and the layout or vision re-parse still can't read part of a file, don't stop at OCR or quarantine. Send the failing pages, sheets or figures to a frontier multimodal model (for example Claude, GPT or Gemini) and ask for a structured transcription, not a summary. The output never goes straight to users: it lands in the staging index, a human checks it against the original, and only then is it published. The file's own data still comes first, and collections that don't allow external models use a self-hosted one.

## Why it matters

Some files are in a supported format but still can't be read reliably:

- A signed contract scanned with stamps over the text and handwritten approvals in the margin.
- A slide that is a screenshot of a dashboard: no chart data, just pixels.
- A scanned form where the answer is *which box is ticked*.
- A PDF table that spans three pages with merged header cells.
- A photo of a whiteboard diagram.
- A scanned memo that mixes Vietnamese and English.

OCR returns characters, not structure. It can't tell which cell a number belongs to, which box is ticked or which arrow points where. Without a better option these files are quarantined, and the knowledge base never answers questions about them.

Frontier multimodal models read layout, tables, handwriting, charts and mixed languages much better than OCR. They also make mistakes that look right. That is acceptable here for one reason: **every new piece of knowledge is reviewed by a person before it is published** ([Review and publish](review-and-publish.md)). Knowledge-base tools such as Dify have the same step: upload, preview the chunks, confirm. The review step is where model mistakes cost the least to catch, so it is the right place to use the strongest model.

## The practice

### 1. Use it as the last automated tier

```mermaid
flowchart TB
  P["1 · Parse the file's own data: text, cells, chart series, shapes"] --> C1{Confident?}
  C1 -- yes --> STG[(Staging index)]
  C1 -- no --> O["2 · OCR, then layout or vision re-parse"] --> C2{Confident?}
  C2 -- yes --> STG
  C2 -- no --> A{"External LLM allowed for this collection?"}
  A -- yes --> F["3 · Frontier multimodal model reads the failing parts"]
  A -- no --> H["3 · Self-hosted multimodal model"]
  F --> K["Automatic checks: schema, OCR cross-check, arithmetic"]
  H --> K
  K -- usable output --> STG
  K -- "empty, invalid or refused" --> QUAR[(Quarantine)]
  STG --> R{Human review}
  R -- approve or correct --> LIVE[(Live index)]
  R -- reject --> QUAR
```

The order matters. Native data is exact and free. OCR and layout models are cheap. The frontier model is the most capable and the most expensive, so it only sees what the cheaper tiers couldn't handle. [ADR 0010](../adr/0010-source-data-before-vision.md) still applies: a chart with series data in the file is read from the data, never from a picture of it.

**Triggers** (any one of them):

- Parse confidence is still low after the re-parse ([Parse confidence](parse-confidence.md)).
- The content manifest lists parts that were found but not extracted ([Embedded and hidden content](embedded-and-hidden-content.md)).
- A figure failed its OCR cross-check or arithmetic checks ([Charts, diagrams and images](charts-diagrams-and-images.md)).
- A reviewer asks for it from the review screen ("re-extract this page").

### 2. Send the smallest part that failed

| Send | When |
|---|---|
| The failing pages, rendered as images, plus the text the parser did read from them | Most cases: a few bad pages in a good document |
| One figure or one sheet range, plus its caption and the surrounding paragraph | A chart or diagram that failed its checks |
| The whole file | Small files that failed completely (a 2-page scan, one image) |

Sending only the failing parts keeps cost down, keeps the model's attention on the hard part, sends less data outside, and keeps page numbers for citations. Never re-extract parts that already parsed well: the exact text you have is better than a model's copy of it.

### 3. Ask for a transcription, not a summary

The model is a reader here, not a writer. The instructions say so, and they are versioned like any prompt ([Versioning and lineage](../00-foundations/versioning-and-lineage.md)):

```
You are transcribing pages of a business document for a search index.
- Copy text exactly as written. Do not translate, correct or summarize.
- Keep the reading order. Return tables as rows of cells, with their header row.
- For checkboxes and form fields, return each field with its value.
- For charts, return the values printed on the chart. If a value is not printed,
  estimate it and mark it "estimated": true.
- For diagrams, return nodes and edges with their labels.
- If you cannot read something, write [unreadable] and list it. Never guess a number or a name.
- Return only JSON that matches the schema.
```

Output for two pages of a scanned contract:

```json
{
  "file": "Supplier agreement (signed scan).pdf",
  "pages": [3, 4],
  "blocks": [
    {"page": 3, "type": "heading", "text": "5. Payment terms"},
    {"page": 3, "type": "paragraph",
     "text": "Payment is due within 45 days of the invoice date."},
    {"page": 4, "type": "table", "caption": "Late payment fees",
     "header": ["Days late", "Fee"],
     "rows": [["1-30", "1.5%"], ["31-60", "3%"], ["over 60", "[unreadable]"]]},
    {"page": 4, "type": "handwritten", "text": "Approved 12/03", "uncertain": true}
  ],
  "unreadable": [
    {"page": 4, "where": "Late payment fees, row 3, Fee", "reason": "stamp over the text"}
  ]
}
```

A structured answer can be checked, diffed against the original and chunked by content type. A summary can't.

### 4. Check the output automatically, then show the results to the reviewer

| Check | What it catches |
|---|---|
| **Schema** | Missing pages, broken JSON, prose instead of blocks |
| **OCR cross-check** | Numbers and names that don't appear in the OCR text of the same page. Probably invented: highlight them |
| **Arithmetic** | Totals that don't match their rows, percentages that don't add up |
| **Overlap with the parser** | Where the parser did read some text, the model's text should agree with it |
| **Coverage** | Every page sent has blocks or is listed as unreadable |

Only a missing, invalid or refused answer stops the item (after one retry it goes to quarantine). Every other failure becomes a **highlight** on the review screen, so the reviewer looks at the risky values first instead of reading everything with the same attention.

### 5. Respect the collection's LLM policy

The ownership catalog sets `external_llm_allowed` per collection ([Data ownership and isolation](../00-foundations/data-ownership-and-isolation.md)):

- `true`: use an approved provider, under terms with no training on your data and the shortest retention available, in the required region.
- `false`: use a self-hosted multimodal model. If none is good enough for the file, quarantine it with the reason `external_llm_not_allowed` and tell the owner. Never make an exception "just this once".
- Log the request ID, the page hashes, the model and the prompt version, not the page content.

### 6. Label everything it produced

| Field | Value | Used for |
|---|---|---|
| `derived_by` | `model:<name>@<version>` | Trust, and finding what to re-run |
| `extraction.prompt_version` | The transcription prompt's version | Lineage, and comparing prompt versions |
| `approximate` | `true` for values the model marked as estimated | The sufficiency gate |
| `verified_by` | Set at review: who checked it | Treating checked values as exact |

After review, a value the reviewer checked against the original, or corrected, counts as exact evidence. A chart value the model estimated from pixels, which the reviewer can't check against anything, stays `approximate`. See [ADR 0011](../adr/0011-llm-extraction-with-human-review.md).

Keep the raw model output in the CKO store next to the reviewed version. Reviewer corrections are then a clean record of what the model got wrong.

### 7. Control cost

- **Measure the share of files that reach this tier** in the corpus profile before switching it on. If it's large, a cheaper tier is missing (a format reader, a better OCR setting).
- **Cache** by `sha256(page image) + model + prompt version`. Identical pages, such as a standard annex attached to every contract, are extracted once.
- Use the provider's batch API and the bulk lane. Nothing here is urgent ([Scaling](scaling.md)).
- Cap pages per file and set a monthly budget per collection. Above the cap, ask the owner.

### 8. Model upgrades don't re-extract reviewed content

Re-running a new model on reviewed content would create new output that needs a new review, to fix text that is already correct. Instead:

- Re-run only items that are pending, rejected, or that a reviewer sends back.
- To evaluate a new model or prompt, run it on a sample of reviewed items and compare with the reviewers' corrected versions. Reviewer edits are your test set.

### 9. Measure it

- Reviewer edit rate per model and prompt version: the share of blocks the reviewer changed.
- Reject rate, unreadable rate and cost per file.
- Golden questions that only these files can answer, tracked separately ([Golden dataset](../05-observability-and-evaluation/golden-dataset.md)).

## Pitfalls

- **Sending every file to the frontier model.** Cost explodes, and exact source data is replaced by a model's reading of it.
- **Publishing model output without review.** The review step is what makes this tier safe.
- **Asking for a summary.** Summaries drop rows, round numbers and can't be checked line by line.
- **Letting the model fix, translate or complete** the source. The index must say what the file says.
- **Ignoring `external_llm_allowed`** because the file is "only a scan".
- **Re-extracting reviewed files on every model release**, which buries reviewers in work that changes nothing.

## Checklist

- [ ] Only parts that failed native parsing, OCR and the re-parse reach this tier.
- [ ] The prompt asks for a structured transcription, marks estimates and unreadable parts, and is versioned.
- [ ] Output passes schema, OCR and arithmetic checks, and failures become highlights for the reviewer.
- [ ] `external_llm_allowed: false` collections use a self-hosted model or are quarantined.
- [ ] Every chunk records `derived_by`, the prompt version and `approximate`, and none is published without review.
- [ ] Cost is cached, batched, capped per file and budgeted per collection.
- [ ] Reviewer edit rate is tracked per model and prompt version.

## Related

- [Review and publish](review-and-publish.md)
- [Charts, diagrams and images](charts-diagrams-and-images.md)
- [Parse confidence](parse-confidence.md)
- [Data ownership and isolation](../00-foundations/data-ownership-and-isolation.md)
- [ADR 0010 — Source data before vision models](../adr/0010-source-data-before-vision.md)
- [ADR 0011 — LLM-assisted extraction with human review](../adr/0011-llm-extraction-with-human-review.md)
