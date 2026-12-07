# Freshness policy

> **TL;DR** — Write freshness rules as configuration, per source and object type: maximum staleness, what to do when it's exceeded (exclude, caveat or allow), reconciliation interval, content review period, and an owner. The refresh flow uses the policy to schedule work. The serving flow uses it to decide whether evidence can be used.

## Why it matters

"Is the knowledge base still good?" has no single answer. A Workday worker record that is two days old can be badly wrong (the person changed teams). A two-day-old engineering wiki page is fine. Without explicit per-source rules, teams either refresh everything constantly (expensive) or apply one rule that's too loose for some sources and too strict for others.

## The practice

### Policy as config

```yaml
# freshness-policies.yaml — versioned, reviewed like code
freshness_policies:
  - match: {source: workday, object_type: worker}
    max_staleness: 24h          # now - last_verified_at
    on_stale: exclude           # exclude | caveat | allow
    reconcile_every: 12h
    owner: hr-data-team

  - match: {source: salesforce, object_type: opportunity}
    max_staleness: 1h
    on_stale: caveat            # answer, but state "as of <time>"
    reconcile_every: 6h
    owner: sales-ops

  - match: {object_type: policy_document}
    max_staleness: 7d
    on_stale: caveat
    enforce_validity: true      # effective_from / valid_until always enforced
    review_after: 365d          # content staleness: notify owner if not reviewed in a year
    owner: hr-policy-team

  - match: {source: confluence}
    max_staleness: 7d
    on_stale: caveat
    review_after: 730d
    owner: knowledge-mgmt

  - match: {default: true}      # fallback for anything unmatched
    max_staleness: 7d
    on_stale: caveat
    reconcile_every: 24h
    owner: rag-platform-team
```

Rules are matched most-specific first. Every CKO resolves to exactly one policy.

### Actions when stale

| `on_stale` | Behavior at serving | Use for |
|---|---|---|
| `exclude` | Drop the chunk from evidence. If nothing is left, the gate abstains with "this information is being refreshed" | Fast-changing, high-impact data (HR records, permissions-sensitive data) |
| `caveat` | Use it, and the answer states "as of {last_verified_at}" | Moderately changing data (CRM, policies) |
| `allow` | Use as normal | Slow-changing reference content |

### Content staleness

Sync freshness doesn't tell you whether the *source* is outdated. Add signals for content owners:

- **`review_after`**: when a document passes its review date, notify the owner. Optionally demote it in ranking.
- **`superseded_by`**: when a newer version of the same document appears (same series, title or policy number), link the old version to the new one. Retrieval prefers the current version and excludes superseded ones by default.
- **Conflict reports**: when generation finds conflicting sources ([Answer generation](../02-serving/answer-generation.md)), log the pair for the content owners.

### Policy drives the schedule

- `reconcile_every` must be shorter than `max_staleness`. Otherwise items go stale by design.
- The refresh scheduler reads the policy file. No separate cron configuration that can drift from it.
- Each policy has an **owner** who receives its alerts (sync failures, drift, review-overdue counts).

## Pitfalls

- **One global staleness rule.**
- **`reconcile_every` ≥ `max_staleness`**, so data is stale on every cycle.
- **No default policy**, so new sources get no freshness handling at all.
- **Confusing "modified recently" with "correct".** An unreviewed page modified for formatting is still content-stale.
- **Policies without owners**, so alerts go nowhere.

## Checklist

- [ ] A versioned policy file covers every source, with a default.
- [ ] Each policy has `max_staleness`, `on_stale`, `reconcile_every` and an owner.
- [ ] `reconcile_every < max_staleness` is validated in CI.
- [ ] `review_after` and `superseded_by` are populated for policy-like content.
- [ ] The scheduler reads its schedule from the policy file.

## Related

- [Serving-time freshness check](serving-time-freshness-check.md)
- [Change detection](change-detection.md)
- [Sufficiency gate](../02-serving/sufficiency-gate.md)
- [Metrics and alerting](../05-observability-and-evaluation/metrics-and-alerting.md)
