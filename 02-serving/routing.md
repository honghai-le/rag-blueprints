# Routing

> **TL;DR** — Decide the path **before** doing expensive work: `rag`, `structured` (SQL/API), `chitchat`, `clarify` or `out_of_scope`, plus a `complex` flag that turns on decomposition. Do routing, rewriting and filter extraction in **one** structured-output call to a small, fast model. Add an embedding-based fast path for frequent intents.

## Why it matters

Without routing, every query goes through the full RAG pipeline:

- "How many deals closed last quarter?" goes to vector search, which returns five deal cards. The LLM "counts" five. That's a wrong answer.
- "Thanks!" triggers retrieval, reranking and a 4-second generation.
- "What's the policy?" (which policy?) gets an answer for a guessed policy instead of a clarifying question.

## The practice

### Routes

| Route | When | Example | Path |
|---|---|---|---|
| `rag` | Answer is in documents or record cards | "What does the leave policy say about carry-over?" | Retrieval pipeline |
| `structured` | Aggregation, ranking, live values, lookup by exact ID | "How many open opportunities over $50k close this quarter?" | Text-to-SQL or API tool |
| `chitchat` | Greetings, thanks, meta questions about the assistant | "Thanks, that helped" | Direct reply, no retrieval |
| `clarify` | Ambiguous: a missing entity, scope or time | "What's the policy?" | Ask a clarifying question |
| `out_of_scope` | Outside the assistant's purpose | "Write me a poem about cats" | Polite refusal with scope explanation |

The `complex: true` flag (multi-part, comparison, multi-hop) turns on decomposition in [Query translation](query-translation.md).

### One call: query understanding

```json
{
  "route": "rag",
  "complex": true,
  "standalone_query": "Compare annual leave entitlement for full-time employees in Vietnam and Singapore",
  "sub_queries": [
    "Annual leave entitlement for full-time employees in Vietnam",
    "Annual leave entitlement for full-time employees in Singapore"
  ],
  "filters": {
    "object_type": {"value": "policy_document", "confidence": "high", "explicit": false},
    "country": {"value": ["VN", "SG"], "confidence": "high", "explicit": true}
  },
  "entities": ["Vietnam", "Singapore", "annual leave", "full-time"],
  "time_scope": {"as_of": "now"},
  "clarification": null
}
```

- Use a **small, fast model** with structured output (JSON schema enforced).
- Put the static part (instructions, route definitions, metadata catalog) first, so prompt caching applies.
- **Validate** the output: unknown routes or fields → fall back to `rag` with the original query and hard filters only.

### Fast path for frequent intents

Before the LLM call, an embedding k-NN classifier over a few hundred labeled example queries can route the most common intents in ~10–20 ms. Use it only when it is confident. Otherwise, use the LLM. This works well for `chitchat` and very common `rag` topics.

### Prefer clarifying over guessing

Accuracy first means that an ambiguous question gets a short clarifying question, not an answer for the most likely interpretation. Keep clarifications rare and specific:

> "Which country's leave policy: Vietnam, Singapore or Thailand?"

Use the user's profile (department, country from the identity provider) to fill in defaults when that is safe. Ask when it is not.

### Evaluate the router

- Labeled set of 300+ real queries with expected routes.
- Report a confusion matrix. The costly errors are:
  - `structured` → `rag`: wrong aggregations
  - `rag` → `out_of_scope`: false refusals
- Re-run on every prompt or model change, as part of [offline evaluation](../05-observability-and-evaluation/offline-evaluation.md).

## Pitfalls

- **Four LLM calls** for route, rewrite, decompose and filter. That's ~3 s gone.
- **No structured route.** Vector search is asked to count.
- **Guessing on ambiguous questions.**
- **Unvalidated JSON** passed into the retriever.
- **Router never evaluated** separately, so its errors look like retrieval failures.

## Checklist

- [ ] Routing, rewriting, decomposition and filter extraction happen in one call.
- [ ] Output is schema-validated, with a safe fallback.
- [ ] A structured route exists for aggregation and exact lookups.
- [ ] Ambiguous questions produce clarifying questions.
- [ ] The router has its own labeled eval set and confusion matrix.

## Related

- [Query translation](query-translation.md)
- [Query construction](query-construction.md)
- [Data organization](../01-ingestion/data-organization.md)
- [ADR 0008 — Router before query translation](../adr/0008-router-before-query-translation.md)
