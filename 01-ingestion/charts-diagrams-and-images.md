# Charts, diagrams and images

> **TL;DR** — Visual content carries facts the text doesn't. Find every visual in a file, classify it (chart, diagram, table image, text image, photo, decorative), and extract it with the most faithful method available: the file's own data first (chart series, diagram shapes and connectors), OCR for text in images, and a vision-language model only for what's left. Each visual becomes a **figure chunk** placed next to its context and labeled with how it was extracted. Numbers a model estimated from pixels are marked approximate and never count as exact evidence on their own.

## Why it matters

- A slide's main message ("APAC revenue grew 32% this year") exists only as a bar chart.
- "Which system sends data to billing?" is answered by the arrows in an architecture diagram.
- An approval process is drawn as SmartArt in a policy document. The steps are written nowhere else.
- A table was pasted into a Word document as a screenshot.

Ignore these and the system abstains on questions the documents do answer. Describe them carelessly and it's worse: a vision model reads a bar as 4.6 when the data says 4.1, or invents a label, and the wrong answer cites a real document.

## The practice

### 1. Find every visual

Visuals live in different places per format. Some carry their own data; others are only pixels.

| Format | Where visuals live | Data behind them? |
|---|---|---|
| **XLSX** | Charts (`xl/charts/`), images and shapes (`xl/drawings/`, `xl/media/`) | Charts: yes. Series point to cells and carry cached values |
| **DOCX** | Images (`word/media/`), charts (`word/charts/`, with an embedded workbook), SmartArt (`word/diagrams/`), shapes and text boxes, embedded Visio or Excel objects | Charts and SmartArt: yes. Shapes: their text, and connectors when drawn as connectors |
| **PPTX** | The same per slide (`ppt/charts/`, `ppt/diagrams/`), plus grouped shapes and connectors | Charts and SmartArt: yes. Connectors record which shapes they join |
| **PDF** | Raster images and vector drawings. Tagged PDFs may carry alt text for figures | Rarely. Text inside vector charts is sometimes extractable as text |
| **Images** (PNG, JPG, TIFF) | The whole file | No |

Count what you find per file in the [content manifest](embedded-and-hidden-content.md#4-the-content-manifest).

### 2. Classify each visual, cheapest signal first

| Kind | Cheap signals |
|---|---|
| **Decorative** (logo, icon, background, divider) | Very small; the same image hash on every page or across many files; no text |
| **Chart** | A native chart part; or axes, a legend and tick labels in the image |
| **Diagram** (process, architecture, org chart) | SmartArt or connector shapes; or boxes, arrows and short labels in the image |
| **Table image** | Grid lines with text in cells |
| **Text image** (screenshot, scanned page, slide exported as an image) | Mostly text, by OCR |
| **Photo** | Natural image, little text |

Native parts are classified by their type. For raster images, rules catch most decorative ones (size, repetition). A small image classifier or a vision model handles the rest.

### 3. Extract with the most faithful method

| Kind | First choice | Fallback | Output |
|---|---|---|---|
| **Native chart** | Read the chart part: type, title, axis titles, series names, categories, values | — | Data table, plus a summary written from the data |
| **Chart image** (raster, PDF) | Vision model: title, axes, series and values as a table | Description without numbers | Table marked `approximate`, plus a description |
| **Native diagram** (SmartArt, connectors, Visio) | Read nodes (shape text) and edges (each connector's start and end shapes) | — | Node and edge list (e.g., Mermaid), plus a summary |
| **Diagram image** | Vision model: nodes, edges, labels | OCR labels only | Node and edge list, plus a description |
| **Table image** | OCR with table structure, or a vision model | Quarantine the page | Table chunk with confidence |
| **Text image** | OCR | Vision model | Text |
| **Photo** | Caption and alt text; a short model description only if the collection needs it | Skip | Short description |
| **Decorative** | Skip, and count it in the manifest | — | — |

A native chart on a slide becomes:

```
[Q3 Business Review.pptx > Slide 7 "Revenue by region" > Figure: clustered bar chart]
Chart: Revenue by region, Q1–Q3 2026 (USD million). Extracted from chart data.
| Region | Q1 | Q2 | Q3 |
|---|---|---|---|
| APAC | 4.1 | 4.6 | 5.4 |
| EMEA | 3.8 | 3.9 | 4.0 |
Summary: APAC grew each quarter, from 4.1 to 5.4 (+32%). EMEA stayed between 3.8 and 4.0.
```

A SmartArt process in a policy becomes:

```
[Purchasing Policy.docx > 3. Approvals > Figure 2: Purchase approval flow]
Diagram: process, extracted from SmartArt.
Request → Manager approval → Finance approval (only above 10,000 USD) → Purchase order
```

Write the summary from the extracted table, not from the image. If an LLM writes it, check that every number in the summary appears in the table or is computed from it. Otherwise, drop the summary and keep the table.

### 4. Keep the figure in its context

A figure chunk alone ("APAC 5.4") is ambiguous. Give it the same context a text chunk gets:

- **Header:** file › section path (or sheet, or slide title) › figure caption.
- **Caption and alt text** from the file. DOCX and PPTX store alt text on the shape.
- **The sentence that refers to it** ("As Figure 3 shows, …"), when there is one.
- **Position** in the reading order, so [parent-child expansion](chunking-strategy.md#parent-child-retrieval) brings the figure in with its section.

### 5. Label how it was extracted

Every figure chunk records:

| Field | Values | Used for |
|---|---|---|
| `derived_by` | `source` (chart data, shape text), `ocr`, or `model:<name>@<version>` | Trust, and re-processing when a model changes |
| `approximate` | `true` when numbers were estimated from pixels | The sufficiency gate |
| `parse_confidence` | Per figure | Demotion and exclusion |

At serving time, an `approximate` value is not exact evidence. For a question that needs an exact number, the [sufficiency gate](../02-serving/sufficiency-gate.md) needs a `source` or `ocr` chunk, or a value a reviewer checked against the original ([Review and publish](review-and-publish.md)). Without one, the answer says "about" and cites the chart, or, in high-risk domains, the system abstains.

### 6. Check model output before indexing

Vision models read printed labels well and estimate unlabeled values loosely. Check cheaply:

- **OCR cross-check.** Every label and number the model reports should appear in the OCR text of the image. Numbers that don't appear are estimates: mark them `approximate` or drop them.
- **Arithmetic.** Pie shares sum to about 100%. Stacked bars sum to their totals. A stated total matches its parts.
- **Structure.** Every diagram edge joins two nodes that exist, and every node has a label found by OCR.
- **Route by result.** Failures lower the figure's confidence. On low confidence, index only the caption and context, and send the figure to [LLM-assisted extraction](llm-assisted-extraction.md), whose output a person reviews before it is published.

### 7. Control cost

- Run vision models only on visuals that are not decorative and have no native data. In most corpora that is a minority.
- **Deduplicate by image hash.** The same diagram pasted into 300 documents is described once and cached by `sha256(image) + model version`.
- Cap visuals per file, batch requests, and run vision work in the bulk lane so it never delays fresh changes ([Scaling](scaling.md)).

### 8. Measure it

Add golden questions that only a chart, diagram or image can answer, for each supported format ([Golden dataset](../05-observability-and-evaluation/golden-dataset.md)). Track recall@k and answered precision for them separately. They fail differently from text questions.

## Pitfalls

- **Skipping visuals** because the text parser didn't return them. Charts and diagrams disappear without a trace.
- **Rendering native charts to images** and asking a vision model to read them back, when the numbers are in the file.
- **Trusting model-read numbers as exact.**
- **Describing every logo and icon.** Cost explodes and the index fills with noise.
- **Figure chunks without context:** a table of numbers with no title, unit or period.
- **Summaries that add numbers** that aren't in the extracted data.

## Checklist

- [ ] Every visual is found, classified and counted in the content manifest.
- [ ] Native charts and diagrams are extracted from their data, not from pixels.
- [ ] Vision models run only on non-decorative visuals without native data, deduplicated by hash.
- [ ] Every figure chunk has a header, a caption, `derived_by` and a confidence.
- [ ] Model-estimated numbers are marked `approximate` and can't answer an exact-value question alone.
- [ ] Model output is cross-checked against OCR text before indexing.
- [ ] The golden set has questions that only figures answer.

## Related

- [Spreadsheets (XLSX)](spreadsheets.md)
- [Embedded and hidden content](embedded-and-hidden-content.md)
- [Parse confidence](parse-confidence.md)
- [Chunking strategy](chunking-strategy.md)
- [Sufficiency gate](../02-serving/sufficiency-gate.md)
- [ADR 0010 — Source data before vision models](../adr/0010-source-data-before-vision.md)
