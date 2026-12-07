# Contributing

This repo is a learning resource. Every change should make a practice easier to understand and apply.

## Rules

1. **One practice per file.** If a file needs two TL;DRs, split it.
2. **Put it in the right folder.** Numbered folders follow the system's workflows. A practice used by several flows goes in `00-foundations/`.
3. **Link it.** Add every new file to its folder's `README.md` table. Add it to the root `README.md` only if it belongs in the learning path.
4. **Record decisions.** If a doc says "we chose X over Y", write an [ADR](adr/) and link it.
5. **Diagrams are Mermaid**, inline in Markdown, so they render on GitHub and diff in reviews. Use `flowchart` or `sequenceDiagram`: those are the two kinds the viewer draws (see [the supported subset](#diagrams-in-the-viewer)).
6. **Stay tool-agnostic.** Name a tool only as an example ("e.g., Qdrant, OpenSearch"). Explain the principle so it survives a tool change.
7. **Numbers are starting points.** When you give a threshold or size, say how to tune it on real data.
8. **No real customer data, credentials, or personal data** in examples. Use made-up names and IDs.

## Doc template

```markdown
# <Practice name>

> **TL;DR** — One or two sentences a reader can act on.

## Why it matters
The failure this practice prevents. A concrete example beats a definition.

## The practice
What to do, as rules or a short procedure.

## How to implement
Details, config, pseudo-code, tables.

## Pitfalls
Common mistakes and how they show up in production.

## Checklist
- [ ] Verifiable items a reviewer can tick.

## Related
- Links to other docs and ADRs.
```

Sections can be skipped when they add nothing, but keep **TL;DR**, **Checklist** and **Related**.

## ADR template

See [adr/README.md](adr/README.md).

## The interactive viewer

`index.html` at the repo root is generated. Don't edit it by hand.

- `tools/viewer-template.html` is the viewer (layout, styles, scripts).
- `tools/viewer-diagrams.js` is the diagram engine. It parses the Mermaid blocks and lays them out as native SVG in the viewer's own theme, with no Mermaid library.
- `tools/build_viewer.py` reads every `.md` file plus `cko-schema.yaml`, embeds them and the engine into the template and writes `index.html`.
- After adding or changing a doc, run `python tools/build_viewer.py` and commit the regenerated `index.html` with your change. The build warns about any diagram kind the viewer can't draw.
- The sidebar order follows the order of links in each folder's `README.md`, so linking a new doc there (rule 3) also places it in the viewer.
- Open `index.html#/__diagrams` to draw every diagram in both directions and list any that fail to parse or have overlapping boxes or edges through nodes.

### Diagrams in the viewer

The viewer draws a subset of Mermaid. A line it can't read shows the diagram as source with an error, so check new diagrams on the `#/__diagrams` page.

| Kind | Supported |
|---|---|
| `flowchart` / `graph` | Directions `TB`, `TD`, `BT`, `LR`, `RL`. Shapes `[box]`, `(rounded)`, `([stadium])`, `[[subroutine]]`, `[(database)]`, `((circle))`, `{decision}`, `{{hexagon}}`; `[/…/]`, `[\…\]` and `>…]` are drawn as plain boxes. Edges `-->`, `---`, `-.->`, `-.-`, `==>`, `<-->`, with `\|label\|` or `-- label -->`. `A & B --> C`. Nested `subgraph id [Title] … end`, and edges to or from a subgraph. `%%` comments. |
| `sequenceDiagram` | `participant` and `actor`, with `as` aliases. Arrows `->>`, `-->>`, `->`, `-->`, `-x`, `--x`, `-)`, `--)`. Self messages. `Note left of / right of / over A,B`. Blocks `loop`, `alt` / `else`, `opt`, `par` / `and`, `critical` / `option`, `break`. Messages are always numbered, so `autonumber` is optional. |

The viewer colors nodes by shape, so `classDef`, `class`, `style`, `linkStyle`, `click`, `activate` and `deactivate` are skipped. Other diagram kinds (`stateDiagram`, `erDiagram`, `gantt`, …) show as source.

## Code

Runnable code belongs in the future `demo/` directory, not in the doc folders. Short pseudo-code inside docs is fine. Docs tooling lives in `tools/`.
