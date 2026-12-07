# 02 — Serving

How a question becomes a safe, grounded, cited answer in under 10 s, or an honest abstention.

```mermaid
flowchart TB
  IN([User query]) --> G1["Input guardrail: injection and jailbreak"]
  IN --> G2["PII detection + reversible tokens"]
  G1 --> J{Safe?}
  G2 --> J
  J -- no --> BLK([Refuse])
  J -- yes --> EC{Exact cache hit?}
  EC -- yes --> OUT([Answer + citations])
  EC -- no --> QU["Query understanding: route, rewrite, sub-queries, filters"]
  QU -->|out of scope| ABS([Abstain with a helpful message])
  QU -->|ambiguous| CLR([Ask a clarifying question])
  QU -->|chitchat| DIR[Direct reply, no retrieval]
  QU -->|structured| SQL["Text-to-SQL or API tool"]
  QU -->|rag| SC{Semantic cache hit?}
  SC -- yes --> OUT
  SC -- no --> RET["Retrieve: hard pre-filter, BM25 + dense, RRF"]
  RET --> RR[Rerank]
  RR --> SG{Enough evidence?}
  SG -->|"no, first try: relax soft filters"| RET
  SG -->|"no, after retry"| ABS
  SG -->|yes| GEN[Generate with citations]
  SQL --> GEN
  GEN --> OG["Output guardrail: citations, groundedness, policy, PII leak"]
  DIR --> OG
  OG -- fail --> ABS
  OG -- pass --> DT[Detokenize entitled values] --> OUT
```

## Stages

| # | Stage | Purpose | p95 budget | Doc |
|---|---|---|---|---|
| 1 | Input guardrail | Block prompt injection, jailbreaks, abuse | 300 ms (parallel with 2) | [Input guardrails](input-guardrails.md) |
| 2 | PII handling | Tokenize PII reversibly before it leaves the trust boundary | (parallel with 1) | [PII handling](pii-handling.md) |
| 3 | Exact cache | Return verified answers to repeated questions | 20 ms | [Cache layers](../03-cache-and-memory/cache-layers.md) |
| 4 | Routing | Choose the path: rag, structured, chitchat, clarify, out of scope | 1,000 ms total for 4–6 (**one** LLM call) | [Routing](routing.md) |
| 5 | Query translation | Standalone rewrite; decompose complex questions | (same call) | [Query translation](query-translation.md) |
| 6 | Query construction | Turn constraints into filters; add hard filters from the session | (same call) | [Query construction](query-construction.md) |
| 7 | Semantic cache | Reuse answers to equivalent questions, safely | 50 ms | [Semantic cache safety](../03-cache-and-memory/semantic-cache-safety.md) |
| 8 | Retrieval | Hard pre-filter → BM25 + dense → RRF fusion | 300 ms | [Retrieval](retrieval.md) |
| 9 | Rerank | Cross-encoder scoring of top candidates | 300 ms | [Reranking](reranking.md) |
| 10 | Sufficiency gate | Answer, clarify, or abstain based on evidence strength | 50 ms | [Sufficiency gate](sufficiency-gate.md) |
| 11 | Generation | Grounded answer with citations | 4,500 ms | [Answer generation](answer-generation.md) |
| 12 | Output guardrail | Citations, groundedness, policy, PII leak; then detokenize | 800 ms | [Output guardrails](output-guardrails.md) |

Full budget and timeout behavior: [Latency budget](../00-foundations/latency-budget.md).

## How this differs from a "textbook" pipeline

| Textbook | Here | Why |
|---|---|---|
| Separate LLM calls for routing, rewriting, filter extraction | One structured call | Saves ~2–3 s. See [ADR 0008](../adr/0008-router-before-query-translation.md) |
| Decompose every query | Decompose only when the router flags it | Most queries are simple |
| Mask PII before everything | Reversible tokens; real values used inside the trust boundary | Masking breaks retrieval of person-specific questions. See [ADR 0006](../adr/0006-reversible-pii-tokenization.md) |
| Score answers with ROUGE/METEOR inline | Sufficiency gate inline; quality metrics offline and async | No reference answer exists at request time. See [ADR 0005](../adr/0005-no-reference-metrics-in-serving-path.md) |
| Stream tokens straight to the user | Buffer, check, then return | Accuracy first. See [ADR 0007](../adr/0007-buffer-answers-before-output-check.md) |

## Serving rules

1. **Hard filters come from the session, never from the LLM.** Tenant, ACL, deleted, validity.
2. **Safety stages fail closed. Performance stages fail open.**
3. **Retrieved text is data, not instructions.** It is delimited in the prompt and never triggers tools by itself.
4. **No evidence, no answer.** The gate decides, not the LLM's mood.
5. **Everything after the response is async**: trace export, online evaluation, cache writes.
