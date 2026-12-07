# Reranking

> **TL;DR** — Score the 50–100 retrieved candidates with a cross-encoder, which reads the query and each chunk together, and keep the top 5–8. **Calibrate** the scores into probabilities on your golden set, because the sufficiency gate depends on them. Reranking is usually the biggest precision gain per millisecond in the pipeline.

## Why it matters

Retrieval is tuned for recall, so its top results are noisy. A bi-encoder (embedding) compares two vectors computed separately and can't see how the query's words interact with the chunk's. A cross-encoder reads both together and catches things embeddings miss:

| Query | Chunk | Embedding similarity | Cross-encoder |
|---|---|---|---|
| "Are **contractors** eligible for the bonus?" | "**Employees** are eligible for the annual bonus." | High | Low: different subject |
| "Leave policy **Singapore**" | "[Leave Policy — **Vietnam**] ..." | High | Low: wrong country |

## The practice

### Setup

```
retrieved candidates (50–100 children)
  → cross-encoder scores (query, header + text)
  → calibrated probability per candidate
  → top 5–8 (or a token budget) → expand to parents → sufficiency gate
```

### Model options (examples)

| Type | Examples | Latency for 50 docs | Notes |
|---|---|---|---|
| Hosted rerank API | Commercial rerank endpoints | ~100–300 ms | Simple; check data residency |
| Open-source cross-encoder | bge-reranker family, similar models | ~100–300 ms on GPU | Self-hosted, needs a GPU for budget |
| LLM as reranker | Prompting an LLM to rank | Seconds | Usually too slow for a 10 s budget |

Choose by **nDCG@5 / recall@5 on your golden set**, plus multilingual support if needed.

### Staying inside 300 ms

- Batch all candidates in one request.
- Truncate each input to the model's max length (often 512 tokens). Include the contextual header, because it carries the "which country / which product" signal.
- Run on GPU, with dynamic batching across concurrent requests.
- Set a timeout. On timeout, follow the [latency budget](../00-foundations/latency-budget.md) rule: abstain, or use fused order with a stricter gate.

### Calibrate the scores

Raw reranker scores are not probabilities, and their scale differs between models. The gate needs a number meaning "probability this chunk answers the query":

1. Collect (query, chunk, relevant yes/no) pairs from the golden set, typically a few thousand.
2. Fit a calibration (Platt scaling or isotonic regression) from raw score to probability.
3. Store the calibration with the reranker version. **Recalibrate whenever the reranker changes.**

### Selecting what goes to generation

- Keep candidates above a minimum calibrated score, up to 5–8 chunks or a token budget (e.g., 4–8k tokens after parent expansion).
- Deduplicate by parent before counting.
- Break ties against low `parse_confidence` ([Parse confidence](../01-ingestion/parse-confidence.md)).
- If 5 chunks all come from the same section, consider diversity (e.g., MMR). Measure it first. For accuracy, deduplication usually matters more than diversity.

## Pitfalls

- **Skipping the reranker to save 300 ms**, then losing precision that no prompt can recover.
- **Using raw scores as thresholds.** They break silently when the model changes.
- **Sending 20+ chunks to the LLM** "to be safe". It adds latency, and relevant facts get lost in the noise.
- **Reranking parents instead of children.** Long inputs get truncated and lose the matching part.

## Checklist

- [ ] A cross-encoder reranks 50–100 candidates within budget.
- [ ] Scores are calibrated on golden-set pairs, and calibration is versioned with the model.
- [ ] Top 5–8 chunks (or a token budget) go forward, deduplicated by parent.
- [ ] nDCG@5 and recall@5 are tracked in every eval run.
- [ ] Rerank timeout behavior is defined.

## Related

- [Retrieval](retrieval.md)
- [Sufficiency gate](sufficiency-gate.md)
- [Chunking strategy](../01-ingestion/chunking-strategy.md)
- [Offline evaluation](../05-observability-and-evaluation/offline-evaluation.md)
