# Format conversion

> **TL;DR** — Support a small set of formats very well, and convert everything else into one of them. Prefer a native, structure-preserving parser when one exists. Convert only when none does. Run conversion in a sandbox, keep the original, and quarantine (not drop) formats you can't handle.

## Why it matters

Real corpora contain legacy `.doc`, `.xls`, `.msg`, scanned TIFFs, ZIP archives and the occasional `.pages` file. Writing a parser for each is endless work. Converting everything to plain text is the opposite mistake: it destroys headings and tables, and with them the structure that chunking and retrieval depend on.

## The practice

### Define the supported formats

| Supported format | Why | Typical parser |
|---|---|---|
| **PDF** (with text layer) | Universal for paged, visual documents | Layout-aware PDF parser (e.g., Docling, Unstructured) |
| **DOCX / PPTX / XLSX** | Rich native structure (headings, tables, slides) | Native Office parsers |
| **HTML / Markdown** | Flow text with structure | HTML-to-Markdown with heading preservation |
| **Plain text** | Trivial | — |
| **Images** | Scans, screenshots, diagrams | OCR or a vision-language model ([Charts, diagrams and images](charts-diagrams-and-images.md)) |

Structured records from SaaS systems (JSON from a CRM or HR system) would skip this step and go straight to a record normalizer. There are none today.

### Conversion table

| Input | Strategy |
|---|---|
| DOCX, PPTX | Native parser. Fall back to PDF conversion if the native parse scores low |
| XLSX | Native parser only. **Never convert a workbook to PDF**: wide sheets split across pages and cell structure is lost. See [Spreadsheets (XLSX)](spreadsheets.md) |
| DOC, PPT, ODT, RTF (legacy) | Convert to the modern Office format, or to PDF (e.g., LibreOffice in headless mode) |
| XLS, ODS (legacy spreadsheets) | Convert to XLSX, not PDF |
| Files embedded in Office or PDF files | Extract each one as a child item with `parent_source_id`. See [Embedded and hidden content](embedded-and-hidden-content.md) |
| Scanned PDF (no text layer) | Detect missing text layer → OCR → text with per-word confidence |
| Images (PNG, JPG, TIFF) | OCR for text-heavy images. Vision model for diagrams and charts |
| Email (EML, MSG) | Body → HTML/text. **Each attachment re-enters the pipeline as a child item** with `parent_source_id` |
| Archives (ZIP, 7z) | Unpack with limits (depth, file count, total size). Each file becomes a child item |
| CSV | Small: a table chunk. Large or numeric: records in a SQL store, served by the structured route |
| Audio, video | Speech-to-text transcript with timestamps. Timestamps become citation positions |
| Unknown | **Quarantine.** Record the MIME type and count. Review the counts weekly to decide which adapter to build next |

### Rules

1. **Native parser first.** DOCX → PDF → text loses information that a DOCX parser keeps. Convert only when no parser exists or the native parse failed.
2. **Keep the chain.** Record every conversion in `parse.conversion_chain` (e.g., `["doc", "docx"]`). When a conversion causes errors, you can find every affected document.
3. **Keep the original.** Store raw bytes in a blob store (`raw_blob_uri`). When a better parser arrives, re-process from the original, not from the converted output.
4. **Sandbox it.** Converters process untrusted files:
   - container with **no network access**
   - CPU, memory and time limits per file
   - macros disabled
   - archive-bomb limits (expansion ratio, depth, file count)
   - converters run as an unprivileged user
5. **Score the result.** A conversion can succeed and still produce garbage. The converted file goes through [parse confidence](parse-confidence.md) like any other.

## Pitfalls

- **Everything → plain text.** Tables become word soup, and headings disappear, so chunks lose their context.
- **Converting when a native parser exists.**
- **Running LibreOffice or ImageMagick on the ingestion host** with network access. Malicious files are a real attack vector.
- **Dropping unknown formats silently.** You lose content without knowing it.
- **Ignoring email attachments**, which often hold the actual content.

## Checklist

- [ ] The supported-format list is written down and short.
- [ ] Each conversion is recorded in the CKO's provenance.
- [ ] Originals are stored for re-parsing.
- [ ] Converters run sandboxed with resource limits and no network.
- [ ] Unknown formats are quarantined and counted on a dashboard.

## Related

- [Single pipeline design](single-pipeline-design.md)
- [Parse confidence](parse-confidence.md)
- [Spreadsheets (XLSX)](spreadsheets.md)
- [Charts, diagrams and images](charts-diagrams-and-images.md)
- [Embedded and hidden content](embedded-and-hidden-content.md)
- [Reindexing and migrations](../04-knowledge-refresh/reindexing-and-migrations.md)
