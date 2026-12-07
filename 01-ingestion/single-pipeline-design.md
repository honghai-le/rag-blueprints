# Single pipeline design

> **TL;DR** — Build one ingestion pipeline with four plug-in points (connector, converter, parser, normalizer) chosen from a registry. Format- and source-specific code lives only in those adapters. Everything after the CKO (enrichment, chunking, embedding, indexing) is shared.

## Why it matters

Separate pipelines per source or file type ("pdf-ingest", "salesforce-ingest", "confluence-ingest") look simple at first. After a year you maintain N copies of retry logic, chunking, embedding, ACL handling and monitoring, and each copy has drifted. A fix to chunking has to be made N times, and one copy is always forgotten.

## The practice

### Plug-in points

```python
from typing import Iterable, Protocol

class Connector(Protocol):
    """One per source system. Knows auth, pagination, rate limits, change feeds."""
    system: str
    def list_changes(self, since: Cursor) -> Iterable[SourceRef]: ...
    def fetch(self, ref: SourceRef) -> RawItem: ...      # bytes or record, plus source metadata and ACL

class Converter(Protocol):
    """Turns an unsupported format into a supported one."""
    accepts: set[str]                                    # MIME types
    produces: str
    def convert(self, item: RawItem) -> RawItem: ...

class Parser(Protocol):
    """Turns bytes of a supported format into structured text."""
    accepts: set[str]
    def parse(self, item: RawItem) -> ParsedDoc: ...     # blocks, tables, figures, embedded files, content manifest, per-page confidence

class Normalizer(Protocol):
    """Produces a CKO. One generic for documents; one per object_type for records."""
    def to_cko(self, item: ParsedDoc | Record) -> CKO: ...
```

A **registry** maps MIME types and object types to adapters. The pipeline code never mentions a specific format or source:

```python
def ingest(ref: SourceRef) -> None:
    item = registry.connector(ref.system).fetch(ref)

    if item.is_record:
        cko = registry.normalizer(item.object_type).to_cko(item.record)
    else:
        while not registry.has_parser(item.mime):
            item = registry.converter(item.mime).convert(item)   # fails to quarantine if none exists
        parsed = route_by_confidence(item)                       # parse → re-parse → LLM-assisted extraction
        if parsed is None:
            return                                               # quarantined
        parsed = content_policy.apply(parsed)                    # hidden, draft, comments: see embedded-and-hidden-content.md
        for child in parsed.embedded_files:
            queue.put(child.as_item(parent=ref))                 # embedded files re-enter as child items
        cko = registry.normalizer("document").to_cko(parsed)

    validate(cko)                                                # schema + ACL required
    if cko_store.unchanged(cko.cko_id, cko.content_hash, cko.meta_hash):
        cko_store.touch_verified(cko.cko_id)
        return

    if cko_store.metadata_only_change(cko):
        apply_metadata_now(cko)                                  # ACL, dates, fields: live and staging, no review
        return

    shared_downstream(cko)                                       # enrich → chunk → embed → staging index
    review_queue.add(cko)                                        # a steward publishes it: see review-and-publish.md
```

### Two entry paths, one pipeline

| Path | Example | Skips | Status |
|---|---|---|---|
| **Document** (bytes) | PDF, DOCX, PPTX, XLSX, HTML, image, email | — | **In use**: every source today |
| **Record** (structured) | A CRM opportunity, an HR worker record, a ticket | Convert, parse | Not used yet. Ready for SaaS sources |

Both produce a CKO and then share everything downstream. Records are not a second pipeline. They would just enter at a later step. Today all the format-specific work is in the document path's converters and parsers: see [Spreadsheets](spreadsheets.md), [Charts, diagrams and images](charts-diagrams-and-images.md) and [Embedded and hidden content](embedded-and-hidden-content.md).

### Reliability

- **Queue-driven.** Each item is a message. Workers are stateless and scale on queue depth.
- **Idempotent.** The idempotency key is `(cko_id, content_hash, meta_hash)`. Re-delivery is a no-op.
- **Retries** with exponential backoff per stage. After N failures the item goes to a **dead-letter queue**, with the error and stage recorded.
- **No partial documents in the index.** Write new chunks before deleting old ones. A brief duplicate is acceptable; a missing document is not. See [Incremental updates](../04-knowledge-refresh/incremental-updates.md).
- **Two priority lanes.** Real-time changes and bulk backfills use separate queues, so a backfill never delays freshness.

### Adding a new format or source

1. Write the adapter (connector, converter, parser or normalizer).
2. Register it.
3. Add 10–20 sample files or records to the adapter's test fixtures, with expected CKO output.
4. Add golden questions that need the new content ([Golden dataset](../05-observability-and-evaluation/golden-dataset.md)).
5. Run offline eval. Nothing downstream changes.

## Pitfalls

- **Chunking or embedding inside a connector.** That logic now exists twice.
- **`if source == ...` after normalization.** The CKO is missing a field. Add it to the schema instead.
- **Silently dropping unsupported files.** Quarantine them and count them, so you know which adapter to build next.
- **One giant worker** doing download, OCR and embedding. Split stages so slow OCR doesn't block fast records.

## Checklist

- [ ] Pipeline code contains no format- or source-specific branches.
- [ ] Every adapter has fixtures and expected outputs.
- [ ] Ingestion is idempotent on `(cko_id, content_hash, meta_hash)`.
- [ ] Failed items land in a dead-letter queue with stage and error.
- [ ] Real-time and backfill traffic use separate queues.

## Related

- [Format conversion](format-conversion.md)
- [Parse confidence](parse-confidence.md)
- [Canonical Knowledge Object](../00-foundations/canonical-knowledge-object.md)
- [Scaling](scaling.md)
- [ADR 0001 — Single ingestion pipeline](../adr/0001-single-ingestion-pipeline.md)
