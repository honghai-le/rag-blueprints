# Data organization

> **TL;DR** — Organize knowledge as tenant → source system → object type → CKO → chunk. Store originals, CKOs and the search index separately: the index is a rebuildable projection. Use **one logical index per embedding model version**, shared across sources and partitioned physically by tenant. Keep aggregation-style data in SQL, not in vectors.

## Why it matters

Two common mistakes cost months to undo:

- **One index per source** (`sharepoint_index`, `fileshare_index`). Questions that span sources ("What discount does the Globex contract promise, and what does the current price list allow?") then need N searches and a merge step that has no comparable scores.
- **Everything in one undifferentiated vector index.** No partitioning, metadata only inside chunk text, and no way to filter or rebuild one tenant.

## The practice

### Logical hierarchy

```
tenant
└── source system      (sharepoint, file share, s3, confluence, ...; later SaaS: salesforce, workday)
    └── object type    (policy_document, price_list, report, faq, ...; later: opportunity, worker)
        └── CKO        (one file; one record once SaaS sources exist)
            └── chunk  (retrieval unit)
```

Every level is a **metadata field** on the chunk, not a separate index.

### Four stores, four jobs

| Store | Holds | Source of truth? | Example tech |
|---|---|---|---|
| **Raw blob store** | Original bytes, every version | Yes, for originals | Object storage |
| **CKO store** | Normalized CKOs + version history | **Yes, inside the system** | Postgres, document DB |
| **Search index** | Chunks, vectors, BM25 terms, filterable metadata | No: a projection | See [Index design](index-design.md) |
| **Structured store** | Large tables from files (and later, SaaS records) for aggregation and exact lookups | Mirrors the file or source | SQL warehouse |

Because the index is a projection of the CKO store, you can rebuild it for a new embedding model, a new chunker or a new engine without touching the sources.

The search index has a **staging** twin: same engine, same embedding model, queried only by the review UI. New and changed versions wait there until a reviewer approves them, so serving can never see unreviewed content. See [Review and publish](review-and-publish.md).

### Where one file lands

One workbook, `Price list 2026.xlsx`, uploaded to SharePoint by the sales team:

```mermaid
flowchart LR
  F(["Price list 2026.xlsx in SharePoint"]) --> CON[Connector]
  CON --> RAW[("Raw blob store: original bytes, every version")]
  CON --> PIPE["Ingestion: parse, extract, chunk, embed"]
  PIPE --> CKO[("CKO store: one CKO per file, with history")]
  PIPE --> SQL[("Structured store: 1,200 price rows")]
  PIPE --> STG[("Staging index: waits for review")]
  STG --> REV{Reviewer approves?}
  REV -- yes --> LIVE[("Live search index")]
  REV -- no --> OWN[Back to the owner]
  CKO -. rebuild for a new model .-> LIVE
  Q([User question]) --> RT{Router}
  RT -- find a passage --> LIVE
  RT -- count, sum, rank --> SQL
```

### Follow one file, step by step

The same file, from the moment it changes to the moment it answers questions. In the viewer, press **▶ Play** to watch it one step at a time.

```mermaid
sequenceDiagram
  participant ING as Ingestion
  participant RAW as Raw blob store
  participant CKO as CKO store
  participant SQL as Structured store
  participant IDX as Search index
  actor REV as Reviewer
  actor U as User
  ING->>ING: Connector sees Price list 2026.xlsx changed in SharePoint (version 3)
  ING->>RAW: Store the original bytes with their sha256, write-once
  ING->>ING: Parse 3 sheets: Prices (1,200 rows), Discounts (8 rows), Old (hidden, skipped)
  ING->>CKO: Save CKO version 3 with title, fields, ACL and content manifest
  ING->>SQL: Load the 1,200 price rows into price_list_2026
  ING->>IDX: Write 3 chunks to staging: table profile, Discounts table, chart
  Note over ING,IDX: Every chunk carries tenant, collection, ACL, object type and CKO version as metadata
  IDX->>REV: Review task: the original next to the extracted chunks
  REV->>IDX: Approve version 3, copy it to the live index, retire version 2
  U->>IDX: What discount applies above 500 units? (filtered by tenant and ACL)
  IDX-->>U: Discounts table chunk, cited as Discounts B2:D9
  U->>SQL: How many products cost over 2,000,000 VND? (the router picks SQL)
  SQL-->>U: 137 products
  CKO->>IDX: Months later, a new embedding model: rebuild the index from CKOs, no source calls
```

### Physical layout of the index

| Option | Pros | Cons | Use when |
|---|---|---|---|
| One index for everything + `tenant_id` filter | Simple, efficient for many small tenants | Noisy neighbors; filtered search on huge shared graphs | Many small tenants |
| One index (collection/shard) per tenant | Isolation, easy per-tenant delete and rebuild | Overhead per index | Few, large tenants |
| **Hybrid: dedicated for large tenants, shared for small** | Best of both | Routing logic | **Default recommendation** |
| One index per source system | — | Breaks cross-source retrieval and score comparison | **Avoid** |

Always: **one index per embedding model version.** Vectors from different models can't be compared.

With the hybrid layout, a query reaches its index like this:

```mermaid
flowchart LR
  A([Query from acme, a large tenant]) --> R{Tenant router}
  B([Query from a small tenant]) --> R
  R -- acme --> AA{{"alias kb_current_acme"}} --> PA[("kb_tenant-acme_modelx_v7: acme only")]
  R -- small tenants --> AS{{"alias kb_current_shared"}} --> PS[("kb_shared_modelx_v7: hard tenant_id filter")]
  AS -. after a reindex, the alias flips .-> PS8[("kb_shared_modelx_v8")]
```

Name indexes clearly and serve them through aliases:

```
physical:  kb_shared_modelx_v7, kb_tenant-acme_modelx_v7
alias:     kb_current_shared → kb_shared_modelx_v7
```

### Which metadata becomes filterable

Each indexed field costs memory and write time. Index the fields used in filters and keep the rest in the CKO store:

| Always | Often | Rarely |
|---|---|---|
| `tenant_id`, `acl.allow`, `acl.deny`, `deleted`, `effective_from`, `valid_until`, `object_type`, `source_system` | `language`, `sensitivity`, region, department, product line, document category | Free-text fields, long lists, high-cardinality values nobody filters on |

### Route structured questions away from vectors

Vector search finds *passages*. It cannot count, sum or rank records.

| Question | Correct store |
|---|---|
| "What does our leave policy say about carry-over?" | Search index |
| "What discount applies to orders above 500 units?" | Search index (the Discounts table chunk) |
| "How many products cost over 2,000,000 VND?" | **Structured store** via text-to-SQL |
| "Which 5 regions had the highest Q3 revenue?" | **Structured store** |

Large tables live in both: as a table profile chunk in the index (so retrieval finds the table) and as rows in the structured store (for aggregation). See [Spreadsheets (XLSX)](spreadsheets.md). SaaS records would work the same way when they are added. The [router](../02-serving/routing.md) picks the path.

## Pitfalls

- **Index per source.** It breaks cross-source questions.
- **Metadata only in chunk text.** It can't be filtered or trusted.
- **Indexing every field as filterable.** Memory grows and writes slow down for no benefit.
- **Asking vector search to aggregate.** It returns five plausible records and the LLM "counts" them.
- **No aliases.** Every reindex then needs a code deploy.

## Checklist

- [ ] Raw, CKO, index and structured stores are separate, and the index can be rebuilt from the CKO store.
- [ ] One index per embedding model version, served through an alias.
- [ ] Large tenants are partitioned, small tenants share an index with a hard `tenant_id` filter.
- [ ] The filterable-field list is written down and kept small.
- [ ] Aggregation questions are routed to a structured store.

## Related

- [Canonical Knowledge Object](../00-foundations/canonical-knowledge-object.md)
- [Index design](index-design.md)
- [Scaling](scaling.md)
- [Routing](../02-serving/routing.md)
