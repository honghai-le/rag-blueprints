# Key design questions

> **TL;DR** — Five questions every production RAG design has to answer before it ships: data integrity, data ownership, query efficiency, what to optimize and when, and how accuracy improves over time. Each answer below is short and links to the practices that implement it. Use this page to review a design or to prepare a design discussion.

## 1. How is data integrity controlled from raw file to index?

**Short answer:** treat ingestion like a ledger. Nothing changes silently, nothing disappears silently, and every chunk can be traced back to the exact bytes it came from.

| Stage | Integrity control |
|---|---|
| Fetch | Originals stored **write-once and versioned**, with a sha256 checksum compared against the source's size or ETag where available |
| Convert / parse | Output must be non-empty with pages preserved. Every parse gets a **confidence score**; low confidence goes to LLM-assisted extraction and then quarantine if still unreadable, never to the index |
| Normalize | Every CKO must **validate against the schema** (ACL required, hashes computed). Invalid objects go to a dead-letter queue with the reason |
| Chunk | **Coverage invariant**: the chunks together must contain the whole parsed text, with no text dropped between chunks |
| Embed / index | Vector dimension and validity checked; index writes read back and counted |
| Review and publish | New and changed content waits in a **staging index** until a steward checks it against the original. Serving never queries staging. Deletions and ACL changes apply at once |
| End to end | **Every item ends in exactly one recorded state** (staged, indexed, unchanged, quarantined, rejected, deleted), and the counts must add up. Daily reconciliation: source IDs = CKO store = index |
| Over time | Deterministic IDs and content hashes make re-runs idempotent. Version checks stop old updates from overwriting new ones. Tombstones handle deletions |
| Audit | Lineage chain: answer → chunk → `cko_id@version` → raw blob checksum |

**Read more:** [Data integrity](01-ingestion/data-integrity.md) · [Parse confidence](01-ingestion/parse-confidence.md) · [Review and publish](01-ingestion/review-and-publish.md) · [Incremental updates](04-knowledge-refresh/incremental-updates.md) · [Change detection](04-knowledge-refresh/change-detection.md) · [Versioning and lineage](00-foundations/versioning-and-lineage.md)

## 2. How does each department keep ownership of its data without leaks?

**Short answer:** every collection has an **owning department, a steward and a classification**. The owner decides who can see it, and the platform enforces that decision in three rings. All access is audited and tested.

| Ring | Leak it prevents | Controls |
|---|---|---|
| **Inside the system** | A user sees a document they aren't allowed to see | ACLs synced from source systems; default deny; **hard pre-filter in retrieval** built from the login session, never from the LLM; caches scoped by ACL fingerprint; memory bound to one user; output PII-leak check |
| **Between departments** | HR data reaching Sales, or an admin browsing restricted data | Department as a namespace; dedicated partitions for restricted collections; separate encryption keys per department; no standing admin access to content; tokenized debug views |
| **Company boundary** | Data leaving the company through vendors, logs or traces | Only approved LLM providers (no training on data, limited retention, agreed region); **restricted data served only by self-hosted models**; PII tokenized before any external call; tokenized traces and logs; network egress allowlist |

Plus: a retrieval audit log (who retrieved which document), anomaly alerts, quarterly access reviews by stewards, **negative access tests** in the golden set and **access canaries** probed daily. The target is zero violations, treated as a sev-1 incident.

**Read more:** [Data ownership and isolation](00-foundations/data-ownership-and-isolation.md) · [Access control](00-foundations/access-control.md) · [PII handling](02-serving/pii-handling.md) · [Cache layers](03-cache-and-memory/cache-layers.md)

## 3. How should the system be structured so queries are fast and accurate?

**Short answer:** accuracy and speed come from different parts of the design. Build both on purpose.

**Accuracy is a chain.** Each link can only lose quality, never recover it:

1. **Right data**: parse confidence, chunking by object type, CKO metadata.
2. **Recall**: hard pre-filter, then hybrid BM25 + dense search, fused with RRF.
3. **Precision**: a cross-encoder reranker with calibrated scores.
4. **Honesty**: a sufficiency gate that abstains when evidence is weak.
5. **Verification**: an output guardrail that checks citations and groundedness.

**Speed is a budget.**

- One LLM call for routing, rewriting and filters.
- Parallel guardrails and searches.
- Small context (5–8 chunks).
- Four cache layers.
- Filter-aware indexes, partitioned by tenant or department.
- Aggregation questions routed to SQL instead of vector search.

| Stage | p95 budget | Role |
|---|---|---|
| Guardrails + PII (parallel) | 300 ms | Safety |
| Exact cache | 20 ms | Speed |
| Query understanding (1 call) | 1,000 ms | Routing, rewrite, filters |
| Semantic cache | 50 ms | Speed |
| Retrieval | 300 ms | Recall |
| Rerank | 300 ms | Precision |
| Sufficiency gate | 50 ms | Honesty |
| Generation | 4,500 ms | Answer |
| Output guardrail | 800 ms | Verification |
| Headroom | ~2,700 ms | Spikes |

**Read more:** [Serving overview](02-serving/README.md) · [Latency budget](00-foundations/latency-budget.md) · [Retrieval](02-serving/retrieval.md) · [Index design](01-ingestion/index-design.md) · [Data organization](01-ingestion/data-organization.md)

## 4. Which steps should be optimized, and in which phases?

**Short answer:** optimize in the order errors flow, and only what you can measure. Upstream problems can't be fixed downstream. A reranker can't recover a chunk that was never parsed correctly.

- **Accuracy leverage, highest first:** parsing → chunking → retrieval recall → rerank → gate → generation prompt.
- **Latency leverage, highest first:** generation (context size, output length, prompt caching) → number of LLM calls → caching → rerank and retrieval.

| Phase | Focus | Exit criteria |
|---|---|---|
| **0 — Baseline** | Golden set v1, tracing, simplest end-to-end pipeline, eval in CI | Baseline numbers for recall@50, answered precision, abstention, p95 |
| **1 — Accuracy + access control** | Parse confidence, chunking by type, CKO + ACL pre-filter, rerank, sufficiency gate, groundedness check, PII tokenization | recall@50 ≥ 95%, answered precision ≥ 99%, **zero access leaks** |
| **2 — Latency + cost** | Single query-understanding call, router, parallelism, context tuning, caches, timeouts | p95 ≤ 10 s with precision unchanged |
| **3 — Freshness + scale** | Change feeds + reconciliation, freshness policy, deletion canaries, cache invalidation, partitioning, blue/green reindex | Freshness and deletion SLAs met; drift ≈ 0 |
| **4 — Continuous improvement** | Online eval, feedback loop, domain fine-tuning, burn-rate alerts | Weekly precision estimate; failure counts trending down |

Security is **not** a later phase. Access control ships with Phase 1.

**Read more:** [Delivery phases](00-foundations/delivery-phases.md) · [SLOs and accuracy](00-foundations/slos-and-accuracy.md) · [Offline evaluation](05-observability-and-evaluation/offline-evaluation.md)

## 5. How does the system become more accurate over time?

**Short answer:** through a flywheel that turns usage into data, and data into tested changes.

1. **Collect signals**: feedback, rephrases, online judge scores, abstentions.
2. **Triage** each confirmed failure to the stage that caused it (content gap, parse, chunking, retrieval, rerank, gate, generation, freshness).
3. **Fix it and add a golden item**, so it can never regress unnoticed.
4. **Grow domain assets**:
   - glossary and synonyms
   - router examples
   - labeled query–chunk pairs with hard negatives, used to fine-tune the reranker first (no reindex needed), then the embedding model
5. **Recalibrate** the gate and cache thresholds after model or index changes.
6. **Ship safely**: offline gate → shadow traffic → canary → full rollout, with versioned rollback.
7. **Feed content owners**: abstained topics and conflicting documents go back to the people who can fix the content.

Track the trend monthly: answered precision (offline and online), abstention, false abstention, failure counts by stage, golden set size and share of real questions.

**Read more:** [Continuous improvement](05-observability-and-evaluation/continuous-improvement.md) · [Feedback loop](05-observability-and-evaluation/feedback-loop.md) · [Online evaluation](05-observability-and-evaluation/online-evaluation.md) · [Golden dataset](05-observability-and-evaluation/golden-dataset.md)
