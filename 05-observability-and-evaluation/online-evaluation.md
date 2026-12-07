# Online evaluation

> **TL;DR** — On live traffic there are no reference answers, so use **reference-free** signals: an async LLM judge for faithfulness and relevance on a sample, behavior signals (rephrasing, abandonment, citation clicks), explicit feedback, and gate and guardrail statistics. Write scores back onto traces, estimate production precision weekly, and send disagreements to human review.

## Why it matters

The golden set only covers the questions you thought of. Production brings new topics, new phrasing, new documents and new failure modes. Online evaluation is how you find out that:

- Questions about a newly launched product are mostly abstained (content gap).
- Faithfulness dropped after a source changed its export format.
- A tenant's users rephrase every question twice (silent dissatisfaction).

## The practice

### Signals

| Signal | Type | What it tells you |
|---|---|---|
| Faithfulness (answer vs retrieved context) | LLM judge, sampled | Hallucinations that got past the guardrail |
| Context relevance (retrieved chunks vs question) | LLM judge, sampled | Retrieval quality on real queries |
| Answer relevance (answer vs question) | LLM judge, sampled | Answered a different question |
| Explicit feedback | Thumbs up/down + reason | Direct quality signal (sparse and biased toward negative) |
| **Rephrase rate** | Behavior | User asks again within ~60 s with a similar question → likely a failure |
| Abandonment | Behavior | Session ends right after an answer or abstention |
| Citation clicks | Behavior | Users checking the sources |
| Abstention rate, gate reasons | System | Coverage and evidence strength |
| Guardrail fail and regeneration rates | System | Generation quality |

### Sampling

- **5–10% random sample** for judge scoring, stratified by route, tenant and domain so small segments are visible.
- **100%** of negative feedback, rephrases and guardrail failures.
- A slice of abstentions, to find false abstentions.

### Run it async

```
request completes → trace exported → eval queue → judge worker → score written to trace
```

Never on the request path. Judge latency and cost must not affect users.

### Estimating production precision

1. Weekly, take the judged sample of answered requests.
2. Have humans review a subset (e.g., 100) to check judge accuracy on current traffic.
3. Report **estimated answered precision with a confidence interval**, next to the offline number. A growing gap between offline and online numbers means the golden set no longer represents production.

### Drift detection

- **Query drift**: cluster query embeddings weekly. New clusters with high abstention are content gaps. New clusters with low faithfulness are quality problems.
- **Score drift**: alert when the faithfulness or relevance rolling average drops below its baseline ([Metrics and alerting](metrics-and-alerting.md)).

### Close the loop

Low judge scores, negative feedback and rephrases go to the human review queue. Confirmed failures are triaged and turned into golden items ([Feedback loop](feedback-loop.md)).

## Pitfalls

- **Judging inline**, adding latency and cost to every request.
- **Only thumbs-down.** Most unhappy users never click it. Rephrase rate catches more.
- **Random-only sampling.** Small tenants and rare routes never show up.
- **Trusting the judge on new traffic** without periodic human checks.
- **Scores that live in a separate tool**, not on the traces they belong to.

## Checklist

- [ ] An async judge scores a stratified sample for faithfulness and relevance.
- [ ] Rephrase rate and abandonment are computed.
- [ ] All negative feedback and guardrail failures reach human review.
- [ ] Scores are written onto traces.
- [ ] A weekly production precision estimate is published with a confidence interval.
- [ ] Query clusters are reviewed for content gaps.

## Related

- [Offline evaluation](offline-evaluation.md)
- [Feedback loop](feedback-loop.md)
- [Tracing](tracing.md)
- [Metrics and alerting](metrics-and-alerting.md)
