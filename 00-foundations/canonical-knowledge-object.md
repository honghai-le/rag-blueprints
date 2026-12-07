# Canonical Knowledge Object (CKO)

> **TL;DR** — Normalize every document and record, whatever its source or format, into one object type before chunking: the CKO. It carries text for semantic search, typed fields for exact filters, permissions, validity dates and provenance. Everything after the CKO is shared code. That is what lets one ingestion pipeline serve every source.

## Why it matters

Without a canonical model, every new source adds its own path through the system:

```
PDF        → pdf_chunker   → pdf_index_writer
Salesforce → sf_chunker    → sf_index_writer
Workday    → wd_chunker    → wd_index_writer
...          (N sources × M formats code paths to maintain)
```

With a CKO, source- and format-specific code ends at normalization:

```
PDF, DOCX, HTML ─┐
Salesforce ──────┼─► CKO ─► enrich ─► chunk ─► embed ─► index   (one shared path)
Workday ─────────┘
```

The idea borrows from enterprise systems such as Salesforce and Workday: knowledge is a **typed object** with an owner, permissions, fields and effective dates, not just a blob of text.

## The practice

### Five design principles

1. **Text and structure together.** `body_md` holds normalized Markdown for semantic and keyword search. `fields` holds typed values (amount, stage, region) for exact filtering and for structured questions.
2. **Security travels with the data.** Every CKO carries its `acl`, synced from the source system. Chunks inherit it. No CKO is indexed without an ACL.
3. **Time is first-class.** `effective_from` / `valid_until` model when the content is true (effective dating, as in HR systems). `last_modified` tracks when the source changed. `last_verified_at` tracks when we last confirmed our copy matches the source.
4. **Identity is stable and deterministic.** `cko_id = sha256(tenant_id + source.system + source.source_id)`. Re-ingesting the same item always produces the same ID, so ingestion is idempotent and deletes are exact.
5. **Provenance is recorded.** Parser and version, parse confidence, conversion chain and embedding model are stored, so any answer can be traced and any CKO can be re-processed.

### Documents and records are both CKOs

Today every source delivers files, so every CKO is a document. The record example below shows that the same model fits SaaS records (CRM, HR systems) when they are added, without a second pipeline.

**A policy document (from a PDF):**

```yaml
cko_id: "c1f3...a9"
tenant_id: "acme"
source: {system: "sharepoint", object_type: "policy_document", source_id: "drive-123/item-456", url: "https://..."}
acl: {allow: ["group:all-employees-vn"], deny: []}
title: "Annual Leave Policy — Vietnam"
body_md: "# Annual Leave Policy\n## 1. Eligibility\n..."
fields: {country: "VN", policy_owner: "HR", policy_number: "HR-POL-012"}
effective_from: "2026-01-01T00:00:00Z"
valid_until: null
last_modified: "2025-12-15T08:00:00Z"
last_verified_at: "2026-12-07T02:00:00Z"
version: 4
content_hash: "9b2e...7d"
parse: {parser: "docling", parser_version: "2.x", confidence: 0.94, conversion_chain: ["pdf"]}
```

**A CRM record (from Salesforce, for when SaaS sources are added):**

```yaml
cko_id: "7aa0...12"
tenant_id: "acme"
source: {system: "salesforce", object_type: "opportunity", source_id: "006XXXXXXXXXXXX", url: "https://..."}
acl: {allow: ["role:sales-apac", "user:u-482"], deny: []}
title: "Globex — Data Platform Renewal"
body_md: "Opportunity Globex — Data Platform Renewal. Stage: Negotiation. Amount: 52,000 USD. Close date: 2026-12-20. Next step: legal review of MSA."
fields: {account: "Globex", stage: "Negotiation", amount: 52000, currency: "USD", close_date: "2026-12-20", owner: "u-482"}
effective_from: null
valid_until: null
last_modified: "2026-12-06T16:20:00Z"
last_verified_at: "2026-12-07T01:00:00Z"
version: 17
content_hash: "41cc...0e"
parse: {parser: "record-normalizer:salesforce.opportunity", parser_version: "1.3", confidence: 1.0}
```

Records skip conversion and parsing. A **normalizer** per `object_type` maps source fields to `fields` and renders `body_md` from a template (a "card").

### CKOs and chunks

| CKO kind | Chunks | Why |
|---|---|---|
| Short document, FAQ item | 1 | Splitting would lose context |
| Long document | Many, structure-aware | See [Chunking strategy](../01-ingestion/chunking-strategy.md) |
| Workbook | Per table (or a table profile for large tables) and per figure, each citing sheet and range | See [Spreadsheets (XLSX)](../01-ingestion/spreadsheets.md) |
| Any file with charts, diagrams or images | Plus one chunk per content figure | See [Charts, diagrams and images](../01-ingestion/charts-diagrams-and-images.md) |
| Structured record (when SaaS sources exist) | **1** (the card) | A record is already a complete retrieval unit |

Every chunk copies the CKO's filterable metadata (`tenant_id`, `acl`, `object_type`, dates, `deleted`) so filters work at chunk level without a join.

### Where CKOs live

- **CKO store** (e.g., Postgres or a document DB): the source of truth inside the system, with history of versions.
- **Search index**: a *projection* of CKOs into chunks and vectors. It can be dropped and rebuilt from the CKO store at any time, for example for an embedding model change ([Reindexing and migrations](../04-knowledge-refresh/reindexing-and-migrations.md)).
- **Raw blob store**: original bytes, kept so a better parser can re-process them later.

## Pitfalls

- **Putting metadata only inside the text.** "Region: APAC" in `body_md` cannot be filtered reliably. Put it in `fields`.
- **Random IDs.** Re-ingestion creates duplicates, and deletes can't find their target.
- **Missing ACL defaults to public.** It must default to *not indexed*.
- **Source-specific branches after normalization** (`if source == "salesforce": ...` in the chunker). The model has leaked. Fix the normalizer instead.
- **Embedding restricted fields** (salary, national ID) into a widely visible card. See [Access control](access-control.md).

## Checklist

- [ ] Every connector or parser outputs a CKO that validates against [cko-schema.yaml](cko-schema.yaml).
- [ ] `cko_id` is deterministic.
- [ ] CKOs without an ACL are rejected.
- [ ] Chunks inherit all filterable metadata.
- [ ] The search index can be fully rebuilt from the CKO store.

## Related

- [CKO schema](cko-schema.yaml)
- [Single pipeline design](../01-ingestion/single-pipeline-design.md)
- [Chunking strategy](../01-ingestion/chunking-strategy.md)
- [ADR 0001 — Single ingestion pipeline](../adr/0001-single-ingestion-pipeline.md)
