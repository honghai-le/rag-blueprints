# Sufficiency gate

> **TL;DR** — Before generating, decide whether the evidence is strong enough to answer. Use calibrated rerank scores, per-sub-query coverage, entity coverage, freshness and parse confidence. The outcome is answer, partial answer, clarify or abstain. This gate is the main lever for the 99% answered-precision SLO, and it replaces any idea of scoring answers with ROUGE/METEOR at request time.

## Why it matters

LLMs answer even when the context doesn't contain the answer. They fill gaps with plausible text. "Say 'I don't know' if unsure" in the prompt helps a little, but it isn't measurable or tunable. A gate *before* generation is:

- **Deterministic and fast** (milliseconds).
- **Tunable** with one threshold, chosen from data.
- **Explainable**: the trace shows exactly why the system abstained.

Inline ROUGE or METEOR cannot do this job. They need a reference answer, and a live request has none. See [ADR 0005](../adr/0005-no-reference-metrics-in-serving-path.md).

## The practice

### Signals

| Signal | Meaning | Source |
|---|---|---|
| Top-1 calibrated score | Probability the best chunk is relevant | [Reranking](reranking.md) |
| Count above threshold | Breadth of support | Reranking |
| Sub-query coverage | Every sub-query has at least one strong chunk | [Query translation](query-translation.md) |
| Entity coverage | Key entities in the query (country, product, customer) appear in the top chunks | Query understanding + chunk text/metadata |
| Freshness | Top chunks are allowed by the freshness policy | [Serving-time freshness check](../04-knowledge-refresh/serving-time-freshness-check.md) |
| Parse confidence | Top chunks come from trustworthy parses | [Parse confidence](../01-ingestion/parse-confidence.md) |
| Exact-value support | For a question that needs an exact number, at least one strong chunk was read from the file's data, by OCR or checked by a reviewer, not estimated from an image (`approximate`) | [Charts, diagrams and images](../01-ingestion/charts-diagrams-and-images.md), [ADR 0011](../adr/0011-llm-extraction-with-human-review.md) |
| Optional LLM check | "Can this question be fully answered from this context? yes / partial / no" | Small LLM, **borderline cases only** (~300–500 ms) |

### Decision

```python
def gate(plan, evidence, policy) -> Decision:
    strong = [c for c in evidence if c.p_relevant >= policy.tau]

    if not strong:
        return Decision.ABSTAIN if plan.relaxed else Decision.RETRY_RELAXED

    if plan.sub_queries:
        missing = [sq for sq in plan.sub_queries if not any(c.sub_query == sq for c in strong)]
        if missing and len(missing) == len(plan.sub_queries):
            return Decision.ABSTAIN
        if missing:
            return Decision.PARTIAL(missing=missing)        # answer what is supported, say what isn't

    if not entities_covered(plan.entities, strong):
        return Decision.CLARIFY_OR_ABSTAIN                 # e.g. asked for SG, evidence only covers VN

    if policy.domain_is_high_risk and min_parse_conf(strong) < policy.min_parse_conf:
        return Decision.ABSTAIN

    if plan.needs_exact_value and all(c.approximate for c in strong):
        # only model estimates read off a chart image: say "about" and cite it, or abstain
        return Decision.ABSTAIN if policy.domain_is_high_risk else Decision.ANSWER_APPROXIMATE

    if policy.tau <= strong[0].p_relevant < policy.tau_high and policy.llm_check_enabled:
        return llm_sufficiency_check(plan, strong)        # borderline only

    return Decision.ANSWER
```

### Calibrate τ on data

1. The golden set must contain **unanswerable** questions (20–30%): out-of-corpus topics, wrong-country variants, questions about deleted documents, negative access tests.
2. Run the pipeline and record gate signals for every item.
3. Sweep τ and plot **answered precision** against **abstention rate**.
4. Choose the lowest abstention rate at which answered precision ≥ 99%.
5. Re-calibrate when the reranker, chunking or index changes. Version the threshold set.

Different domains can have different τ (HR policy stricter than general IT help). Use separate golden subsets to set each one.

### Abstain helpfully

An abstention should still be useful:

> I couldn't find a policy on carrying over leave for contractors in the knowledge base. The closest document is the *Annual Leave Policy — Vietnam* [link], which covers employees only. You may want to ask HR directly.

- Say what was searched (scope), not "I don't know".
- Link the closest documents if they're related.
- Offer a next step (rephrase, human contact).
- **Partial answers** state clearly which part is answered and which isn't.

### Monitor it

- Abstention rate by route, domain and tenant. Alert on sudden shifts in either direction.
- **False abstentions** (from online judge disagreements and user feedback) feed the golden set.
- Relaxation retry rate.

## Pitfalls

- **Relying on the prompt alone** to make the LLM refuse.
- **Raw, uncalibrated scores as thresholds.**
- **A golden set without unanswerable questions.** The gate can't be tuned.
- **Abstaining with a bare "I don't know"**, so users lose trust and stop asking.
- **One global τ** across domains with very different risk.

## Checklist

- [ ] The gate runs before generation on every `rag` request.
- [ ] τ was chosen from a precision/abstention sweep on the golden set.
- [ ] Sub-query and entity coverage are checked.
- [ ] Abstentions include scope, closest documents and a next step.
- [ ] Abstention rate and false abstentions are monitored.

## Related

- [Reranking](reranking.md)
- [SLOs and accuracy](../00-foundations/slos-and-accuracy.md)
- [Golden dataset](../05-observability-and-evaluation/golden-dataset.md)
- [ADR 0003 — Accuracy SLO definition](../adr/0003-accuracy-slo-definition.md)
- [ADR 0005 — No reference metrics in the serving path](../adr/0005-no-reference-metrics-in-serving-path.md)
