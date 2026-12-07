# Spreadsheets (XLSX)

> **TL;DR** — A workbook is a grid of typed cells plus objects (charts, images, pivots, comments), not a page of text. Parse it natively at cell level and never convert it to PDF. Classify each sheet (data table, form, report, notes, lookup), find its tables and their real headers, and index the **values people see**, keeping formulas as metadata. Small tables become table chunks. Large numeric tables go to a SQL store behind the structured route. Every chunk cites its sheet and cell range.

## Why it matters

Spreadsheets hold the numbers people ask about most (budgets, price lists, headcount, targets), and they break naive parsers in quiet ways:

| What happens | Result |
|---|---|
| The workbook is converted to PDF first | Wide sheets split across pages. Columns on page 2 lose their headers |
| The parser reads formulas instead of values | `=SUM(B2:B9)` is indexed instead of `1,240` |
| Number formats are dropped | `0.05` instead of `5%`; `46023` instead of `2026-01-01` |
| A merged header ("Q1" over three columns) is read once | Two of the three columns have no header |
| Two header rows ("2026" above "Q1 Q2 Q3 Q4") are read as data | Values are paired with the wrong labels |
| Several tables share one sheet, separated by blank rows | They are read as one table, with mixed columns |
| A hidden sheet holds last year's prices | Old prices are indexed as current |
| The key number lives in a chart on a dashboard sheet | The text has nothing to retrieve |

Each of these produces a confident wrong number. That is the worst failure for a system allowed to be wrong on at most 1% of answered questions.

## The practice

### 1. Parse cells natively

- Read the workbook with a cell-level parser (e.g., openpyxl, or a native OOXML reader). Never convert XLSX to PDF or plain text.
- Convert legacy `.xls` to `.xlsx` (not to PDF), then parse it. See [Format conversion](format-conversion.md).
- An XLSX file is a ZIP of XML parts. Cell libraries usually cover sheets, styles and merged cells, but many skip charts, shapes, SmartArt, pivot caches and threaded comments. Read those parts directly:

| Part (inside the ZIP) | Holds |
|---|---|
| `xl/workbook.xml` | Sheet names, order, visibility (`hidden`, `veryHidden`), date system (1900 or 1904) |
| `xl/worksheets/sheetN.xml` | Cells, formulas with cached values, merged ranges, hidden rows and columns |
| `xl/styles.xml` | Number formats (dates, percentages, currencies) |
| `xl/tables/tableN.xml` | Defined Excel tables: name, range, header row |
| `xl/charts/chartN.xml` | Charts: type, titles, series, references to cells, cached values |
| `xl/drawings/`, `xl/media/` | Images, shapes and text boxes, and the cells they sit over |
| `xl/pivotTables/`, `xl/pivotCache/` | Pivot table layout and its cached data |
| `xl/comments*.xml`, `xl/threadedComments/` | Cell notes and comment threads |
| `xl/embeddings/` | Embedded files (another workbook, a PDF, an OLE object) |
| `xl/externalLinks/` | Links to other workbooks |

### 2. Index the value people see, keep the formula

For each cell, read both:

- The **cached value**, formatted with the cell's number format as the user sees it ("5%", "2026-01-01", "1,240 USD"). This is what gets indexed.
- The **formula**, kept as metadata. It answers "how is the total calculated?" and marks derived columns.

Two traps:

- Files written by scripts and some export tools contain formulas with **no cached values**. Recalculate them in the conversion sandbox (e.g., LibreOffice in headless mode) or quarantine the file. Never index an empty cell where a value should be.
- Dates are stored as serial numbers. Apply the date format and the workbook's date system, or dates come out as numbers, or four years off (the 1904 system).

### 3. Profile each sheet, then choose how to read it

Sheets in one workbook do different jobs. Classify each one from cheap signals: share of numeric cells, header-like first rows, density, merged cells, charts, text length.

| Sheet kind | Looks like | Read it as |
|---|---|---|
| **Data table** | A header row, then many similar rows | Tables (step 4) |
| **Form / key-value** | Labels in one column, values next to them | `Label: value` lines |
| **Report / dashboard** | Summary cells, headings, charts, sparse layout | Key-value blocks plus figures ([Charts, diagrams and images](charts-diagrams-and-images.md)) |
| **Notes** | Long text in a few cells | Paragraphs |
| **Lookup / config** | Short code lists, parameters, helper ranges | Usually skipped by policy; sometimes useful as a glossary |
| **Chart-only** | Nothing but a chart or an image | The figure only |

Record the kind per sheet. A sheet that fits no kind with confidence lowers the [parse confidence](parse-confidence.md).

### 4. Find tables and their real headers

1. **Use explicit structure first.** Defined Excel tables and named ranges say exactly where a table is and which row is the header.
2. **Otherwise, detect blocks.** Non-empty regions separated by fully empty rows or columns are candidate tables. Side-by-side tables are separate blocks.
3. **Detect header rows.** Text above numbers, bold or filled cells, borders. One to three header rows are common.
4. **Unmerge.** Copy a merged cell's value into every cell it spans, so each column gets its header.
5. **Flatten multi-row headers.** `2026` above `Q1` becomes `2026 › Q1`.
6. **Mark totals.** A row labeled "Total" or computed with `SUM` is a total, not one more data row.

### 5. Decide where each table goes

| Table | Destination | Why |
|---|---|---|
| Small (fits one chunk, roughly ≤ 50 rows) | One **table chunk**: caption, header and rows in Markdown | A whole table answers lookups ("What is the Q3 target for Sales?") |
| Medium | **Row groups**, header repeated in each chunk | Never split mid-row; every chunk stands alone |
| Large or numeric (transactions, logs, exports) | Rows go to a **SQL store**; one **table profile** chunk goes to the index | Sums, filters and rankings need a query, not retrieval. See [Routing](../02-serving/routing.md) |

A small table chunk:

```
[Budget 2026.xlsx > Sheet "Opex by quarter" > Table "Opex" (B3:F6)]
| Cost center | 2026 › Q1 | 2026 › Q2 | 2026 › Q3 | 2026 › Q4 |
|---|---|---|---|---|
| Engineering | 1,200,000 USD | 1,250,000 USD | 1,250,000 USD | 1,300,000 USD |
| Sales | 640,000 USD | 660,000 USD | 700,000 USD | 720,000 USD |
| Total | 1,840,000 USD | 1,910,000 USD | 1,950,000 USD | 2,020,000 USD |
```

The table profile is what retrieval finds, so the router knows the table exists and what it covers:

```
[Sales 2026.xlsx > Sheet "Orders" > Table "Orders" (A1:K48210)]
Table profile: 48,209 orders from 2026-01-02 to 2026-12-05.
Columns: Order ID, Date, Region, Customer, Product, Quantity, Unit price (USD), Amount (USD), Status, Sales rep, Channel.
Regions: APAC, EMEA, Americas. Answered through the structured route.
```

### 6. Handle the objects on the sheet

| Object | How to handle it |
|---|---|
| **Charts** | Read the chart part: series names, categories and values come from cell references, with cached values as backup. No vision model needed. See [Charts, diagrams and images](charts-diagrams-and-images.md) |
| **Images, shapes, text boxes** | Extract as figures, anchored to the cells they cover, so they land next to the table they explain |
| **Pivot tables** | Index the values shown on the sheet and label the chunk as a pivot. The pivot cache can be stale; if the source table is in the workbook, prefer it |
| **Comments and notes** | Skipped by default. See [Embedded and hidden content](embedded-and-hidden-content.md) |
| **Hidden sheets, rows, columns** | Skipped by default and counted in the content manifest |
| **Embedded files** | Each becomes a child item that goes through the whole pipeline |
| **External links** | Values from other workbooks are cached copies and may be stale. Keep them and flag the chunk |
| **Error cells** (`#REF!`, `#N/A`, `#DIV/0!`) | Keep them as shown, and count them. A high share lowers parse confidence |

### 7. Cite the sheet and the range

Every chunk records `position.sheet` and `position.cell_range`. Citations name the file, the sheet and the range (`Budget 2026.xlsx › Opex by quarter › B3:F6`), so a reviewer can open the workbook and find the exact cells.

## How to implement

```python
def parse_workbook(item: RawItem, policy: ContentPolicy) -> ParsedDoc:
    book = open_workbook(item.bytes)                 # cells, styles, merges, defined tables
    parts = read_ooxml_parts(item.bytes)             # charts, drawings, pivots, comments, embeddings
    doc = ParsedDoc(manifest=Manifest())

    for sheet in book.sheets:
        if sheet.state != "visible" and not policy.include_hidden_sheets:
            doc.manifest.skip("sheet", sheet.name, reason=sheet.state)
            continue
        if sheet.has_formulas_without_cached_values():
            raise NeedsRecalculation(sheet.name)     # recalculate in the sandbox, or quarantine

        kind = profile_sheet(sheet)                  # data_table | form | report | notes | lookup | chart_only
        doc.manifest.add("sheet", sheet.name, kind=kind)
        for region in find_tables(sheet):            # defined tables first, then blocks
            table = read_table(region, unmerge=True, flatten_headers=True,
                               values="formatted", keep_formulas=True)
            doc.add_table(table, sheet=sheet.name, cell_range=region.ref)

        for chart in parts.charts_on(sheet):
            doc.add_figure(chart_to_figure(chart, book))   # see charts-diagrams-and-images.md
        for obj in parts.embedded_on(sheet):
            doc.add_child_item(obj)                  # re-enters the pipeline with parent_source_id

    doc.confidence = workbook_confidence(doc)
    return doc
```

[Parse confidence](parse-confidence.md) signals for workbooks:

| Signal | Lowers confidence when |
|---|---|
| Header detected | A data table has no header row |
| Error-cell ratio | Many `#REF!` or `#N/A` cells in indexed tables |
| Missing cached values | Formulas still have no values after the recalculation attempt |
| Unclassified sheets | A sheet fits no kind |
| Unhandled objects | Charts, images or embedded files were found but not extracted |

## Pitfalls

- **Converting the workbook to PDF** "because the PDF parser is good". Cell structure is gone and wide tables are cut.
- **Indexing formulas, or raw numbers without their format.**
- **One chunk per sheet.** Large sheets overflow, and dashboards mix unrelated numbers.
- **Treating every sheet as a table.** Forms and dashboards become nonsense rows.
- **Indexing hidden sheets** full of drafts, old prices and helper calculations.
- **Answering sums and rankings from retrieved rows.** Retrieval returns the top k rows, not all of them, so totals come out wrong. Large tables belong behind the structured route.
- **Losing charts** because the cell library didn't load them.

## Checklist

- [ ] XLSX is parsed natively; `.xls` is converted to `.xlsx`, never to PDF.
- [ ] Indexed values are the formatted cached values; formulas are kept as metadata.
- [ ] Files with formulas but no cached values are recalculated in the sandbox or quarantined.
- [ ] Each sheet has a recorded kind, and tables have detected, flattened headers.
- [ ] Large numeric tables live in a SQL store, with a table profile chunk in the index.
- [ ] Charts are read from their chart part, not from a rendered image.
- [ ] Hidden sheets, rows and columns follow the written content policy and are counted in the manifest.
- [ ] Every chunk cites its sheet and cell range.

## Related

- [Charts, diagrams and images](charts-diagrams-and-images.md)
- [Embedded and hidden content](embedded-and-hidden-content.md)
- [Format conversion](format-conversion.md)
- [Parse confidence](parse-confidence.md)
- [Chunking strategy](chunking-strategy.md)
- [Routing](../02-serving/routing.md)
