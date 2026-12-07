# 0006 — Reversible PII tokenization

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

PII must not reach third-party LLM APIs, logs, traces or shared caches. The straightforward approach, irreversibly masking PII right after input, breaks person-specific questions ("What is Nguyen Van A's leave balance?"). Retrieval can no longer find the right record, and the answer can't name the person.

## Decision

1. Detect PII with NER, validated patterns and custom recognizers.
2. Replace it with **consistent, reversible tokens** (`<PERSON_1>`) within a request. The mapping is stored in an encrypted, short-lived vault.
3. Inside the trust boundary, **retrieval uses real values**.
4. Retrieved chunks are tokenized with the same mapping before going to an external LLM.
5. Output checks run on tokenized text. **Detokenization is the last step**, and only for values the user is entitled to (from their own input, or from ACL-permitted, non-restricted fields).
6. Logs, traces, caches and session memory only ever store tokenized text.

## Consequences

**Positive**

- Person-specific questions keep working.
- External LLMs, logs and traces never see raw PII.
- Output guardrails can tell user-supplied values from values that leaked in via context.

**Negative**

- Needs a vault with strict lifetime and access control.
- Detection recall must be measured and maintained per country and ID format.
- More moving parts in the request path (~20–50 ms).

## Alternatives considered

| Option | Why not |
|---|---|
| Irreversible masking at input | Breaks retrieval and answers about people |
| No PII handling (trust the LLM provider) | Compliance risk; traces and caches still leak |
| Self-hosted LLM only, no tokenization | Valid where possible, but logs, traces and caches still need tokenization |

## Related

- [PII handling](../02-serving/pii-handling.md)
- [Output guardrails](../02-serving/output-guardrails.md)
- [Access control](../00-foundations/access-control.md)
