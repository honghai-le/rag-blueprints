# Tracing

> **TL;DR** — Create one trace per request, with a span per pipeline stage and a "generation" record per LLM call. Record inputs, outputs, scores, latency, cost, retrieved IDs and **versions**. Send only tokenized text. Trace ingestion too, so a bad answer can be followed down to the exact document version and parse.

## Why it matters

When a user reports a wrong answer, these questions need answers in minutes, not days:

- Was the right document in the index? Was it retrieved? Did reranking drop it?
- Did the gate see weak evidence and answer anyway?
- Was the answer faithful to the sources, and were the sources themselves wrong or stale?
- Which prompt, model and index version produced it?

Without stage-level traces, every investigation starts with "let's try to reproduce it."

## The practice

### Trace structure

```
trace: request 4c1e...   user=hash(u-482) tenant=acme session=s-77 route=rag
│  versions: index=kb_v7 prompt=answer@12 llm=<model-id> reranker=<id>@3 gate=τ-set-5
├─ span: input_guardrail      score=0.02 verdict=allow                         38 ms
├─ span: pii_detect           entities=[PERSON×1]                               21 ms
├─ span: cache_exact          hit=false                                          2 ms
├─ generation: query_understanding  model=<small-model> tokens=820/140         710 ms
│     output: route=rag complex=false filters={country: VN (pre)}
├─ span: cache_semantic       best_sim=0.91 hit=false                           14 ms
├─ span: retrieve             bm25=100 dense=100 fused=100 relaxed=false        180 ms
│     top_ids: [chunk 5e1c (cko c1f3@4), chunk 77ab (cko c1f3@4), ...]
├─ span: rerank               top1_p=0.93 kept=6                               240 ms
├─ span: freshness            stale=0 excluded=0                                 1 ms
├─ span: gate                 decision=ANSWER reasons=[top1≥τ, entities ok]     3 ms
├─ generation: answer         model=<model-id> tokens=5200/210                3900 ms
├─ span: output_guardrail     citations=ok grounded=6/6 policy=ok pii=ok       620 ms
└─ result: answered  total=5.9 s  cost=$0.0xx
```

### What to record per span

| Span | Must record |
|---|---|
| Input guardrail | Score, verdict, classifier version |
| Query understanding | Route, rewrites, sub-queries, filters (pre vs boost), validation fallbacks |
| Cache | Layer, hit or miss, similarity for semantic lookups |
| Retrieval | Filters applied, candidate counts per method, top IDs with `cko_id@version`, relaxation |
| Rerank | Top-k calibrated scores, what was kept |
| Freshness | Stale, excluded, caveated chunks |
| Gate | Decision and the signals behind it |
| Generation | Model, prompt version, tokens, latency, structured output |
| Output guardrail | Result per check, unsupported claims, regenerations |

### Trace-level metadata

Pseudonymous user ID (hash), tenant, session, route, final outcome (answered, abstained, refused, error), cache layer hit, total latency, total cost, and all component versions ([Versioning and lineage](../00-foundations/versioning-and-lineage.md)).

### PII in traces

- Send **tokenized** text only ([PII handling](../02-serving/pii-handling.md)). Most tracing SDKs (Langfuse included) let you register a masking function that runs before data leaves the process.
- Restrict access to trace payloads. They contain business content.
- Set retention and support targeted deletion for erasure requests ([Deletion propagation](../04-knowledge-refresh/deletion-propagation.md)).

### Sampling

- **Metadata for 100% of requests** (latency, outcome, versions, IDs, scores). It's small, and SLO metrics depend on it.
- **Full payloads**: 100% at first. At high volume, sample, but always keep errors, abstentions, guardrail failures and negative feedback.

### Trace ingestion too

One trace per ingested document: stages, durations, conversion chain, parse confidence, chunk count, quarantine reason. Link serving citations (`cko_id@version`) to ingestion traces, so you can jump from a bad answer to the parse that produced its source.

### Standards

Emit traces through OpenTelemetry where possible, so LLM traces line up with infrastructure traces (database, cache, HTTP). LLM observability tools such as Langfuse can ingest OpenTelemetry data and add LLM-specific views (prompts, generations, scores, datasets).

## Pitfalls

- **One span for "the RAG call"**, with no stage breakdown.
- **No versions on traces.** Regressions can't be attributed.
- **Raw PII in trace payloads.**
- **Sampling away the failures**, keeping only random successes.
- **Tracing serving but not ingestion.**

## Checklist

- [ ] Every request has a trace with one span per stage.
- [ ] Spans record scores, IDs (`cko_id@version`) and decisions, not just latency.
- [ ] Traces carry all component versions.
- [ ] Payloads are tokenized before export, and access is restricted.
- [ ] Failures, abstentions and negative feedback are always kept.
- [ ] Ingestion is traced per document and linked from citations.

## Related

- [Metrics and alerting](metrics-and-alerting.md)
- [Online evaluation](online-evaluation.md)
- [Versioning and lineage](../00-foundations/versioning-and-lineage.md)
- [Latency budget](../00-foundations/latency-budget.md)
