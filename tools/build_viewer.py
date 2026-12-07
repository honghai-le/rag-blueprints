#!/usr/bin/env python3
"""Build index.html: a single-file, interactive viewer for the docs in this repo.

Usage (from anywhere):

    python tools/build_viewer.py

It reads every Markdown doc (plus the CKO schema YAML), embeds them as JSON into
tools/viewer-template.html, inlines the diagram engine (tools/viewer-diagrams.js)
and writes index.html at the repository root. Sidebar order follows the order of
links in each folder's README.md.

The viewer draws the Mermaid diagrams in the docs itself, as native SVG. It
supports flowchart/graph and sequenceDiagram; the build warns about any other kind.

Requires only the Python standard library (3.8+).
"""

import datetime
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = ROOT / "tools" / "viewer-template.html"
ENGINE = ROOT / "tools" / "viewer-diagrams.js"
OUTPUT = ROOT / "index.html"
PLACEHOLDER = "__DOCS_DATA__"
ENGINE_PLACEHOLDER = "__DIAGRAM_ENGINE__"

SKIP_DIRS = {"tools", "demo", "node_modules", "venv"}
START_HERE = ["README.md", "key-questions.md", "glossary.md", "CONTRIBUTING.md"]
FOLDERS = [
    "00-foundations",
    "01-ingestion",
    "02-serving",
    "03-cache-and-memory",
    "04-knowledge-refresh",
    "05-observability-and-evaluation",
    "adr",
]
EXTRA_EXTENSIONS = {".yaml", ".yml"}

FENCE_RE = re.compile(r"^\s*(```|~~~)")
H1_RE = re.compile(r"^#\s+(.+?)\s*#*\s*$")
LINK_RE = re.compile(r"\]\(([^)\s]+)\)")
TLDR_RE = re.compile(r"^>\s*\*\*TL;DR\*\*\s*[—–:-]+\s*(.+)$", re.MULTILINE)
MERMAID_RE = re.compile(r"^```mermaid\n(.*?)^```", re.MULTILINE | re.DOTALL)
SUPPORTED_DIAGRAMS = re.compile(r"^(flowchart|graph|sequenceDiagram)\b")


def is_skipped(rel):
    return any(part.startswith(".") or part in SKIP_DIRS for part in rel.parts[:-1])


def strip_inline(text):
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    text = re.sub(r"__([^_]+)__", r"\1", text)
    return text.strip()


def first_h1(md):
    in_fence = False
    for line in md.split("\n"):
        if FENCE_RE.match(line):
            in_fence = not in_fence
            continue
        if not in_fence:
            m = H1_RE.match(line)
            if m:
                return strip_inline(m.group(1))
    return None


def load_doc(path):
    rel = path.relative_to(ROOT).as_posix()
    text = path.read_text(encoding="utf-8").replace("\r\n", "\n")
    if path.suffix in EXTRA_EXTENSIONS:
        first = text.split("\n", 1)[0]
        title = first.lstrip("#").strip() if first.startswith("#") else path.name
        md = "# {}\n\n```yaml\n{}\n```\n".format(title, text.rstrip("\n"))
    else:
        md = text
        title = first_h1(md) or path.stem.replace("-", " ").capitalize()
    tldr = TLDR_RE.search(md)
    is_folder_readme = path.name == "README.md" and rel != "README.md"
    return rel, {
        "title": title,
        "nav": "Overview" if is_folder_readme else title,
        "md": md,
        "tldr": strip_inline(tldr.group(1)) if tldr else "",
    }


def ordered_folder_docs(folder, docs):
    """Folder README first, then docs in the order the README links them, then the rest.

    Links in table rows (the README's doc table) count before links in prose.
    """
    readme = folder + "/README.md"
    in_folder = sorted(p for p in docs if p.startswith(folder + "/") and p.count("/") == 1)
    order = [readme] if readme in docs else []
    if readme in docs:
        lines = docs[readme]["md"].split("\n")
        table_lines = [l for l in lines if l.lstrip().startswith("|")]
        prose_lines = [l for l in lines if not l.lstrip().startswith("|")]
        for href in LINK_RE.findall("\n".join(table_lines + prose_lines)):
            href = href.split("#", 1)[0]
            if not href or "/" in href or ":" in href:
                continue
            candidate = folder + "/" + href
            if candidate in docs and candidate not in order:
                order.append(candidate)
    order += [p for p in in_folder if p not in order]
    return order


def check_template_refs(template, docs):
    """Every doc path the viewer's home page references must exist."""
    refs = set(re.findall(r"'((?:\d\d-[a-z0-9-]+|adr)/[A-Za-z0-9_.-]+\.md|[a-z-]+\.md)'", template))
    return sorted(r for r in refs if r not in docs)


def unsupported_diagrams(docs):
    """Mermaid blocks whose diagram type the viewer's engine can't draw."""
    out = []
    for path, doc in sorted(docs.items()):
        for n, m in enumerate(MERMAID_RE.finditer(doc["md"]), 1):
            lines = [l.strip() for l in m.group(1).split("\n") if l.strip() and not l.strip().startswith("%%")]
            head = lines[0] if lines else "(empty)"
            if not SUPPORTED_DIAGRAMS.match(head):
                out.append("{} #{} ({})".format(path, n, head.split()[0]))
    return out


def main():
    docs = {}
    for path in sorted(ROOT.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(ROOT)
        if is_skipped(rel):
            continue
        if path.suffix == ".md" or (path.suffix in EXTRA_EXTENSIONS and len(rel.parts) > 1):
            key, doc = load_doc(path)
            docs[key] = doc

    sections = [{"title": "Start here", "docs": [p for p in START_HERE if p in docs]}]
    for folder in FOLDERS:
        readme = folder + "/README.md"
        title = docs[readme]["title"] if readme in docs else folder
        items = ordered_folder_docs(folder, docs)
        if items:
            sections.append({"title": title, "docs": items})

    covered = {p for s in sections for p in s["docs"]}
    other = sorted(p for p in docs if p not in covered)
    if other:
        sections.append({"title": "Other", "docs": other})

    data = {
        "generated": datetime.date.today().isoformat(),
        "sections": sections,
        "docs": docs,
    }

    template = TEMPLATE.read_text(encoding="utf-8")
    for marker in (PLACEHOLDER, ENGINE_PLACEHOLDER):
        if template.count(marker) != 1:
            sys.exit("error: {} must contain {} exactly once".format(TEMPLATE, marker))

    engine = ENGINE.read_text(encoding="utf-8").replace("\r\n", "\n")
    if re.search(r"</script|<!--", engine, re.IGNORECASE) or PLACEHOLDER in engine:
        sys.exit("error: {} must not contain '</script', '<!--' or {}".format(ENGINE, PLACEHOLDER))

    missing = check_template_refs(template, docs)
    if missing:
        sys.exit("error: the viewer template references docs that don't exist: " + ", ".join(missing))

    # Safe inside <script type="application/json">: no "</script" or "<!--" can appear.
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    payload = payload.replace("</", "<\\/").replace("<!--", "<\\u0021--")

    html = template.replace(ENGINE_PLACEHOLDER, engine.strip()).replace(PLACEHOLDER, payload)
    with OUTPUT.open("w", encoding="utf-8", newline="\n") as f:
        f.write(html)

    print("wrote {} ({} docs, {} sections, {:.0f} KB)".format(
        OUTPUT.relative_to(ROOT), len(docs), len(sections), len(html.encode("utf-8")) / 1024))
    if other:
        print("note: not linked from any folder README, shown under 'Other': " + ", ".join(other))
    unsupported = unsupported_diagrams(docs)
    if unsupported:
        print("warning: the viewer only draws flowchart and sequenceDiagram; these will show as source: " + ", ".join(unsupported))


if __name__ == "__main__":
    main()
