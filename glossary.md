# Glossary

| Term | Meaning | Where it's explained |
|---|---|---|
| **Abstention** | The system deliberately declines to answer (or asks a clarifying question) because evidence is insufficient. Not an error | [Sufficiency gate](02-serving/sufficiency-gate.md) |
| **Access canary** | A synthetic document with a unique marker placed in a restricted collection. A scheduled probe queries for it as an unauthorized user; any hit is a leak | [Data ownership and isolation](00-foundations/data-ownership-and-isolation.md) |
| **ACL** | Access control list: which principals (users, groups, roles) may see an object | [Access control](00-foundations/access-control.md) |
| **ACL fingerprint** | Hash of a user's tenant + groups + roles, used to scope caches to users with identical access | [Cache layers](03-cache-and-memory/cache-layers.md) |
| **ADR** | Architecture decision record: a short document recording one decision and its trade-offs | [adr/](adr/) |
| **Answered precision** | Share of answered questions that are correct and supported. The main accuracy SLO | [SLOs and accuracy](00-foundations/slos-and-accuracy.md) |
| **BM25** | Classic keyword ranking function. Strong for exact terms, names, codes | [Retrieval](02-serving/retrieval.md) |
| **Burn rate** | How fast an SLO's error budget is being spent, relative to spending it evenly over the window | [Metrics and alerting](05-observability-and-evaluation/metrics-and-alerting.md) |
| **Calibration** | Mapping raw model scores to probabilities, so thresholds mean something stable | [Reranking](02-serving/reranking.md) |
| **Canary document** | A synthetic document created and deleted automatically to test ingestion and deletion end to end | [Deletion propagation](04-knowledge-refresh/deletion-propagation.md) |
| **CDC** | Change data capture: a stream of change events from a source system or database | [Change detection](04-knowledge-refresh/change-detection.md) |
| **Child item** | A file embedded in another file (a workbook inside a Word report, a PDF attachment). It goes through the whole pipeline with `parent_source_id` and the parent's ACL | [Embedded and hidden content](01-ingestion/embedded-and-hidden-content.md) |
| **Chunk** | The retrieval unit produced from a CKO. A record is one chunk; long documents produce many | [Chunking strategy](01-ingestion/chunking-strategy.md) |
| **CKO** | Canonical Knowledge Object: the normalized, source-independent representation of one document or record | [Canonical Knowledge Object](00-foundations/canonical-knowledge-object.md) |
| **Collection** | A registered set of content from one source with one owner, steward, classification and LLM policy | [Data ownership and isolation](00-foundations/data-ownership-and-isolation.md) |
| **Content manifest** | Per-file list of every part found (sheets, tables, charts, images, embedded files, hidden content) and what happened to it: extracted, child item or skipped by policy | [Embedded and hidden content](01-ingestion/embedded-and-hidden-content.md) |
| **Contextual header** | Title and section path (optionally a summary) prepended to a chunk before indexing | [Chunking strategy](01-ingestion/chunking-strategy.md) |
| **Coverage invariant** | The check that a document's chunks together contain all of its parsed text, tables and pages | [Data integrity](01-ingestion/data-integrity.md) |
| **Cross-encoder** | A model that scores a (query, passage) pair by reading both together. Used for reranking | [Reranking](02-serving/reranking.md) |
| **Crypto-shredding** | Making data unreadable everywhere, backups included, by destroying the key it was encrypted with | [Data ownership and isolation](00-foundations/data-ownership-and-isolation.md) |
| **Dense retrieval** | Search by vector similarity between query and chunk embeddings | [Retrieval](02-serving/retrieval.md) |
| **Effective dating** | Modeling when content becomes and stops being true (`effective_from`, `valid_until`) | [Canonical Knowledge Object](00-foundations/canonical-knowledge-object.md) |
| **Error budget** | The amount of failure an SLO allows over a window (e.g., 1% for a 99% SLO) | [SLOs and accuracy](00-foundations/slos-and-accuracy.md) |
| **Error funnel** | The order errors flow through the pipeline (parse → chunk → retrieve → rerank → gate → generate). Fix the earliest leaking stage first | [Delivery phases](00-foundations/delivery-phases.md) |
| **Faithfulness / groundedness** | Whether every claim in an answer is supported by the cited sources | [Output guardrails](02-serving/output-guardrails.md) |
| **Figure chunk** | A chunk for one chart, diagram or image: caption, extracted data table or node list, summary, and how it was extracted (`derived_by`) | [Charts, diagrams and images](01-ingestion/charts-diagrams-and-images.md) |
| **Golden dataset** | Versioned set of questions with reference answers and expected sources, used to gate changes | [Golden dataset](05-observability-and-evaluation/golden-dataset.md) |
| **Hard filter** | A filter from the authenticated session or system rules (tenant, ACL, deleted, validity). Never relaxed, never from an LLM | [Query construction](02-serving/query-construction.md) |
| **Hard negative** | A chunk the system ranked highly that a reviewer marked irrelevant. The most valuable training data for a reranker | [Continuous improvement](05-observability-and-evaluation/continuous-improvement.md) |
| **HNSW** | Hierarchical Navigable Small World: the most common approximate nearest-neighbor index for vectors | [Index design](01-ingestion/index-design.md) |
| **Hybrid search** | Combining keyword (BM25) and dense vector search | [Retrieval](02-serving/retrieval.md) |
| **Indexing flow** | The flows that run when files arrive, change or are deleted (ingestion and knowledge refresh). Nobody is waiting, so they optimize for correctness and throughput | [README](README.md#the-five-workflows) |
| **Indirect prompt injection** | Instructions hidden in retrieved documents that try to steer the model | [Input guardrails](02-serving/input-guardrails.md) |
| **Ingestion ledger** | A record per ingested item that must end in exactly one terminal state (staged, indexed, unchanged, quarantined, rejected, deleted), so counts can be balanced | [Data integrity](01-ingestion/data-integrity.md) |
| **LLM-as-judge** | Using an LLM with a rubric to score outputs (faithfulness, correctness). Must be calibrated against humans | [Offline evaluation](05-observability-and-evaluation/offline-evaluation.md) |
| **LLM-assisted extraction** | The last automated extraction tier: a frontier multimodal model transcribes pages or figures that parsing, OCR and re-parsing couldn't read. Its output is always reviewed | [LLM-assisted extraction](01-ingestion/llm-assisted-extraction.md) |
| **Published version** | The version of a CKO that a reviewer approved and that the live index serves. Rebuilds use it, never a newer unreviewed version | [Review and publish](01-ingestion/review-and-publish.md) |
| **Offline evaluation** | Scoring a change on the golden set before it ships (the CI gate). "Offline" means not on live traffic; it is not the indexing flow | [Offline evaluation](05-observability-and-evaluation/offline-evaluation.md) |
| **Online evaluation** | Sampled, asynchronous scoring of live answers with reference-free judges. "Online" means on live traffic; it is not the query flow itself | [Online evaluation](05-observability-and-evaluation/online-evaluation.md) |
| **Parent-child retrieval** | Search small child chunks; send their larger parent sections to the LLM | [Chunking strategy](01-ingestion/chunking-strategy.md) |
| **Parse confidence** | Score estimating how reliably a document was parsed. Drives index, re-parse or quarantine | [Parse confidence](01-ingestion/parse-confidence.md) |
| **PII** | Personally identifiable information | [PII handling](02-serving/pii-handling.md) |
| **Pre-filter / post-filter** | Filtering inside the search (pre) vs dropping results after it (post). Post-filtering hurts recall and leaks | [Index design](01-ingestion/index-design.md) |
| **Quantization** | Storing vectors with fewer bits (int8, binary) to save memory, usually with rescoring | [Scaling](01-ingestion/scaling.md) |
| **Quarantine** | Holding area for items that can't be indexed safely: unreadable even after LLM-assisted extraction, external models not allowed, unknown format, or rejected in review | [Parse confidence](01-ingestion/parse-confidence.md) |
| **Query flow** | The flows that run when a user asks a question (serving, cache and memory). Someone is waiting, so every stage has a latency budget | [README](README.md#the-five-workflows) |
| **Recall@k** | Share of questions where an expected source appears in the top *k* results | [Offline evaluation](05-observability-and-evaluation/offline-evaluation.md) |
| **Reconciliation** | Scheduled comparison of source IDs and versions with the index, to catch missed changes and deletions | [Change detection](04-knowledge-refresh/change-detection.md) |
| **Reranker** | A model that re-scores retrieved candidates for precision | [Reranking](02-serving/reranking.md) |
| **Review and publish** | The stage where a steward checks new or changed content in the staging index against the original, then publishes it to the live index | [Review and publish](01-ingestion/review-and-publish.md) |
| **Reversible tokenization** | Replacing PII with consistent tokens that can be mapped back later | [PII handling](02-serving/pii-handling.md) |
| **RRF** | Reciprocal Rank Fusion: merging ranked lists by summing 1/(k + rank) | [Retrieval](02-serving/retrieval.md) |
| **Semantic cache** | Cache that returns stored answers for semantically similar questions. Risky; needs strict rules | [Semantic cache safety](03-cache-and-memory/semantic-cache-safety.md) |
| **Shadow / canary release** | Shadow: run a change on live traffic without serving it. Canary: serve it to a small share of traffic and compare with a control group | [Continuous improvement](05-observability-and-evaluation/continuous-improvement.md) |
| **SLI / SLO** | Service level indicator (what you measure) / objective (the target for it) | [SLOs and accuracy](00-foundations/slos-and-accuracy.md) |
| **Soft filter** | A filter extracted from the question (country, year). Pre-filter only under strict conditions, otherwise a boost | [Query construction](02-serving/query-construction.md) |
| **Staging index** | A copy of the search index (same engine and embedding model) that holds versions waiting for review. Only the review screen queries it; serving never does | [Review and publish](01-ingestion/review-and-publish.md) |
| **Stale hit** | A retrieved chunk whose `last_verified_at` exceeds its freshness policy | [Serving-time freshness check](04-knowledge-refresh/serving-time-freshness-check.md) |
| **Steward** | The group in the owning department that approves access to a collection, reviews it regularly and approves new content before it is published | [Data ownership and isolation](00-foundations/data-ownership-and-isolation.md) |
| **Sufficiency gate** | The pre-generation decision to answer, clarify or abstain based on evidence strength | [Sufficiency gate](02-serving/sufficiency-gate.md) |
| **Table profile** | One index chunk describing a large table kept in a SQL store (columns, row count, date range), so retrieval can find it and the router can query it | [Spreadsheets (XLSX)](01-ingestion/spreadsheets.md) |
| **Tombstone** | A deletion marker (`deleted = true`) that hides content immediately, before physical purge | [Deletion propagation](04-knowledge-refresh/deletion-propagation.md) |
| **TTFT** | Time to first token: how quickly the first part of an answer appears | [ADR 0007](adr/0007-buffer-answers-before-output-check.md) |
| **Verified value** | A value a reviewer checked against the original file, or corrected (`verified_by`). Counts as exact evidence, even if a model extracted it | [ADR 0011](adr/0011-llm-extraction-with-human-review.md) |
