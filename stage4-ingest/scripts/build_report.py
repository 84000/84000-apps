#!/usr/bin/env python3
"""Build the pre-ingest inspection report (markdown), v3.

v3 (2026-11-24): front-matter section (titles, canonical reference, restriction), a
"Structure and annotations" section (passages by database type, block / list / table /
inline annotation counts), rule titles for C-TEMPLATE, C-STYLE, C-TITLE, C-HEADTAG,
S-HEAD1, S-TOH; folio check tolerates documents without folio markers.

usage: build_report.py --toh toh60 --version 3 --source in.docx --updated out.docx --log preingest_log.json
                       --passages passages.json --glossary glossary.json --roundtrip roundtrip.json --out report.md
"""
import argparse, json, hashlib, collections, re, zipfile
from datetime import datetime, timezone
from lxml import etree

RULE_TITLES = {
    'F-HEAD2': 'Chapter heading without Heading 2 style', 'F-LIST': 'List item without List Paragraph style',
    'F-FOLIO': 'Malformed folio marker', 'F-INVIS': 'Invisible character (BOM / zero-width)',
    'F-APOS': 'Straight apostrophe', 'F-SPACES': 'Multiple spaces in a term', 'F-TRAILCOMMA': 'Trailing comma in Wylie',
    'F-STDDEF': '“Standard definition” without period', 'F-SPACE': 'Missing space between words',
    'F-CELLBREAK': 'Term split across paragraphs in a glossary cell',
    'O-TITLE': 'Misspelled title (differs only by diacritics from its other occurrences)',
    'C-STANZA': 'Stanza not 4 lines', 'C-VERSE': 'Prose styled as Verse', 'C-CITE': 'Citation query',
    'C-SPONSOR': 'Sponsorship placeholder (apply before publication)',
    'C-PLACEHOLDER': 'Placeholder text', 'C-TEMPLATE': 'Template text left in the document',
    'C-REF': 'Malformed `<Reference …>` tag', 'C-QUOTE': 'Malformed `<q>…</q>`', 'C-MARKUP': 'Unknown markup',
    'C-HEADTAG': 'Misplaced `<level N heading>` tag', 'C-STYLE': 'Paragraph style without a mapping',
    'C-TITLE': 'Title fields still hold template placeholders', 'S-HEAD1': 'Unknown Heading 1 section',
    'S-TOH': 'Toh mismatch with the target work', 'G-STRUCT': 'Glossary structure',
    'G-TRANS': 'More than one term in a Translation cell', 'G-ALT': 'Alternative is not a variant of the translation',
    'F-TOHLIST': 'Toh list in the Toh-variant form', 'F-SRCDESC': 'One source description per paragraph',
    'F-FOLIOVAR': 'Folio marker in the Toh-variant form', 'C-SRCDESC': 'Source description missing or malformed',
    'C-FOLIOVAR': 'Folio markers for only some Toh variants', 'S-TOHVAR': 'Tohs not merged on one work (live database)',
}


def tracked_in_source(path):
    """Tracked changes already in the translator's document (not Claude's), by author and date."""
    z = zipfile.ZipFile(path); out = collections.Counter()
    for part in ('word/document.xml', 'word/endnotes.xml', 'word/footnotes.xml'):
        if part not in z.namelist():
            continue
        root = etree.fromstring(z.read(part))
        for tag in ('ins', 'del', 'moveFrom', 'moveTo', 'pPrChange', 'rPrChange'):
            for e in root.iter(Wn + tag):
                out[(tag, e.get(Wn + 'author') or '?', (e.get(Wn + 'date') or '')[:10])] += 1
    return out
Wn = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
BLOCK = ('heading', 'paragraph', 'line-group', 'line', 'blockquote', 'indent', 'trailer')
LISTS = ('list', 'list-item')
TABLES = ('table', 'table-body-row', 'table-body-header', 'table-body-data')


def sha(path):
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()[:16]


def esc(s):
    return str(s).replace('|', '\\|').replace('\n', ' ⏎ ')


def authors(path):
    z = zipfile.ZipFile(path)
    if 'word/comments.xml' not in z.namelist():
        return collections.Counter()
    return collections.Counter(c.get(Wn + 'author') for c in etree.fromstring(z.read('word/comments.xml')).findall(Wn + 'comment'))


def main():
    ap = argparse.ArgumentParser()
    for k in ('toh', 'version', 'source', 'updated', 'log', 'passages', 'glossary', 'roundtrip', 'out'):
        ap.add_argument('--' + k, required=True)
    a = ap.parse_args()
    L = json.load(open(a.log)); P = json.load(open(a.passages)); G = json.load(open(a.glossary)); R = json.load(open(a.roundtrip))
    ch, fl = L['changes'], L['flags']
    crit = [f for f in fl if f['critical']]
    noncrit = [f for f in fl if not f['critical']]
    now = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
    v = a.version
    anns = [(p, x) for p in P['passages'] for x in p['annotations']]
    out = []; o = out.append
    o(f'# {a.toh.upper().replace("TOH", "Toh ")}: pre-ingest inspection report (v{v})\n')
    o(f'- **Source:** `{a.source.split("/")[-1]}` (sha256 `{sha(a.source)}…`)')
    o(f'- **Updated document:** `{a.updated.split("/")[-1]}` (sha256 `{sha(a.updated)}…`). This is the basis for ingest.')
    o(f'- **Run:** {now} · pre-ingest skill v3 · rules: `rules/formatting-rules.md` v3.3 · mapping: `schema/template-mapping.md`')
    o('- **Author of changes and comments in the updated document:** Claude Digital Editor Agent\n')
    o('## Summary\n')
    o('| | Count |\n|---|---|')
    o(f'| **Critical flags (block ingest)** | **{len(crit)}** |')
    o(f'| Changes made by Claude (tracked) | {len(ch)} |')
    o(f'| … of which obvious-error corrections (also flagged) | {sum(1 for c in ch if c["rule"].startswith("O-"))} |')
    o(f'| Non-critical flags (comments) | {len(noncrit)} |')
    orig = authors(a.source)
    kept = not R['original_comments_missing']
    o(f'| Original Word comments | {sum(orig.values())} ({", ".join(f"{k}: {n}" for k, n in orig.items()) or "none"}); {"all preserved" if kept else "**NOT all preserved**"} |')
    o(f'| Passages (draft) / annotations | {len(P["passages"])} / {len(anns)} |')
    gt = G['tables']
    o(f'| Glossary rows (terms / people / places / texts) | {gt["terms"]} / {gt["people"]} / {gt["places"]} / {gt["texts"]} |\n')
    o('**How to use the updated document:** open it in Word with *Track Changes* visible.')
    o('- **Accept or reject** each of Claude\'s tracked changes.')
    o('- **Resolve** every comment marked `CRITICAL` (mark it *Resolved/Done* once decided).')
    o('- Non-critical comments may stay open; they become database comments at ingest.')
    o('- Ingest refuses a document with unresolved tracked changes or unresolved critical comments.\n')

    o('## 1. Critical flags: must be resolved before ingest\n')
    if crit:
        o('| # | Rule | Location | Issue |\n|---|---|---|---|')
        for i, f in enumerate(crit, 1):
            o(f'| {i} | `{f["rule"]}` {RULE_TITLES.get(f["rule"], "")} | {esc(f["location"])} | {esc(f["text"])} |')
    else:
        o('**None.** Nothing in this document blocks ingest once the tracked changes are accepted or rejected.')
    o('')

    o('## 2. Changes made by Claude (tracked changes in the updated document)\n')
    if ch:
        o('Formatting fixes are mechanical. Obvious-error corrections are also flagged with a comment.\n')
        by = collections.OrderedDict()
        for c in ch:
            by.setdefault(c['rule'], []).append(c)
        o('| Rule | What | Count |\n|---|---|---|')
        for r, cs in by.items():
            o(f'| `{r}` | {RULE_TITLES.get(r, "")} | {len(cs)} |')
        o('\n**Change list**\n')
        o('| # | Rule | Location | Before | After |\n|---|---|---|---|---|')
        for i, c in enumerate(ch, 1):
            before = 'U+FEFF (invisible)' if c['rule'] == 'F-INVIS' else c['old']
            o(f'| {i} | `{c["rule"]}` | {esc(c["location"])} | {esc(before) or "∅"} | {esc(c["new"]) or "∅ (deleted)"} |')
    else:
        o('None.')
    o('')

    o('## 3. Context flags (comments; do not block ingest)\n')
    byf = collections.OrderedDict()
    for f in noncrit:
        byf.setdefault(f['rule'], []).append(f)
    if not byf:
        o('None.\n')
    for r, fs in byf.items():
        o(f'### `{r}`: {RULE_TITLES.get(r, "")} ({len(fs)})\n')
        o('| Location | Comment |\n|---|---|')
        for f in fs:
            o(f'| {esc(f["location"])} | {esc(f["text"])} |')
        o('')

    o('## 4. Converted automatically at ingest (no action needed)\n')
    refs = [(p, x) for p, x in anns if x['type'] == 'reflink']
    quotes = [(p, x) for p, x in anns if x.get('from_q')]
    breaks = [(p, x) for p, x in anns if x['type'] == 'leading-space']
    links = [(p, x) for p, x in anns if x['type'] == 'link']
    o('| Markup | Count | At ingest |\n|---|---|---|')
    o(f'| `<q>…</q>` | {len(quotes)}{" (" + ", ".join(p["label"] for p, _ in quotes) + ")" if quotes else ""} | tags removed; `blockquote` span |')
    o(f'| `<break>` | {len(breaks)}{" (before " + ", ".join(p["label"] for p, _ in breaks) + ")" if breaks else ""} | removed; `leading-space` on the following passage |')
    o(f'| `<Reference Toh …>` in passages | {len(refs)} | tag removed; pending-link comment over the preceding word (publication status checked at ingest) |')
    grefs = [(r['row'], x) for r in G['rows'] for x in r.get('references', []) if x['standard']]
    o(f'| `<Reference Toh …>` in glossary definitions | {len(grefs)} | handled in the glossary staging step |')
    o(f'| Hyperlinks | {len(links)} ({", ".join(p["label"] for p, _ in links)}) | `link` span with the URL; links to 84000 passages get an I-LINK comment for markup |')
    it = P.get('italics', {})
    o(f'| Italics | {it.get("total", "?")} | classified automatically; {it.get("emphasis_fallback", "?")} uncertain → `span` `[{{"text-style":"emphasis"}}]` |\n')
    if refs or grefs:
        o('**Reference tags**\n')
        o('| Location | Comment anchor | Target | Tag text |\n|---|---|---|---|')
        for p, x in refs:
            o(f'| {p["label"]} | “{esc(p["content"][x["start"]:x["end"]])}” | `{x["content"]["target"]}` | {esc(x["content"]["text"])} |')
        for rid, x in grefs:
            o(f'| {rid} (definition) | (staging) | `{x["target"]}` | {esc(x["tag"][1:-1])} |')
        o('')
    if links:
        o('**Hyperlinks**\n')
        o('| Location | Link text | URL | At ingest |\n|---|---|---|---|')
        for p, x in links:
            href = x['content'][0]['href']
            m = re.match(r'https?://read\.84000(?:-translate)?\.(?:org|co)/translation/(toh[\w-]+)(?:\.html)?(?:#(.+))?', href)
            what = (f'`link`; I-LINK comment: 84000 passage `{m.group(2)}` in `{m.group(1)}`, markup converts it to a dynamic internal link'
                    if m and m.group(2) else f'`link`; I-LINK comment: 84000 text `{m.group(1)}`' if m else '`link`')
            o(f'| {p["label"]} | “{esc(p["content"][x["start"]:x["end"]])}” | {esc(href)} | {what} |')
        o('')

    o('## 5. Structure and annotations (draft payload)\n')
    o('How the document maps to `passages` and `passage_annotations` (rules: `schema/template-mapping.md`).\n')
    pt = collections.Counter(p['db_type'] for p in P['passages'])
    o('| Passage type | Count |\n|---|---|')
    for k, n in pt.items():
        o(f'| `{k}` | {n} |')
    o('')
    at = collections.Counter(x['type'] for _, x in anns)
    def row(title, keys):
        o(f'| {title} | ' + ', '.join(f'`{k}` {at[k]}' for k in keys if at[k]) + ' |')
    o('| Group | Annotations |\n|---|---|')
    row('Headings and blocks', BLOCK)
    row('Lists', LISTS)
    row('Tables', TABLES)
    row('Abbreviations', ('abbreviation', 'has-abbreviation'))
    row('Inline', ('span', 'inline-title', 'link', 'reflink'))
    row('Points (resolved at ingest)', ('end-note-link', 'endnote_link', 'folio', 'bampo', 'leading-space'))
    o('')
    hl = collections.Counter(c['heading-level'] for _, x in anns if x['type'] == 'heading' for c in x['content'] if 'heading-level' in c)
    o('- Heading levels: ' + ', '.join(f'{k} ×{n}' for k, n in sorted(hl.items(), key=lambda kv: int(kv[0][1:]))) + '.')
    styled = collections.Counter()
    for p in P['passages']:
        types = {x['type'] for x in p['annotations'] if x['start'] == 0 and x['end'] >= len(p['content']) - 1}
        key = ' + '.join(t for t in ('indent', 'blockquote', 'line-group', 'trailer') if t in types)
        if key:
            styled[key] += 1
    if styled:
        o('- Styled blocks: ' + '; '.join(f'{k} ×{n}' for k, n in styled.items()) + '.')
    sp = collections.Counter(json.dumps(x['content'], ensure_ascii=False) for _, x in anns if x['type'] == 'span')
    if sp:
        o('- Spans: ' + '; '.join(f'`{k}` ×{n}' for k, n in sp.items()) + '.')
    if P.get('unmapped_styles'):
        o('- Unmapped paragraph styles (imported as plain paragraphs): ' + ', '.join(f'“{k}” ×{n}' for k, n in P['unmapped_styles'].items()) + '.')
    o('')

    o('## 6. Front matter (titles and work metadata)\n')
    F = P.get('front', {})
    o('| Field | Value | Target |\n|---|---|---|')
    for t in F.get('titles', []):
        o(f'| {t["slot"]} | {esc(t["title"])} | titles: `{t["type"]}`, `{t["language"]}` |')
    for t in F.get('title_placeholders', []):
        o(f'| {t["slot"]} | (template placeholder: not imported) | — |')
    for t in F.get('other_titles', []):
        o(f'| Additional title | {esc(t["title"])} | titles: `{t["type"]}` (language to set) |')
    if F.get('variant_work'):
        tl = F.get('toh_list') or {}
        o(f'| Canonical reference (Toh list) | {esc(tl.get("text") or "—")} | Toh-variant work: {", ".join(F.get("tohs", []))}; '
          f'production `works.toh` = {",".join(F.get("target_tohs", []))} ({"merged: OK" if F.get("tohs") == F.get("target_tohs") else "**not merged: S-TOHVAR**"}) |')
        o(f'| Variant letters | {", ".join(f"[F{v}…] = Toh {t[3:]}" for v, t in F.get("variants", {}).items())} | folio markers |')
        for d in F.get('source_descriptions', []):
            tgt = (f'`folio_annotations.source_description`, row `toh` = {d["toh"][3:]} (`annotation_type` = work); replaces the current value'
                   if d.get('toh') else f'**not assigned** ({d.get("problem", "")}): current value kept')
            o(f'| Source description{" (" + d["toh"].replace("toh", "Toh ") + ")" if d.get("toh") else ""} | {esc(d["text"])} | {tgt} |')
    else:
        o(f'| Canonical reference | {F.get("canonical_reference") or "—"} | checked against the target work |')
        o(f'| Source description | {esc(F.get("source_description") or "—")} | `folio_annotations.source_description` (row: this Toh, `annotation_type` = work); replaces the current value |')
    r_ = F.get('restriction')
    o(f'| Tantra warning | {"checked" if r_ else "not checked" if r_ is False else "—"} | `works.restriction` = {str(bool(r_)).lower() if r_ is not None else "—"} |\n')

    o('## 7. Glossary (structure only; content is validated post-ingest in staging)\n')
    o(f'- Tables present: {", ".join(G["tables_present"])}' + ('' if 'texts' in G['tables_present'] else ' (texts omitted or empty: allowed)') + '.')
    o(f'- Seven columns in every table: {"yes" if not any("columns" in s["issue"] or "cells" in s["issue"] for s in G["structure"]) else "**no** (see critical flags)"}.')
    cl = G['chinese_lang']
    o(f'- Chinese column: {"empty" if cl is None and not any(s["where"] == "Chinese column" for s in G["structure"]) else ("Chinese (`zh`)" if cl == "zh" else "Pali (`Pi-Ltn`), used consistently" if cl == "Pi-Ltn" else "**mixed** (see critical flags)")}.')
    o(f'- Rows without Tibetan: {sum(1 for r in G["rows"] if not r["wylie"])} (valid: Sanskrit- or Chinese-only sources; not flagged).')
    sd = collections.Counter(r.get('standard_definition') for r in G['rows'] if r.get('standard_definition'))
    if sd:
        o(f'- Standard-definition markers (for staging): {sd.get("only", 0)} rows use the standard definition only, '
          f'{sd.get("appended", 0)} add it after their own text (“+ use standard definition”).')
    o('')

    o('## 8. Open questions for the digital editor\n')
    o('See *Open questions* in `schema/template-mapping.md`.\n')

    o('## 9. Checks\n')
    folios = [x for _, x in anns if x['type'] == 'folio']
    variants = F.get('variants') or {}
    groups = collections.OrderedDict()
    if variants:
        by_toh = {t: v for v, t in variants.items()}
        for f in folios:
            v = (f['content'].get('variant') or '').replace('loose:', '')
            groups.setdefault(by_toh.get(v, v) or '?', []).append(f)
        ranges = {by_toh[d['toh']]: d for d in F.get('source_descriptions', []) if d.get('toh') in by_toh}
    else:
        groups[''] = folios
        m = re.search(r'folios?\s+(\d+)\.([ab])\s*[–-]\s*(\d+)\.([ab])', F.get('source_description') or '')
        ranges = {'': {'start': f'{m.group(1)}.{m.group(2)}', 'end': f'{m.group(3)}.{m.group(4)}'}} if m else {}
    if not folios:
        o('- Folio markers: none in the translation.')
    for v, fs in groups.items():
        name = f' [F{v}…] (Toh {variants[v][3:]})' if v in variants else (' (no variant letter)' if variants else '')
        seq = [(int(f['content']['folio'].split('.')[1]), f['content']['folio'].split('.')[2]) for f in fs]
        exp = []
        n_, s_ = seq[0]
        while (n_, s_) != seq[-1] and len(exp) < 5000:
            exp.append((n_, s_)); n_, s_ = (n_, 'b') if s_ == 'a' else (n_ + 1, 'a')
        exp.append(seq[-1])
        o(f'- Folio markers{name}: {len(fs)} sides, {fs[0]["content"]["folio"]} → {fs[-1]["content"]["folio"]}, ' +
          ('continuous (no gaps or reversals).' if seq == exp else '**gaps or reversals found**.'))
        r = ranges.get(v)
        if r:
            lo = (int(r['start'].split('.')[0]), r['start'].split('.')[1]); hi = (int(r['end'].split('.')[0]), r['end'].split('.')[1])
            outside = [f['content']['folio'] for f in fs
                       if not lo <= (int(f['content']['folio'].split('.')[1]), f['content']['folio'].split('.')[2]) <= hi]
            o(f'  Range in the canonical reference: F.{lo[0]}.{lo[1]}–F.{hi[0]}.{hi[1]}; ' +
              (f'**{len(outside)} marker(s) outside it** ({", ".join(outside[:10])}): check before ingest.' if outside
               else 'all markers inside it.'))
    for v in variants:
        if v not in groups:
            o(f'- Folio markers [F{v}…] (Toh {variants[v][3:]}): **none** (C-FOLIOVAR reminder added).')
    nnotes = sum(1 for p in P['passages'] if p['db_type'] == 'endnotes')
    unref = [w for w in P['warnings'] if w.startswith('endnotes never referenced')]
    o(f'- Endnotes: {nnotes} notes, ' + ('all referenced.' if not unref else f'**{unref[0]}**.'))
    tc = tracked_in_source(a.source)
    if tc:
        o('- **Tracked changes already in the source document** (not Claude\'s; kept as they are, accept or reject them in Word '
          'with Claude\'s changes; the analysis read the document with them accepted): ' +
          '; '.join(f'{n} × {t} by {au}, {d}' for (t, au, d), n in tc.items()) + '.')
    else:
        o('- No pre-existing tracked changes in the source document.')
    o(f'- Round trip: after accepting all of Claude\'s changes the document converts with '
      f'{"identical" if R["labels_identical"] else "**different**"} passage labels ({R["passages"][1]}); '
      f'{len(R["text_diffs"])} text differences, {"all" if not R["unexplained_diffs"] else "**not all**"} matching a logged change' +
      (f'; front matter: {"OK" if not R.get("front_problems") else "**" + "; ".join(R["front_problems"]) + "**"}.' if F.get('variant_work') else '.'))
    o(f'- Original Word comments: {R["original_comments"] - len(R["original_comments_missing"])} of {R["original_comments"]} preserved.')
    open(a.out, 'w').write('\n'.join(out) + '\n')
    print('report written', a.out, 'critical', len(crit), 'changes', len(ch), 'flags', len(noncrit))


if __name__ == '__main__':
    main()
