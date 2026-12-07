# Parse confidence

> **TL;DR** — Give every parsed document (and page) a confidence score from cheap signals. Route by it: **high** → index, **medium** → re-parse with a stronger (more expensive) parser, **low** → LLM-assisted extraction with human review, and quarantine if even that fails. Store the score and use it at serving time to demote doubtful chunks. A bad parse should never reach the index.

## Why it matters

Parse errors cause silent, confident wrong answers:

- A table with merged cells is read row-by-row in the wrong order, and "Senior: 20 days" becomes "Senior: 12 days".
- Two-column layouts get interleaved into nonsense.
- OCR reads "0.5%" as "6.5%".
- A scanned PDF with no text layer produces an empty CKO that never matches anything.

The retriever finds these chunks and the LLM repeats them faithfully. Faithfulness checks pass because the answer matches the (wrong) source. **The index is only as accurate as its worst parse.**

## The practice

### 1. Compute signals

| Signal | What it catches | How |
|---|---|---|
| Text layer present | Scanned PDFs | PDF has extractable text? |
| Characters per page | Empty or failed extraction | Compare to an expected range per document type |
| OCR word confidence (mean, p10) | Poor scans | From the OCR engine |
| Garbage ratio | Encoding errors, broken fonts | Share of `�`, control characters, non-dictionary tokens |
| Empty-page ratio | Partial failures | Pages with < N characters |
| Table consistency | Broken tables | Rows with differing column counts, empty header row |
| Reading-order sanity | Interleaved columns | Line-to-line coherence (e.g., a small language model's perplexity) |
| Language-detection confidence | Gibberish | Low confidence on long text is suspicious |
| Size vs text ratio | Image-only content | Large file, little text |
| Unhandled parts | Charts, images or embedded files that were found but not extracted | Content manifest ([Embedded and hidden content](embedded-and-hidden-content.md)) |
| Spreadsheet health | Missing headers, error cells, formulas without values | See [Spreadsheets (XLSX)](spreadsheets.md) |
| Figure checks | Vision output that disagrees with OCR text or fails arithmetic checks | Per figure. See [Charts, diagrams and images](charts-diagrams-and-images.md) |

### 2. Combine into a score

Start with weighted rules:

```python
def parse_confidence(signals: Signals) -> float:
    if not signals.has_text and not signals.ocr_used:
        return 0.0
    score = 1.0
    score -= 2.0 * signals.garbage_ratio
    score -= 0.5 * signals.empty_page_ratio
    score -= 0.3 * signals.broken_table_ratio
    if signals.ocr_used:
        score = min(score, signals.ocr_conf_p10)
    return max(0.0, min(1.0, score))
```

Then **calibrate**: label 100–200 parsed documents as good or bad by hand, fit a simple model (e.g., logistic regression) on the signals, and choose thresholds from the results. Re-calibrate when parsers change.

### 3. Route by confidence

| Score (starting values, calibrate) | Action |
|---|---|
| ≥ 0.85 | Index (into staging, for [review](review-and-publish.md)) |
| 0.60 – 0.85 | Re-parse with a stronger parser (layout model or vision-language model), then score again |
| < 0.60, or still low after re-parse | **[LLM-assisted extraction](llm-assisted-extraction.md)** of the failing pages by a frontier multimodal model, then block-by-block human review |
| Still unusable, model not allowed for the collection, or rejected in review | **Quarantine.** Not indexed. The owner is told why |

Expensive vision-based parsing then runs only on the minority of hard documents, and the frontier model only on the few that even that couldn't read.

### 4. Score per page, not only per document

A 200-page manual with three bad scanned pages shouldn't be quarantined whole. Index the good pages, list the bad ones in `parse.low_confidence_pages`, and mark the CKO as partial. Accuracy first means **excluding** bad pages, not indexing them with a warning.

The same applies to figures and sheets. A chart whose extraction failed its checks is excluded (its caption and context stay), while the rest of the document is indexed.

### 5. Use the score at serving time

`parse_confidence` is copied to every chunk:

- **Demotion:** break ties against low-confidence chunks after reranking.
- **Sufficiency gate:** for high-risk domains (HR policy, finance), require top evidence above a minimum parse confidence. See [Sufficiency gate](../02-serving/sufficiency-gate.md).

### 6. Run the quarantine like a queue

- Each quarantined item records its reason (signals, or `external_llm_not_allowed`) and parser version.
- Reviewers can: fix the source, re-parse with a different parser or model, or reject the item.
- **Alert on spikes.** A sudden rise in quarantine rate for one source usually means its template or export format changed.

## Pitfalls

- **No score at all.** The most common gap in production RAG.
- **Using vision-model parsing for everything.** Cost and latency explode. Route by confidence instead.
- **Indexing low-confidence docs "with a flag".** The LLM doesn't see the flag. The wrong number goes out anyway.
- **Uncalibrated thresholds** that are never checked against labeled examples.
- **Quarantine as a black hole** with no owner or SLA.

## Checklist

- [ ] Every CKO has `parse.confidence` and every chunk has `parse_confidence`.
- [ ] Thresholds were calibrated on a labeled sample.
- [ ] Medium-confidence documents are re-parsed with a stronger parser.
- [ ] Low-confidence pages are excluded, not just flagged.
- [ ] The quarantine has an owner, an SLA and a spike alert.

## Related

- [Format conversion](format-conversion.md)
- [Spreadsheets (XLSX)](spreadsheets.md)
- [Charts, diagrams and images](charts-diagrams-and-images.md)
- [LLM-assisted extraction](llm-assisted-extraction.md)
- [Review and publish](review-and-publish.md)
- [Sufficiency gate](../02-serving/sufficiency-gate.md)
- [Metrics and alerting](../05-observability-and-evaluation/metrics-and-alerting.md)
