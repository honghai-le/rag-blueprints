# rag-blueprints

Practices, workflow diagrams, and design approaches for building production RAG systems, mapped to broader engineering best practices.

**This repository is the documentation.** Each folder covers one part of a production RAG system, and each file covers one practice you can read in 5–10 minutes. Start with [Foundations](00-foundations/), then follow the learning path below.

Short on time? [Key design questions](key-questions.md) answers the five questions every design review asks (data integrity, data ownership, fast and accurate queries, what to optimize when, and improving over time) in one page.

## How to read these docs

- **On GitHub or in an IDE:** start here and follow the links. Diagrams are Mermaid and render on GitHub.
- **In the interactive viewer:** open [`index.html`](index.html) in a browser. It has search, a sidebar, a workflow explorer, checklists that remember your progress, and dark mode. It draws every diagram natively: click a step to trace what feeds it and what it feeds, rotate a flowchart, step through a sequence diagram, or switch to a text outline. Diagrams work offline. The Markdown library loads from a CDN, so without internet access the text shows unformatted.
- **After editing a doc:** run `python tools/build_viewer.py` to rebuild `index.html`.

## The system these docs describe

| | Target |
|---|---|
| **Accuracy** | ≤ 1% of *answered* questions are wrong. Abstaining is allowed and tracked separately. |
| **Latency** | p95 end-to-end ≤ 10 s |
| **Priority** | Accuracy first, then latency, then cost |
| **Sources** | Files: PDF, Office (DOCX, PPTX, XLSX), HTML, Markdown, images, including the charts, diagrams and embedded files inside them. SaaS records (CRM, HR systems) are not a source yet; the design leaves room to add them |

What these numbers mean, and how to measure them: [SLOs and accuracy](00-foundations/slos-and-accuracy.md).

## The five workflows

```mermaid
flowchart LR
  subgraph INDEXING ["Indexing flow · when files change"]
    ING[Ingestion] --> IDX[(Knowledge index)]
    REF[Knowledge refresh] --> IDX
  end
  subgraph QUERY ["Query flow · when a user asks"]
    U([User]) --> SRV[Serving]
    SRV <--> CACHE[(Cache and memory)]
    SRV --> IDX
  end
  REF -. invalidates .-> CACHE
  OBS[Observability and evaluation] -. traces and evals .-> SRV
  OBS -. metrics .-> ING
  OBS -. freshness .-> REF
```

The flows are grouped by what starts them:

- **Query flow** runs when a user asks a question. Someone is waiting, so every stage has a [latency budget](00-foundations/latency-budget.md) (p95 ≤ 10 s end to end).
- **Indexing flow** runs when files arrive, change or are deleted. Nobody is waiting, so it optimizes for correctness and throughput: parse carefully, verify, use the strongest models on what the parsers can't read, and have a person approve new content before it is published.
- **Observability and evaluation** watches both.

Both flows run on servers. The difference is the trigger and the time pressure, not where they run.

| # | Folder | The question it answers |
|---|---|---|
| 00 | [Foundations](00-foundations/) | What do all flows share? SLOs, latency budget, the Canonical Knowledge Object, access control, versioning |
| 01 | [Ingestion](01-ingestion/) | How does every file, including its tables, sheets, charts and embedded content, become accurate, searchable knowledge? |
| 02 | [Serving](02-serving/) | How does a question become a safe, grounded answer in under 10 s? |
| 03 | [Cache and memory](03-cache-and-memory/) | How do we get faster without serving wrong or leaked answers? |
| 04 | [Knowledge refresh](04-knowledge-refresh/) | How does the index stay correct as sources change and delete? |
| 05 | [Observability and evaluation](05-observability-and-evaluation/) | How do we know it works, and how fast do we find out when it doesn't? |
| — | [Key design questions](key-questions.md) | The five review questions, answered in one page |
| — | [Decision records](adr/) | Why did we choose what we chose? |
| — | [Glossary](glossary.md) | What do the terms mean? |

## Learning path

1. **Set the target.** [SLOs and accuracy](00-foundations/slos-and-accuracy.md) → [Latency budget](00-foundations/latency-budget.md)
2. **Understand the data model.** [Canonical Knowledge Object](00-foundations/canonical-knowledge-object.md) → [Access control](00-foundations/access-control.md) → [Data ownership and isolation](00-foundations/data-ownership-and-isolation.md)
3. **Get knowledge in.** [Ingestion overview](01-ingestion/) → [Spreadsheets](01-ingestion/spreadsheets.md) → [Charts, diagrams and images](01-ingestion/charts-diagrams-and-images.md) → [LLM-assisted extraction](01-ingestion/llm-assisted-extraction.md) → [Review and publish](01-ingestion/review-and-publish.md) → [Data integrity](01-ingestion/data-integrity.md) → [Chunking strategy](01-ingestion/chunking-strategy.md) → [Index design](01-ingestion/index-design.md)
4. **Get answers out.** [Serving overview](02-serving/) → [Retrieval](02-serving/retrieval.md) → [Sufficiency gate](02-serving/sufficiency-gate.md)
5. **Make it fast safely.** [Cache layers](03-cache-and-memory/cache-layers.md) → [Semantic cache safety](03-cache-and-memory/semantic-cache-safety.md)
6. **Keep it correct over time.** [Change detection](04-knowledge-refresh/change-detection.md) → [Deletion propagation](04-knowledge-refresh/deletion-propagation.md)
7. **Prove it.** [Golden dataset](05-observability-and-evaluation/golden-dataset.md) → [Offline evaluation](05-observability-and-evaluation/offline-evaluation.md) → [Metrics and alerting](05-observability-and-evaluation/metrics-and-alerting.md)
8. **Plan and improve.** [Delivery phases](00-foundations/delivery-phases.md) → [Continuous improvement](05-observability-and-evaluation/continuous-improvement.md)

## Core principles

1. **Accuracy first. When unsure, abstain.** A refused answer costs less than a confidently wrong one. See [Sufficiency gate](02-serving/sufficiency-gate.md).
2. **One pipeline, many adapters.** Format- and source-specific code stops at the Canonical Knowledge Object. See [ADR 0001](adr/0001-single-ingestion-pipeline.md).
3. **Security is a filter, not a prompt.** Permissions are enforced in retrieval, cache, memory and output. Asking the LLM to "not reveal" things is never enough. See [Access control](00-foundations/access-control.md).
4. **Deletion is a first-class event.** A deleted document that is still served is worse than a stale one. See [Deletion propagation](04-knowledge-refresh/deletion-propagation.md).
5. **Everything is versioned.** Every answer can be traced to the data, model, prompt and index versions that produced it. See [Versioning and lineage](00-foundations/versioning-and-lineage.md).
6. **Measure before you change.** No prompt, model, chunking or index change ships without passing the golden-set gate. See [Offline evaluation](05-observability-and-evaluation/offline-evaluation.md).
7. **Every stage has a budget.** Latency is designed in, not tuned afterwards. See [Latency budget](00-foundations/latency-budget.md).

## Repository layout

```
.
├── 00-foundations/                   shared concepts: SLOs, CKO, ACL, versioning
├── 01-ingestion/                     files (sheets, charts, embedded content) → CKO → chunks → index
├── 02-serving/                       question → guardrails → retrieval → answer
├── 03-cache-and-memory/              cache layers, invalidation, session and long-term memory
├── 04-knowledge-refresh/             change detection, deletions, freshness policy
├── 05-observability-and-evaluation/  tracing, golden set, evals, alerting
├── adr/                              architecture decision records
├── tools/                            docs tooling: viewer template and build script
├── index.html                        generated interactive viewer (do not edit by hand)
├── key-questions.md                  the five design-review questions, answered
├── glossary.md
└── CONTRIBUTING.md                   how to add or change a practice
```

## Coming later

A `demo/` directory with runnable code to test these practices end to end. The docs stay tool-agnostic. Where a specific tool is named (Langfuse, Redis, Qdrant, pgvector, ...), it is an example, not a requirement.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the doc template and conventions.
