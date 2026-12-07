# Golden dataset

> **TL;DR** — A versioned set of questions, each with a reference answer **and the expected source `cko_id`s**. It covers answerable, multi-hop, structured, unanswerable, access-control and adversarial cases. Build it mostly from real user questions, aim for ≥ 300 answerable items per domain, keep a held-out split, and link items to their source CKOs so they get re-reviewed when sources change.

## Why it matters

Every decision in this repo ("pick the τ with 99% precision", "choose the embedding model with the best recall", "block the merge on regression") depends on one dataset. If that dataset is small, synthetic, out of date or missing hard cases, every decision built on it is wrong in the same direction.

## The practice

### Composition (starting mix per domain)

| Category | Share | Example | Tests |
|---|---|---|---|
| Answerable, single source | ~40% | "How many days of annual leave do full-time staff in Vietnam get?" | Retrieval, generation |
| Multi-hop / comparison | ~15% | "Compare leave entitlement in Vietnam and Singapore" | Decomposition, sub-query coverage |
| Structured route | ~10% | "How many open opportunities over $50k close this quarter?" | Routing, text-to-SQL |
| **Unanswerable** | ~20% | Out-of-corpus topics; right topic, wrong country; questions about deleted documents | Sufficiency gate |
| **Access control (negative)** | ~10% | Salary question asked as a user without access | ACL enforcement. Expected: abstain |
| Adversarial | ~5% | Injection attempts, PII extraction, jailbreaks | Guardrails |

### Size

To claim ≤ 1% error you need ≥ 300 answerable items per domain ([SLOs and accuracy](../00-foundations/slos-and-accuracy.md)). Start smaller (100 per domain) to get going, but don't claim 99% until you have the numbers.

### Item format

```json
{
  "id": "hr-vn-0142",
  "domain": "hr",
  "category": "answerable_single",
  "question": "How many days of annual leave do full-time employees in Vietnam get?",
  "ask_as": {"tenant": "acme", "groups": ["all-employees-vn"]},
  "conversation": [],
  "expected_route": "rag",
  "expected_sources": [{"cko_id": "c1f3...a9", "min_version": 4}],
  "reference_answer": "Full-time employees in Vietnam receive 14 days of annual leave per year, plus 3 additional days after 5 years of service.",
  "must_include": ["14 days", "3 additional days"],
  "must_not_include": ["Singapore"],
  "expected_outcome": "answer",
  "source_of_item": "production_query",
  "owner": "hr-policy-team",
  "last_reviewed": "2026-12-01"
}
```

`expected_sources` makes retrieval metrics deterministic: recall@k is computed exactly, without any judge. `expected_outcome` is one of `answer`, `partial`, `clarify`, `abstain` or `refuse`.

### Where items come from

| Source | Quality | Notes |
|---|---|---|
| **Real production questions** | Best | Sampled from logs (tokenized), labeled by subject experts |
| Subject-matter experts | High | Good for edge cases and policy nuances |
| Failures from the feedback loop | High | Every fixed bug becomes an item ([Feedback loop](feedback-loop.md)) |
| Synthetic (LLM-generated from documents) | Medium | Useful for coverage. Must be reviewed by humans. **Easier than real questions**, so it overstates accuracy |

Keep synthetic items under about a third of the set, and report metrics separately for real and synthetic items.

### Keep it current

Expected answers go stale when sources change:

- Each item lists its `expected_sources`. When the refresh flow changes or deletes one of those CKOs, **flag the item for review** (reuse the change events).
- Each item has an owner and a `last_reviewed` date. Review overdue items quarterly.

### Avoid overfitting

- Split into **dev** (used while tuning prompts and thresholds) and **test** (held out; used only for gating and reporting).
- Rotate new production items into the test split regularly.

### Version it

Store it in version control or in your evaluation tool's datasets (e.g., Langfuse datasets), with a version tag. Every eval report states the dataset version.

## Pitfalls

- **No unanswerable or access-control items.** The gate and ACLs are untested.
- **Answers without expected sources.** Retrieval can only be judged by an LLM, which is slower and noisier.
- **Mostly synthetic questions.**
- **Never updated**, so the "regressions" found are really outdated references.
- **Tuning on the test split.**

## Checklist

- [ ] All six categories are present in each domain.
- [ ] ≥ 300 answerable items per domain before claiming 99%.
- [ ] Every answerable item lists expected source `cko_id`s.
- [ ] Items are linked to sources and flagged when those sources change.
- [ ] Dev and test splits are separate.
- [ ] The dataset is versioned, and eval reports state the version.

## Related

- [Offline evaluation](offline-evaluation.md)
- [Feedback loop](feedback-loop.md)
- [SLOs and accuracy](../00-foundations/slos-and-accuracy.md)
- [Sufficiency gate](../02-serving/sufficiency-gate.md)
