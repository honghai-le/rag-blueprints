# Review and publish

> **TL;DR** — New and changed content goes to a **staging index** first. A steward of the collection checks the extracted chunks next to the original file, corrects or approves them, and only then are they copied to the live index. How closely they check depends on risk: model-extracted content is checked block by block, while a clean native parse gets a quick look. Updates show only what changed. Deletions, permission changes and expiry skip review and apply at once. Corrections are stored in the CKO store, so a rebuild never loses them.

## Why it matters

Every check in the ingestion pipeline is automatic: parse confidence, OCR cross-checks, stage contracts. They catch broken files. They can't catch a well-formed file that was read wrong: a table where two columns swapped, a stamp read as a number, a draft sheet that shouldn't be published.

Many teams already put a person in front of the knowledge base. Knowledge-base tools such as Dify have the step built in: upload, preview the chunks, confirm. This practice makes that step a designed stage, with a place to keep unapproved content, a clear rule for what to check, an owner and an SLA.

It also makes [LLM-assisted extraction](llm-assisted-extraction.md) safe. A frontier model can read files nothing else can, because a person checks its output before anyone can retrieve it.

## The practice

### 1. Keep unreviewed content in a separate staging index

| | Staging index | Live index |
|---|---|---|
| Holds | New and changed versions waiting for review | Approved versions only |
| Queried by | The review screen only | Serving |
| Engine and embedding model | Same as live | — |
| Example name | `kb_staging_modelx_v7` | `kb_shared_modelx_v7` |

Why not one index with a `review_status` filter? Serving already applies several hard filters (tenant, ACL, deleted, validity; [ADR 0002](../adr/0002-filter-then-hybrid-search.md)). One more filter is one more thing a single bug or a new query path can forget, and the result would be unreviewed content in an answer. With a separate index, serving has no route to unapproved content at all.

Staging uses the same embedding model version as live, so publishing copies the vectors instead of computing them again. Reviewers see only staging content from the collections they steward. The review screen applies ACLs like any other reader.

### 2. The flow

```mermaid
flowchart LR
  CH([File added or changed]) --> ING[Ingestion]
  ING --> KIND{What changed?}
  KIND -- content --> STG[(Staging index)]
  KIND -- "ACL, validity, deletion, metadata" --> NOW["Apply to the live index now"]
  STG --> Q[["Review queue for the collection's stewards"]]
  Q --> REV{Reviewer}
  REV -- approve --> PUB["Publish: copy to live, retire the old version"]
  REV -- correct --> FIX["Save the correction in the CKO store"] --> STG
  REV -- reject --> OWN["Back to the owner with a reason"]
  PUB --> LIVE[(Live index)]
  NOW --> LIVE
  PUB -. invalidate .-> CACHE[(Caches)]
```

### 3. Review depth follows risk

Every content change is reviewed. What changes is how closely:

| Content | What the reviewer checks |
|---|---|
| From [LLM-assisted extraction](llm-assisted-extraction.md) | Every block against the original page, highlighted values first |
| Figures with `approximate` values, low-confidence pages | Each highlighted item |
| Any file in a high-risk collection (HR policy, pricing, legal) | The whole file |
| Native parse, high confidence, normal collection | A quick look: content manifest, table profiles, a skim of the chunks. One click to approve |
| A content change to an approved file | Only the changed chunks, as a diff against the live version |
| First load of a collection (thousands of files) | A sample (for example 50 files per collection), plus every model-extracted and low-confidence item. The steward approves the rest as a batch |
| Metadata-only change (`meta_hash` only) | Nothing. Applies at once |
| ACL change, deletion, end of validity | Nothing. Applies at once |

Permission changes and deletions never wait for a person. A document that should no longer be visible must stop being served now, not after review. They also apply to any version waiting in staging. See [Deletion propagation](../04-knowledge-refresh/deletion-propagation.md).

### 4. The review screen

- **Side by side:** the original page, sheet or slide next to its extracted chunks, with the chunk's position (page, cell range, figure) linked to the place in the original.
- **Highlights:** model-extracted values, numbers that failed the OCR cross-check, `approximate` values, `[unreadable]` marks.
- **The content manifest:** what was skipped (hidden sheets, comments, decorative images) and what became a child item. The reviewer can see what is *not* going in.
- **A test box:** ask a question against this version in staging and see which chunks come back.
- **For updates:** a diff of changed chunks only.

### 5. Reviewer actions

| Action | Effect |
|---|---|
| **Approve** | Publish this version |
| **Correct** | Edit a value or a block. The chunk is re-embedded in staging and the correction is saved |
| **Exclude a part** | Drop a page, sheet or figure from this version (for example a draft sheet), with a reason |
| **Re-extract** | Send a part to the next tier, such as LLM-assisted extraction, and review again |
| **Reject** | Nothing is published. The owner gets the reason ("scan unreadable, upload the original") |

### 6. Publish atomically

Approval runs the same write-new-then-delete-old step as an [incremental update](../04-knowledge-refresh/incremental-updates.md), from staging into live:

```python
def publish(cko_id, version, reviewer):
    chunks = staging.chunks_of(cko_id, version)
    live.upsert(chunks)                    # 1. vectors copied, not re-embedded
    old_ids = live.chunk_ids_of(cko_id) - {c.chunk_id for c in chunks}
    live.delete(old_ids)                   # 2. then retire the old version
    cko_store.mark_published(cko_id, version, reviewer, at=now())
    staging.delete_version(cko_id, version)
    invalidate_caches(cko_id)              # 3. after the live write commits
```

The CKO store keeps both the latest ingested version and the **published** version. A rebuild of the live index ([Reindexing and migrations](../04-knowledge-refresh/reindexing-and-migrations.md)) uses the published version and its corrections, never an unreviewed one.

### 7. While a change waits, the old version keeps serving

```mermaid
sequenceDiagram
  participant ING as Ingestion
  participant STG as Staging index
  actor REV as Steward
  participant LIVE as Live index
  actor U as User
  ING->>STG: Price list v4 extracted: 2 chunks changed, a new sheet Draft 2027
  U->>LIVE: What is the price of SKU-1042?
  LIVE-->>U: Answer from v3, still approved and serving
  STG->>REV: Review task: diff of v3 and v4
  REV->>STG: Exclude sheet Draft 2027, reason: not final
  REV->>LIVE: Approve v4: write v4 chunks, then delete v3 chunks
  U->>LIVE: What is the price of SKU-1042?
  LIVE-->>U: Answer from v4, cited as Prices row 1043
  ING->>LIVE: Later: the owner removes access for one group. The ACL applies at once, no review
```

- **Time in review counts as freshness lag** for content changes. Track the age of the oldest waiting item per collection against its [freshness policy](../04-knowledge-refresh/freshness-policy.md).
- **Urgent changes:** the owner can mark a change urgent (a wrong price), which uses a shorter SLA.
- **Withdraw:** if the live version is wrong and harmful, the owner withdraws it. That is a validity change, so it applies at once, and the new version follows after review.

### 8. Owners, SLAs and the queue

- Reviewers are the collection's **steward group** from the ownership catalog ([Data ownership and isolation](../00-foundations/data-ownership-and-isolation.md)), not one central team that doesn't know the content.
- Set an SLA per collection (for example 2 business days, 4 hours for urgent) with a backup reviewer.
- Alert on queue age and on items past their SLA. A review queue without an owner becomes a second quarantine.

### 9. Corrections are data

- **Store corrections in the CKO store**, keyed by the part's content hash, never only in the index. A correction made only in the index is lost at the next rebuild.
- **Carry corrections forward.** When a later version contains the same part unchanged, re-apply the correction and show it to the reviewer as carried over.
- **Learn from them.** Each correction is a labeled example of what the parser or model got wrong. Track the edit rate per parser, model and prompt version, and add the hardest cases to the [golden dataset](../05-observability-and-evaluation/golden-dataset.md).

### 10. Audit

Who approved, corrected, excluded or rejected which version, and when, is kept with the CKO history. An answer's trace points to the published version it used, so every answer can be traced to the person who approved its source ([Versioning and lineage](../00-foundations/versioning-and-lineage.md)).

## Pitfalls

- **A `review_status` filter on the live index.** One missed filter publishes unreviewed content.
- **Reviewing everything with the same depth.** The queue grows, and reviewers start approving without looking.
- **Holding deletions or permission changes for review.** Content that must disappear keeps being served.
- **Review without the original side by side.** Reviewers can only judge whether the text reads well, not whether it is right.
- **Corrections saved only in the index.** The next rebuild throws them away.
- **No SLA or owner.** Changes wait for weeks while the old version keeps serving.

## Checklist

- [ ] Unreviewed content lives in a staging index that serving can't query.
- [ ] Review depth is set by risk, and updates are reviewed as diffs.
- [ ] ACL changes, deletions and expiry bypass review and apply at once.
- [ ] The review screen shows the original, highlights, the content manifest and a test box.
- [ ] Publishing is write-new-then-delete-old, followed by cache invalidation.
- [ ] Rebuilds use the published version and its corrections.
- [ ] Every collection has a steward group, an SLA and a queue-age alert.
- [ ] Corrections are stored in the CKO store, carried forward and counted.

## Related

- [LLM-assisted extraction](llm-assisted-extraction.md)
- [Data organization](data-organization.md)
- [Parse confidence](parse-confidence.md)
- [Incremental updates](../04-knowledge-refresh/incremental-updates.md)
- [Data ownership and isolation](../00-foundations/data-ownership-and-isolation.md)
- [ADR 0011 — LLM-assisted extraction with human review](../adr/0011-llm-extraction-with-human-review.md)
