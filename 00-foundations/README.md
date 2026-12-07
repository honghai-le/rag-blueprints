# 00 — Foundations

Concepts every workflow depends on. Read these before the flow-specific folders.

| Doc | Summary |
|---|---|
| [SLOs and accuracy](slos-and-accuracy.md) | What "99% accurate" and "under 10 s" mean, and how to measure them honestly |
| [Latency budget](latency-budget.md) | How the 10 s is split across serving stages, and what happens when a stage is slow |
| [Canonical Knowledge Object](canonical-knowledge-object.md) | One data model for every source. It is what makes a single ingestion pipeline possible |
| [CKO schema](cko-schema.yaml) | Reference schema for CKOs and chunks, with field-level comments |
| [Access control](access-control.md) | How permissions are enforced in retrieval, cache, memory and output |
| [Data ownership and isolation](data-ownership-and-isolation.md) | Who owns each collection, and how data stays inside its department and the company |
| [Versioning and lineage](versioning-and-lineage.md) | How to trace every answer back to the data, model and prompt versions behind it |
| [Delivery phases](delivery-phases.md) | What to optimize first, and the phases from baseline to continuous improvement |

## End-to-end architecture

```mermaid
flowchart TB
  subgraph SRC[Sources]
    S1["Files: PDF, DOCX, HTML, images"]
    S2["SaaS records: Salesforce, Workday"]
    S3["Wikis and drives"]
  end

  subgraph ING[01 Ingestion]
    C[Connect] --> CV[Convert] --> P["Parse + confidence"] --> N[Normalize to CKO] --> E[Enrich] --> CH[Chunk] --> EM[Embed] --> IX[Index]
  end

  subgraph REF[04 Knowledge refresh]
    CDC[Change events] --> DIFF[Diff by content hash]
    CRON[Scheduled reconciliation] --> DIFF
  end

  subgraph STORE[Storage]
    KB[("Hybrid index: BM25 + vectors + metadata")]
    CKOS[(CKO store)]
    RC[("Redis: caches + session memory")]
    LTM[(Long-term memory)]
  end

  subgraph SRV[02 Serving]
    IN["Input + PII guardrails"] --> QU["Query understanding"] --> RT[Retrieve] --> RR[Rerank] --> SG{Enough evidence?}
    SG -- yes --> GEN[Generate] --> OG[Output guardrail]
    SG -- no --> AB[Abstain or clarify]
  end

  SRC --> C
  SRC --> CDC
  DIFF --> C
  N --> CKOS
  IX --> KB
  RT --> KB
  IN <--> RC
  QU <--> LTM
  DIFF -. evict .-> RC

  OBS[05 Observability and evaluation] -.-> SRV
  OBS -.-> ING
  OBS -.-> REF
```

## Four rules that apply everywhere

1. **The CKO store is the source of truth inside the system.** The search index, caches and embeddings are derived from it and can be rebuilt.
2. **Hard constraints are never inferred by an LLM.** Tenant, permissions, deletion and validity come from authenticated context and metadata, never from model output.
3. **Every stage fails in a defined way.** Safety stages fail closed (refuse). Performance stages fail open (skip the cache, keep serving).
4. **Every stage emits a trace span** with its inputs, outputs, scores, latency and versions.
