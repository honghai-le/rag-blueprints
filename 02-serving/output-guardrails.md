# Output guardrails

> **TL;DR** — Check the buffered answer in order of cost: citation validity (code), groundedness (NLI model or small LLM judge), policy/safety, and PII leaks. Run every check on the **tokenized** text. Detokenize entitled values last. On failure, regenerate once if the budget allows, otherwise abstain. Never return an answer that failed a check.

## Why it matters

The output guardrail is the last point where a wrong or harmful answer can be stopped:

- A claim that no cited source supports (hallucination that slipped past the gate).
- A citation pointing to a source that says something different.
- A colleague's phone number that came along in a retrieved meeting note.
- Advice the company isn't allowed to give (legal, medical, financial).

## The practice

### Checks, cheapest first

| # | Check | Method | Typical latency | On failure |
|---|---|---|---|---|
| 1 | **Citation validity** | Code: every cited id is in the context; every factual sentence has a citation | < 5 ms | Regenerate once, or abstain |
| 2 | **Groundedness** | Split the answer into claims; check each claim against its cited sources with an NLI model or a small LLM judge | 300–700 ms | Remove unsupported sentences if the rest stands, or regenerate once, or abstain |
| 3 | **Policy / safety** | Output classifier (toxicity, disallowed advice categories, brand rules) | 50–100 ms | Block with a neutral message |
| 4 | **PII leak** | PII detection on the output: any PII that isn't in the user's input and isn't from an entitled field | 20–50 ms | Redact, or abstain |
| 5 | **Detokenize** | Replace tokens with real values the user is entitled to see | < 5 ms | — |

Checks 2–4 can run in parallel to save time.

### Why check before detokenizing

The answer is checked while PII is still tokenized:

- Raw PII never passes through extra services (judge models, classifiers, logs).
- The PII-leak check can tell values the user supplied from values that arrived from context.

### Groundedness check in practice

```python
def grounded(answer: Answer, sources: dict[str, str]) -> GroundingResult:
    claims = split_into_claims(answer.text)                  # sentence split is a good start
    results = []
    for claim in claims:
        cited = [sources[i] for i in claim.citations]
        verdict = nli_or_judge(premise="\n".join(cited), hypothesis=claim.text)  # entailed | neutral | contradicted
        results.append((claim, verdict))
    unsupported = [c for c, v in results if v != "entailed"]
    return GroundingResult(ok=not unsupported, unsupported=unsupported)
```

- Calibrate the judge against human labels before trusting it (see [Offline evaluation](../05-observability-and-evaluation/offline-evaluation.md)).
- Batch all claims into one judge call to stay inside the budget.

### Failure policy

```
fail on check 1 or 2
  ├─ budget left ≥ generation p50 → regenerate once, with feedback ("sentence 3 is not supported by its sources")
  └─ else                          → abstain with a helpful message
fail on check 3 → block
fail on check 4 → redact if the rest of the answer stands; otherwise abstain
```

Never "return anyway". A failed answer is a wrong answer under the [SLO definition](../00-foundations/slos-and-accuracy.md).

### Route-specific rules

| Route | Checks |
|---|---|
| `rag` | All |
| `structured` | Citation = the executed query; groundedness against the result table; policy; PII |
| `chitchat` | Policy and PII only (no sources to ground against). Must not contain factual claims about company data |

### Streaming

These checks need the complete answer, so accuracy-first serving buffers it. See [ADR 0007](../adr/0007-buffer-answers-before-output-check.md) for the trade-off and the sentence-level alternative.

## Pitfalls

- **Detokenizing before checking.** Raw PII flows through more systems than needed.
- **Running only a toxicity filter** and calling it an output guardrail. Groundedness is the check that protects accuracy.
- **Unlimited regeneration loops.** Allow one retry, then abstain.
- **An uncalibrated judge** that approves everything.
- **Passing failures through** with a disclaimer.

## Checklist

- [ ] Citation validity is checked in code on every answer.
- [ ] Groundedness is checked per claim against cited sources.
- [ ] Policy and PII-leak checks run on tokenized text.
- [ ] Detokenization is the last step and checks entitlement.
- [ ] Failure policy: one regeneration at most, then abstain.
- [ ] Fail rates per check are monitored.

## Related

- [Answer generation](answer-generation.md)
- [PII handling](pii-handling.md)
- [Input guardrails](input-guardrails.md)
- [Online evaluation](../05-observability-and-evaluation/online-evaluation.md)
- [ADR 0007 — Buffer answers before output check](../adr/0007-buffer-answers-before-output-check.md)
