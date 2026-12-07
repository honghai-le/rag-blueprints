# 0001 — Single ingestion pipeline with pluggable adapters

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Knowledge comes from many sources (Salesforce, Workday, SharePoint, Confluence, object storage) and many formats (PDF, Office, HTML, images, email, records). A common pattern is one ingestion pipeline per source or per file type. Each one then carries its own copy of retry logic, chunking, embedding, ACL handling, freshness tracking and monitoring.

Maintenance cost grows with the number of pipelines, and so does inconsistency: a chunking fix or a security fix must be applied N times, and copies drift apart.

## Decision

Build **one** pipeline. Source- and format-specific logic lives only in four adapter types, chosen from a registry:

- **Connector** per source system (auth, change feeds, ACLs)
- **Converter** for unsupported formats
- **Parser** per supported format (with confidence scoring)
- **Normalizer** per record type, plus one generic normalizer for documents

All adapters output a [Canonical Knowledge Object](../00-foundations/canonical-knowledge-object.md). Enrichment, chunking, embedding, indexing, refresh, deletion and monitoring are shared code. Structured records enter the same pipeline at the normalizer step.

## Consequences

**Positive**

- A new format or source is one adapter + fixtures + golden items.
- Chunking, ACL, freshness and observability behave the same for every source.
- One set of dashboards, alerts and runbooks.

**Negative**

- The CKO schema must be designed carefully and evolved with versioning.
- Shared stages must handle very different content (records and 300-page manuals), so chunking strategy is selected by `object_type`.
- A bug in a shared stage affects all sources. Golden-set gating mitigates this.

## Alternatives considered

| Option | Why not |
|---|---|
| One pipeline per source | N copies of everything; drift; slow to fix |
| One pipeline per file type | Same problem, and records don't fit the model |
| Convert everything to plain text, one simple pipeline | Loses tables and headings, hurts accuracy |

## Related

- [Single pipeline design](../01-ingestion/single-pipeline-design.md)
- [Canonical Knowledge Object](../00-foundations/canonical-knowledge-object.md)
- [Format conversion](../01-ingestion/format-conversion.md)
