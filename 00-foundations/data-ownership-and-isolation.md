# Data ownership and isolation

> **TL;DR** — Every collection has an **owning department, a steward and a classification**, recorded in an ownership catalog. No owner means no ingestion. The owner decides who can see the data; the platform enforces it in three rings: inside the system (per-user access), between departments (namespaces, partitions, keys), and at the company boundary (approved providers, self-hosted models for restricted data, tokenized logs). Every retrieval is audited, and leaks are tested for continuously.

## Why it matters

A company-wide RAG assistant pulls HR, finance, legal, sales and engineering content into one index. Without explicit ownership:

- Nobody can say who is allowed to approve access to a collection, so access drifts to "everyone".
- A sensitive document is ingested because it was in a shared drive, not because its owner agreed.
- Data leaves the company through an LLM provider, a tracing tool or a debug log, outside any department's control.
- When something leaks, there is no record of who retrieved what.

[Access control](access-control.md) answers "can this user see this chunk?". This practice answers the questions around it: **who decides**, **how departments stay separated**, and **how data stays inside the company**.

## The practice

### 1. An ownership catalog

Every collection (a coherent set of content from one source, such as "HR policies" or "Sales opportunities EMEA") is registered before ingestion:

```yaml
collections:
  - collection_id: hr-policies
    owner_department: hr
    steward: group:hr-knowledge-stewards     # approves access, reviews quarterly
    classification: internal                 # public | internal | confidential | restricted
    default_audience: [group:all-employees]  # used only when the source has no ACL
    external_llm_allowed: true               # may evidence go to an external provider?
    index_partition: shared                  # shared | dedicated
    retention: { keep_deleted_days: 0, audit_log_days: 400 }

  - collection_id: hr-compensation
    owner_department: hr
    steward: group:hr-comp-stewards
    classification: restricted
    default_audience: []                     # no default: source ACL required
    external_llm_allowed: false              # self-hosted model only
    index_partition: dedicated
    retention: { keep_deleted_days: 0, audit_log_days: 2555 }
```

Rules:

- **No owner, no ingestion.** The pipeline rejects items from unregistered collections. See [Data integrity](../01-ingestion/data-integrity.md).
- Every CKO carries `collection_id` and `owner_department`. See the [CKO schema](cko-schema.yaml).
- The source system's ACL is the primary permission. `default_audience` only applies when a source has no permission model, and is approved by the steward.
- Classification can only be raised automatically (for example, when PII detection finds salary data in an `internal` collection), never lowered without the steward.

### 2. Three rings of isolation

```mermaid
flowchart TB
  subgraph R3["Ring 3: company boundary"]
    subgraph R2["Ring 2: between departments"]
      subgraph R1["Ring 1: inside the system"]
        U["User request"] --> F["Hard pre-filter: tenant + ACL + deleted"]
        F --> C["Caches and memory scoped by ACL fingerprint and user"]
      end
      NS["Department namespaces, dedicated partitions, per-department keys"]
    end
    EXT["Approved providers only, self-hosted model for restricted data, tokenized traces, egress allowlist"]
  end
```

#### Ring 1 — Inside the system: a user only sees what they may see

| Control | Detail |
|---|---|
| ACL synced from the source | Permissions travel with content into every CKO and chunk |
| Default deny | A chunk without a matching principal is invisible |
| Hard pre-filter | Built from the authenticated session, never from the LLM. See [Retrieval](../02-serving/retrieval.md) |
| Scoped caches | Keys include tenant and ACL fingerprint. See [Cache layers](../03-cache-and-memory/cache-layers.md) |
| Per-user memory | Session and long-term memory are never shared between users |
| Output check | Sensitive values in the answer must come from entitled sources. See [Output guardrails](../02-serving/output-guardrails.md) |

#### Ring 2 — Between departments: one department's data stays in its lane

| Control | Detail |
|---|---|
| Department as a namespace | `owner_department` is a filterable field and part of every query's hard filter scope where policy requires it |
| Dedicated partitions | `restricted` collections live in their own index partition or index, so a filter bug can't expose them through a shared index |
| Per-department encryption keys | Restricted collections are encrypted with their department's key (envelope encryption). Revoking the key makes the data unreadable, including backups (**crypto-shredding**) |
| No standing admin access | Platform engineers operate the system without reading content. Break-glass access is time-limited, approved by the steward and logged |
| Tokenized debug views | Traces and dashboards show tokenized PII and chunk IDs, not raw restricted text |

#### Ring 3 — Company boundary: data doesn't leave the company

| Control | Detail |
|---|---|
| Approved providers only | External LLM and embedding providers under contract: no training on your data, limited or zero retention, agreed region |
| **Model choice by evidence sensitivity** | If any retrieved chunk comes from a collection with `external_llm_allowed: false`, generation runs on a **self-hosted model**. The router decides by the evidence, not by the question |
| PII tokenized before any external call | See [PII handling](../02-serving/pii-handling.md) |
| Tokenized traces and logs | Observability tools receive tokenized content. Access to traces is itself permissioned |
| Egress allowlist | The serving and ingestion networks can only reach approved endpoints |

### 3. Audit everything that touches data

- **Retrieval audit log**: for every request, record user, principals, collections touched, `cko_id`s returned to the LLM and `cko_id`s cited. Retained per the collection's `audit_log_days`.
- **Anomaly alerts**: a user retrieving far more restricted documents than their peers, access outside normal hours, or a burst of queries probing one collection.
- **Access reviews**: stewards review who can access their restricted collections every quarter, using the audit log ("who actually retrieved this?") as evidence.
- **Owner reports**: each department sees how its content is used, which questions abstain, and which documents conflict. See [Continuous improvement](../05-observability-and-evaluation/continuous-improvement.md).

### 4. Test for leaks continuously

| Test | How | Expected result |
|---|---|---|
| **Negative access tests** | Golden questions asked as a user who must *not* see the answer. See [Golden dataset](../05-observability-and-evaluation/golden-dataset.md) | Abstention. Anything else is sev-1 |
| **Access canaries** | A synthetic document with a unique marker string in each restricted collection. A scheduled probe queries for it as an unauthorized test user | Never retrieved. A hit pages on-call |
| **Cache isolation test** | Two test users with different access ask the same question | Different cache keys; no shared answer |
| **Revocation test** | Remove a test user from a group, then query | Access lost within the ACL freshness SLA |

The SLO for access violations is **zero**. Any confirmed violation is a sev-1 incident with a post-mortem. See [SLOs and accuracy](slos-and-accuracy.md).

## Pitfalls

- **Ingesting a whole shared drive** because it was easy, without asking the owners.
- **Department filters added by the LLM** from the question ("HR policies") instead of from the session and catalog.
- **One shared index for restricted data**, protected only by a filter. One bug exposes everything.
- **Choosing the LLM provider by question type** rather than by the sensitivity of the retrieved evidence.
- **Raw prompts in traces** sent to a SaaS observability tool.
- **Admins with permanent read access** "for debugging".

## Checklist

- [ ] Every collection is registered with owner, steward, classification and LLM policy.
- [ ] The pipeline rejects items from unregistered collections.
- [ ] Restricted collections use dedicated partitions and per-department keys.
- [ ] Evidence from `external_llm_allowed: false` collections is only sent to self-hosted models.
- [ ] Traces and logs contain tokenized PII only.
- [ ] A retrieval audit log exists, and stewards run quarterly access reviews.
- [ ] Negative access tests and access canaries run on a schedule and page on failure.

## Related

- [Access control](access-control.md)
- [PII handling](../02-serving/pii-handling.md)
- [Canonical Knowledge Object](canonical-knowledge-object.md)
- [Data organization](../01-ingestion/data-organization.md)
- [ADR 0006 — Reversible PII tokenization](../adr/0006-reversible-pii-tokenization.md)
