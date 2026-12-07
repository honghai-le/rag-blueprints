# Feedback loop

> **TL;DR** — Turn every confirmed failure into three things: a **root cause attributed to one stage** (found by walking the trace), a **fix** in that stage, and a **new golden item** so the failure can never come back unnoticed. Review the queue weekly, and send content gaps to content owners.

## Why it matters

Without a loop, the same failures repeat. Fixes land in the wrong stage (a prompt tweak for what was really a parsing bug), and the golden set stops matching what users actually ask. A disciplined loop is how 95% becomes 99%.

## The practice

### Inputs to the review queue

- Negative feedback (thumbs down with reason codes: wrong, outdated, incomplete, not relevant).
- Rephrases and abandonment ([Online evaluation](online-evaluation.md)).
- Low online judge scores.
- Sampled abstentions (to find false abstentions).
- Reports from subject-matter experts and support teams.

### Attribute the failure to a stage

Walk the trace from the bottom up:

```mermaid
flowchart TB
  A{"Does the answer exist in the sources at all?"} -- no --> GAP["Content gap → content owner"]
  A -- yes --> B{"Is the source indexed and parsed correctly?"}
  B -- no --> ING["Ingestion: parse, conversion, ACL, freshness"]
  B -- yes --> C{"Was the right chunk in the top 50 to 100 candidates?"}
  C -- no --> RET["Retrieval: chunking, query understanding, filters, embeddings"]
  C -- yes --> D{"Did it survive reranking into the top 5 to 8?"}
  D -- no --> RR["Rerank: model, calibration, truncation"]
  D -- yes --> E{"Was the gate decision right?"}
  E -- no --> GATE["Gate: threshold, coverage checks"]
  E -- yes --> F{"Is the answer faithful to the evidence?"}
  F -- no --> GEN["Generation: prompt, model, context order"]
  F -- yes --> G{"Was the evidence itself current and correct?"}
  G -- no --> FR["Freshness or source quality"]
  G -- yes --> H["Guardrail false positive, or a labeling error"]
```

### Failure taxonomy

| Code | Stage | Typical fix |
|---|---|---|
| `content_gap` | Source content | Content owner writes or updates the document |
| `ingest_parse` | Parsing / conversion | Better parser, confidence threshold, quarantine rule |
| `ingest_acl` | ACL sync | Connector permission mapping |
| `chunking` | Chunking | Strategy for that object type, contextual headers |
| `retrieval_miss` | Retrieval | Synonyms, filters, embedding model, candidate count |
| `query_understanding` | Routing / rewrite / filters | Prompt, catalog, rewrite guard |
| `rerank` | Reranking | Model, calibration, input truncation |
| `gate_false_answer` / `gate_false_abstain` | Gate | Threshold, coverage checks |
| `unfaithful` | Generation | Prompt rules, context size, model |
| `stale` | Refresh | Freshness policy, sync, reconciliation |
| `cache_false_hit` | Cache | Semantic threshold, entity checks |
| `guardrail_fp` | Guardrails | Classifier threshold, benign test cases |

Track counts per code. The biggest bucket is where to invest next.

### Every fix adds a test

For each confirmed failure:

1. Add the question (tokenized) to the golden set, with expected sources and outcome ([Golden dataset](golden-dataset.md)).
2. Fix the attributed stage.
3. Show in the PR's eval report that the new item now passes and nothing else regressed ([Offline evaluation](offline-evaluation.md)).

### Content gaps go to content owners

Some failures aren't system bugs: the knowledge simply isn't written down, or it's contradictory. Send a weekly report per owner, covering top abstained query clusters, conflicting-source pairs and documents past `review_after`. The RAG system shows where the organization's knowledge has holes.

### Cadence

- **Weekly quality review**: queue triage, taxonomy counts, top actions.
- **Monthly**: golden set health (size per domain, stale items, real vs synthetic mix), offline vs online precision gap.

## Pitfalls

- **Fixing symptoms in the prompt** when the cause is in retrieval or ingestion.
- **Fixes without golden items.** The failure returns silently.
- **No taxonomy**, so effort follows the loudest complaint, not the biggest bucket.
- **Treating content gaps as system bugs.**

## Checklist

- [ ] All feedback sources feed one review queue.
- [ ] Each confirmed failure gets a taxonomy code from the trace walk.
- [ ] Each fix adds a golden item and shows it passing in CI.
- [ ] Taxonomy counts are reviewed weekly.
- [ ] Content gap reports go to content owners.

## Related

- [Online evaluation](online-evaluation.md)
- [Golden dataset](golden-dataset.md)
- [Tracing](tracing.md)
- [Freshness policy](../04-knowledge-refresh/freshness-policy.md)
