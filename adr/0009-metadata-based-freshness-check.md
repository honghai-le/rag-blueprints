# 0009 — Metadata-based freshness check at serving time

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Requirement: every time the serving flow runs, it should check whether the knowledge it uses is still good. Checking by calling the source system (Salesforce, Workday, SharePoint) for each retrieved item would add 0.5–3 s per call, use up API rate limits, make serving depend on source availability, and require per-user delegated credentials.

## Decision

- The refresh flow (events + scheduled reconciliation) maintains `last_verified_at`, `deleted`, validity dates and `superseded_by` on every CKO and chunk, and publishes a **health record per source**.
- Serving checks freshness from **metadata only**:
  1. Hard filters in retrieval exclude deleted, not-yet-effective, expired and superseded content.
  2. After reranking, each top chunk's staleness (`now − last_verified_at`) is compared with its [freshness policy](../04-knowledge-refresh/freshness-policy.md): exclude, caveat or allow.
  3. If a source's sync is broken beyond its `max_staleness`, all of its content is treated as stale (circuit breaker).
  4. Every stale hit triggers a priority refresh of that CKO.
- Questions that need **live** values go to the structured route as an explicit tool call.

## Consequences

**Positive**

- Freshness checks cost milliseconds.
- Serving stays up when a source is down, and degrades by policy.
- Frequently used content heals itself through stale-hit refreshes.

**Negative**

- Freshness is bounded by the refresh flow's speed and correctness. The refresh flow needs its own SLOs, drift alerts and deletion canaries.
- Requires accurate `last_verified_at` maintenance, including for unchanged items.

## Alternatives considered

| Option | Why not |
|---|---|
| Live source check per request | Latency, rate limits, availability coupling, credentials |
| No serving-time check (trust the index) | A broken sync would serve silently aging data |
| Short TTL-based re-ingestion only | Expensive; still no signal at serving time |

## Related

- [Serving-time freshness check](../04-knowledge-refresh/serving-time-freshness-check.md)
- [Freshness policy](../04-knowledge-refresh/freshness-policy.md)
- [Change detection](../04-knowledge-refresh/change-detection.md)
