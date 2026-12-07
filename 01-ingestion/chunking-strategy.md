# Chunking strategy

> **TL;DR** — Don't chunk everything the same way. A chunk is a retrieval unit. It should answer a question on its own, or belong to a parent that does. Records and short documents are **not chunked**. Long documents are split along their structure, with a contextual header on each chunk. Use parent-child retrieval: search small chunks, give the LLM their parent sections.

## Why it matters

Fixed 512-token windows over everything is the default in most tutorials, and a common source of wrong answers:

- A workbook flattened to text and cut every 512 tokens separates "52,000" from the product and the column it belongs to.
- A policy section cut mid-sentence loses its subject ("...are eligible for 20 days." Who is?).
- A table split mid-row pairs values with the wrong headers.
- A short FAQ answer split into three chunks spreads the evidence across three results.

## The practice

### Choose a strategy by object type

| Content | Strategy | Size guidance (tune on your data) |
|---|---|---|
| **Short document** (< ~800 tokens) | Don't chunk | Whole doc |
| **FAQ** | One chunk per question + answer pair | Whole pair |
| **Long document** (policy, manual, contract) | Structure-aware sections, parent-child | Child 200–400 tokens, parent ≤ ~1,500–2,000 |
| **Table** | Whole table with caption and header | If too big: row groups with the header repeated |
| **Spreadsheet table** | Same as a table, with sheet name and cell range in the header. Large numeric tables go to SQL, with one table profile chunk | See [Spreadsheets (XLSX)](spreadsheets.md) |
| **Figure** (chart, diagram, image) | One chunk per figure: caption, data table or node list, summary. Placed in reading order inside its section | Whole figure. See [Charts, diagrams and images](charts-diagrams-and-images.md) |
| **Slides** | One chunk per slide (title + body + speaker notes); figures on the slide as their own chunks | Whole slide |
| **Email thread** | One chunk per message, quoted history removed | Whole message |
| **Transcript** | Time windows aligned to speaker turns | ~2–3 minutes |
| **Code** | Per function or class | Whole unit |
| **Structured record** (SaaS sources, not used yet) | **Don't chunk.** 1 record = 1 chunk, rendered as a card | Whole card |

### Structure-aware chunking for long documents

1. Parse the heading tree (H1 → H2 → H3).
2. Each leaf section is a candidate chunk.
3. If a section is longer than the max: split on paragraph boundaries, with 10–15% overlap **inside** the section only.
4. If a section is shorter than the min: merge with the next sibling under the same parent.
5. Never split inside a table, list item or code block.
6. Store `section_path` and `page` for citations.

### Contextual headers

A chunk like "Employees with 5+ years receive 3 extra days" doesn't say *which* policy or country. Prepend a header before embedding and BM25 indexing:

```
[Annual Leave Policy — Vietnam > 2. Entitlement > 2.3 Seniority bonus]
Employees with 5+ years of service receive 3 additional days per year.
```

Optionally add a one-sentence document summary generated at ingestion ("contextual retrieval"). Embed and index *header + text*. Show the original text in citations.

### Parent-child retrieval

```
Parent: "2. Entitlement" (1,400 tokens)            ← sent to the LLM
 ├─ child 2.1 Base entitlement (280 tokens)        ← searched and reranked
 ├─ child 2.2 Part-time employees (230 tokens)
 └─ child 2.3 Seniority bonus (190 tokens)
```

- **Search and rerank children**: small chunks match queries precisely.
- **Expand to parents** after reranking: the LLM gets full context.
- **Deduplicate parents** when several children of the same parent are hit.

### Record cards

There are no SaaS records today, but the same idea already applies to form-like sheets and form fields: render `Label: value` lines in a fixed order. When record sources arrive, a normalizer renders each record type with a fixed template, so similar records produce similar text:

```
Opportunity: Globex — Data Platform Renewal
Account: Globex | Stage: Negotiation | Amount: 52,000 USD | Close date: 2026-12-20
Owner: Jane Doe (Sales APAC)
Next step: Legal review of MSA.
Last activity: 2026-12-05 — call with procurement about payment terms.
```

Leave restricted fields out of cards ([Access control](../00-foundations/access-control.md)).

### Tune with data, not intuition

Chunk size and overlap are hyperparameters. Pick 2–3 configurations, re-index a sample, and compare **recall@k** and end-to-end precision on the golden set ([Offline evaluation](../05-observability-and-evaluation/offline-evaluation.md)). Version the strategy (`chunk_strategy_version`) so you can compare and roll back.

## Pitfalls

- **One fixed window for all content.**
- **Chunking structured records.**
- **Large overlaps (30–50%).** They duplicate content, so the top-k fills with near-identical chunks.
- **Chunks without context headers.** They're ambiguous across countries, products and versions.
- **Sending children (not parents) to the LLM.** Answers miss conditions stated in the next paragraph.

## Checklist

- [ ] Chunking strategy is chosen by `object_type`.
- [ ] FAQs, short documents and figures are single chunks (records too, when they arrive).
- [ ] Long documents are split along headings, and tables are never split mid-row.
- [ ] Every chunk has a contextual header with title and section path.
- [ ] Parent-child expansion happens after reranking.
- [ ] Chunk configuration was chosen by recall@k on the golden set.

## Related

- [Canonical Knowledge Object](../00-foundations/canonical-knowledge-object.md)
- [Enrichment and embedding](enrichment-and-embedding.md)
- [Retrieval](../02-serving/retrieval.md)
- [Reranking](../02-serving/reranking.md)
