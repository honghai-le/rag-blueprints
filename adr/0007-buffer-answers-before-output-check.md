# 0007 — Buffer answers before the output check

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Streaming tokens to the user as they are generated gives a fast time-to-first-token (TTFT), and that feels responsive. But the output guardrail (citation validity, groundedness, policy, PII leak) needs the complete answer. Once tokens have been shown, an unsupported claim or a leaked value can't be taken back.

The SLO puts accuracy first, with a 10 s p95 end-to-end budget that already includes about 800 ms for output checks.

## Decision

- Generate the full answer, run the output guardrail, then return the checked answer.
- Show **progress indicators** while waiting ("Searching policies…", "Checking sources…") so the wait feels shorter.
- Optionally show the **sources** as soon as the gate passes, before the answer text. They are already permission-checked.

## Consequences

**Positive**

- No unchecked text ever reaches the user.
- Simple implementation: one check on one complete answer.
- Regeneration on guardrail failure is invisible to the user.

**Negative**

- TTFT equals the full latency (~5–8 s typical), instead of ~2–3 s with streaming.
- Long answers feel slower.

## Alternatives considered

| Option | Why not (for now) |
|---|---|
| Raw token streaming | Unchecked output reaches users; contradicts accuracy-first |
| **Sentence-level streaming**: generate, check each sentence (citation + groundedness), then release it | Better TTFT, but more complex. A later sentence may contradict an earlier one, and per-sentence checks add latency. **Revisit** if user research shows TTFT matters more than this design assumes |
| Stream, then retract on failure | Users have already read the content; retraction erodes trust |

## Related

- [Output guardrails](../02-serving/output-guardrails.md)
- [Latency budget](../00-foundations/latency-budget.md)
- [Answer generation](../02-serving/answer-generation.md)
