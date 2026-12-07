# PII handling

> **TL;DR** — Detect PII and replace it with **reversible tokens** (`<PERSON_1>`) before anything leaves your trust boundary (external LLM APIs, logs, traces, caches). Inside the boundary, retrieval and filters use the real values, so questions about specific people still work. Detokenize at the very end, and only values the user is entitled to see.

## Why it matters

Irreversible masking at the start of the pipeline breaks the system:

> User: "What is Nguyen Van A's remaining leave balance?"
> Masked: "What is [PERSON]'s remaining leave balance?"
> Retrieval: finds nothing specific → abstain or wrong person.

But sending raw PII to a third-party LLM, writing it into traces or caching it is a compliance problem. Reversible tokenization solves both.

## The practice

### Flow

```mermaid
sequenceDiagram
  participant U as User
  participant P as PII service
  participant V as Token vault
  participant R as Retrieval
  participant L as External LLM
  participant O as Output guardrail
  U->>P: "Leave balance for Nguyen Van A?"
  P->>V: store PERSON_1 = "Nguyen Van A" (request scope)
  P->>R: real value, inside trust boundary
  R-->>P: chunks (contain the real name)
  P->>L: query + chunks with PERSON_1 tokens
  L-->>O: "PERSON_1 has 7 days left [1]"
  O->>V: detokenize entitled values
  O-->>U: "Nguyen Van A has 7 days left [1]"
```

### Steps

1. **Detect.** Combine methods. No single one is enough:
   - NER model for names, organizations, locations
   - Patterns with validators: emails, phone numbers, card numbers (with Luhn check), bank accounts, national ID formats for **every country you operate in**
   - Custom recognizers for internal IDs (employee numbers)
2. **Tokenize** with consistent mapping inside a request: the same value always becomes the same token, in the query *and* in retrieved chunks, so the LLM can connect them.
3. **Store the mapping** in a request- or session-scoped vault (encrypted, short TTL, never logged).
4. **Retrieve with real values** inside the trust boundary (exact-match filters, BM25 on names).
5. **Tokenize retrieved chunks** before they go into an external LLM prompt.
6. **Check the output** on the tokenized text ([Output guardrails](output-guardrails.md)), then **detokenize** only tokens whose values the user is entitled to.

If the LLM is self-hosted inside your trust boundary, step 5 can be skipped for the prompt. Logs, traces and caches still get tokenized text.

### Entitlement when detokenizing

A token can be detokenized if its value:

- came from the user's own input, **or**
- came from a chunk that passed the user's ACL pre-filter, **and** the field is not restricted at field level.

PII about *other* people that shows up in retrieved context (a colleague's phone number inside a meeting note) is the hard case. Field-level ACLs at ingestion ([Access control](../00-foundations/access-control.md)) and the output PII-leak check catch it.

### Where tokenized text is required

| Place | Raw PII allowed? |
|---|---|
| External LLM API | No |
| Traces (e.g., Langfuse) | No. Use the SDK's masking hook or send tokenized text |
| Application logs | No |
| Response and semantic caches | No. And never cache user-specific answers |
| Short-term memory | Tokenized. The vault holds the mapping for the session |
| Retrieval inside the boundary | Yes |

### Tools (examples)

Microsoft Presidio (detection + reversible encryption operators), spaCy or transformer NER models, cloud DLP services. Whatever the tool, add recognizers for your countries' ID formats and your internal identifiers, and measure recall on a labeled set.

## Pitfalls

- **Irreversible masking before retrieval.** Person-specific questions fail.
- **Inconsistent tokens** (`<PERSON_1>` in the query, `<PERSON_3>` in the chunk for the same person). The LLM can't connect them.
- **Regex-only detection.** Names and addresses are missed.
- **Raw prompts in traces.** The most common leak in practice.
- **Detokenizing everything**, including other people's data from retrieved context.

## Checklist

- [ ] Detection combines NER, validated patterns and custom recognizers.
- [ ] Tokens are consistent across query and context in a request.
- [ ] The vault is encrypted, scoped and short-lived.
- [ ] Traces, logs and caches only ever see tokenized text.
- [ ] Detokenization checks entitlement per token.
- [ ] PII detection recall is measured on a labeled set.

## Related

- [Input guardrails](input-guardrails.md)
- [Output guardrails](output-guardrails.md)
- [Access control](../00-foundations/access-control.md)
- [ADR 0006 — Reversible PII tokenization](../adr/0006-reversible-pii-tokenization.md)
