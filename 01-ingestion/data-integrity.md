# Data integrity

> **TL;DR** — Treat ingestion like a ledger. Keep the original bytes write-once with a checksum. Give every stage a contract it must pass before its output moves on. Make sure every item ends in exactly one recorded state, and reconcile counts daily from source to CKO store to index. Nothing changes silently, nothing disappears silently, and every chunk traces back to the exact bytes it came from.

## Why it matters

Accuracy problems often start as integrity problems that nobody noticed:

- A converter truncates a 40-page contract to 12 pages. The index answers confidently from an incomplete document.
- A parser crashes on one file in a batch of 10,000. The file is never indexed and nobody knows it's missing.
- An old update arrives after a newer one and overwrites it. The index serves last month's policy.
- A chunker drops the text between two headings. The answer to the question was in that gap.

None of these raise an error by default. Each one becomes a wrong answer or a false abstention later, far from its cause, where it is expensive to find. The goal of this practice is to make each of these failures **loud, local and traceable**.

## The practice

### 1. Keep an immutable raw layer

- Store every fetched original (file bytes or record JSON) in **write-once, versioned object storage**, keyed by `cko_id` and version.
- Record `raw_sha256`, size, MIME type, fetch time and the source's own version marker (ETag, `SystemModstamp`, revision ID).
- Where the source provides a size or checksum, **compare it on fetch**. A mismatch is a failed fetch, retried, never passed on.
- The raw layer is never modified by later stages. Re-processing with a better parser always starts from the raw layer, not from the source.

### 2. Give every stage a contract

Each stage validates its own output before handing it on. A violation never passes silently: the item is retried, re-routed or quarantined, and the reason is recorded.

| Stage | Contract (must hold before the output moves on) | On violation |
|---|---|---|
| **Fetch** | Bytes non-empty; checksum computed; source size/ETag matches when available; ACL fetched with content | Retry with backoff, then dead-letter |
| **Convert** | Output non-empty; page count matches the original (± known exceptions); converter version recorded | Try fallback converter, then quarantine |
| **Parse** | Text extracted; confidence score computed; page/section structure preserved; every part found (sheet, chart, image, embedded file) is in the content manifest as extracted, child item or skipped by policy | Medium confidence → re-parse; low → quarantine. See [Parse confidence](parse-confidence.md) and [Embedded and hidden content](embedded-and-hidden-content.md) |
| **Normalize** | CKO validates against the [schema](../00-foundations/cko-schema.yaml): required fields, non-empty ACL, owner collection, hashes computed | Reject to dead-letter with the validation error |
| **Chunk** | **Coverage invariant** (below); no empty chunks; every chunk carries `cko_id`, version and ACL | Fail the item; alert, because this is a code bug, not a data problem |
| **Embed** | Vector has the expected dimension; no NaN or zero vectors; model version recorded | Retry; on repeat, fail the item |
| **Index** | Write acknowledged; read-back count for the CKO matches the number of chunks written | Retry; on repeat, mark the CKO `index_failed` |

### 3. Enforce the coverage invariant

Chunking is where text silently disappears. Check it on every item:

- **Text coverage**: concatenating the chunks' body text (without contextual headers and overlap) must reproduce the parsed text, apart from whitespace normalization. Measure the share of parsed characters that appear in some chunk; anything below 100% fails.
- **Structure coverage**: every table and every page of the parsed document is referenced by at least one chunk.
- **Part coverage**: every manifest entry marked as extracted (sheet table, chart, diagram, content image) is referenced by a chunk, and every embedded file has its own ledger row as a child item.
- **Record coverage** (once record sources exist): for records, every field in the record's allowlist appears in the rendered card, or is explicitly excluded by field-level security.

### 4. No silent drops: the ingestion ledger

Every item that enters ingestion gets a ledger row. It must end in **exactly one terminal state**:

| Terminal state | Meaning |
|---|---|
| `staged` | New or changed content written to the staging index. From here the review queue tracks it until it is published or rejected ([Review and publish](review-and-publish.md)) |
| `indexed` | A metadata-only change (ACL, dates, filterable fields) applied directly to the live index |
| `unchanged` | `content_hash` and `meta_hash` match; only `last_verified_at` updated |
| `quarantined` | Can't be indexed safely yet (low parse confidence, unknown format); waiting for review |
| `rejected` | Permanently invalid (schema violation, no owner, policy block), with a reason |
| `deleted` | Tombstoned because the source deleted it or access was revoked |

Then reconcile counts for every run:

```
received = staged + indexed + unchanged + quarantined + rejected + deleted
```

If the equation doesn't hold, some items are stuck or lost. That's an alert, not a dashboard curiosity. Items that stay in a non-terminal state longer than a timeout are flagged as stuck.

### 5. Reconcile end to end, daily

Run counts are not enough: items can be lost before they ever reach the ledger (a missed webhook, a connector bug). A daily reconciliation job compares, per source and collection:

| Comparison | Catches |
|---|---|
| Source IDs vs CKO store IDs | Missed creates and deletes |
| Source version markers vs CKO versions | Missed updates |
| CKO store vs index (count of live CKOs and chunks) | Index write failures, orphaned chunks |
| Chunk `cko_version` vs CKO version | Stale chunks left behind by partial updates |

Drift is reported as a number per collection and alerted when above zero for longer than the freshness SLA. See [Change detection](../04-knowledge-refresh/change-detection.md).

### 6. Ordering and idempotency

- **Deterministic IDs**: `cko_id = sha256(tenant_id + source.system + source.source_id)`. Re-ingesting the same item updates it instead of duplicating it.
- **Content hashes**: an unchanged item produces the same `content_hash`, so re-runs are cheap and safe.
- **Version checks on write**: an update is applied only if its source version is newer than the stored one (compare-and-set). Out-of-order events can't overwrite newer content.
- **Atomic swap per CKO**: write the new chunks, then switch the CKO's live version, then remove the old chunks. Readers never see half old and half new. See [Incremental updates](../04-knowledge-refresh/incremental-updates.md).
- **Tombstones before purge**: deletions hide content immediately and purge later. See [Deletion propagation](../04-knowledge-refresh/deletion-propagation.md).

### 7. Protect data at rest and in transit

- TLS for every hop; encryption at rest for the raw layer, CKO store, index and caches, with per-department keys for restricted collections. See [Data ownership and isolation](../00-foundations/data-ownership-and-isolation.md).
- Write access to the raw layer and CKO store only for the pipeline's service identity. No human write access to production data.
- Every write is logged with the pipeline version and run ID.

### 8. Lineage you can follow backwards

Every answer can be traced to its exact origin:

```
answer → cited chunk_id → cko_id@version → raw blob (raw_sha256) → source system + version marker
```

Each link also records the versions of the converter, parser, chunker and embedding model that produced it. This is what lets you answer "why did it say that?" and "which answers used the bad parser from last Tuesday?". See [Versioning and lineage](../00-foundations/versioning-and-lineage.md).

### The flow with its checks

```mermaid
flowchart TB
  SRC[Source] -->|"checksum + size match"| RAW[("Raw layer: write-once")]
  RAW -->|"non-empty, pages match"| CONV[Convert]
  CONV -->|"confidence scored"| PARSE[Parse]
  PARSE -->|"schema valid, ACL + owner present"| NORM[Normalize to CKO]
  NORM -->|"full text coverage"| CHUNK[Chunk]
  CHUNK -->|"dimension + validity"| EMB[Embed]
  EMB -->|"read-back count matches"| IDX[(Index)]
  PARSE -.->|"low confidence"| Q[(Quarantine)]
  NORM -.->|"invalid"| DLQ[(Dead-letter)]
  LEDGER[["Ledger: one terminal state per item"]] -.- RAW
  LEDGER -.- IDX
  REC["Daily reconciliation: source = CKO store = index"] -.- LEDGER
```

## How to implement

- Write the ledger to a small transactional table (`run_id`, `cko_id`, `source_version`, `state`, `reason`, `stage`, `updated_at`). Updating it is part of each stage's commit, not a separate best-effort log.
- Implement each contract as a validation function per stage, versioned with the stage's code and covered by unit tests with known-bad fixtures (truncated PDF, empty conversion, missing ACL).
- Expose per-run counters (`received`, each terminal state, `stuck`) as metrics and alert on a failed balance. See [Metrics and alerting](../05-observability-and-evaluation/metrics-and-alerting.md).
- Use a **canary document** per source, created and updated on a schedule, to prove the full path works end to end.

## Pitfalls

- **Catch-and-continue** error handling that logs a warning and moves on. The item vanishes.
- **Trusting converter output** without checking page counts. Truncation is the most common silent failure.
- **Overwriting the original** with the converted or parsed version. You lose the ability to re-process.
- **Last-write-wins** on out-of-order events.
- **Measuring only success counts.** Without the balance equation, missing items are invisible.
- **Integrity checks that only run in batch jobs** while the event-driven path skips them. Both paths go through the same stages.

## Checklist

- [ ] Raw originals are stored write-once and versioned, with `raw_sha256`.
- [ ] Every stage validates a written contract before handing output on.
- [ ] The coverage invariant is checked on every chunked item.
- [ ] Every item ends in exactly one terminal state, and per-run counts balance.
- [ ] Daily reconciliation compares source, CKO store and index, and alerts on drift.
- [ ] Updates use compare-and-set on source versions.
- [ ] Every chunk can be traced to its raw blob and the stage versions that produced it.

## Related

- [Single pipeline design](single-pipeline-design.md)
- [Parse confidence](parse-confidence.md)
- [Chunking strategy](chunking-strategy.md)
- [Incremental updates](../04-knowledge-refresh/incremental-updates.md)
- [Versioning and lineage](../00-foundations/versioning-and-lineage.md)
