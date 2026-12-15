#!/usr/bin/env python3
"""Pre-ingest (v3, rules v3): write the vetted (updated) .docx.

Applies formatting fixes and obvious-error corrections as Word tracked changes,
adds context / critical flags as Word comments, and keeps every original comment.
Never edits text for context issues.

v2: no flags for italics, well-formed <q>/<break>/<Reference Toh …>, blank Tibetan,
or glossary authority/content questions (those move to post-ingest staging).
Glossary: structure check only (G-STRUCT) + mechanical fixes.
v3 (2026-11-24): converter findings carry their own class (critical or not): C-HEADTAG,
S-HEAD1, S-TOH (critical); C-STYLE, C-TITLE (non-critical). New C-TEMPLATE (critical):
template instructions / role placeholders left in the text. F-HEAD2 applies to chapter
headings only (not sub-headings or the body title); F-LIST covers every paragraph of a list.

Inputs (produced earlier in the same run):
  --unpacked   an unpacked copy of the .docx, already run through merge_runs.py
  --passages   docx_ingest.py JSON (passages with 'src'/'srcs', findings, warnings)
  --glossary   glossary_parse.py JSON (rows, structure)
Outputs: edits the unpacked dir in place; writes --log (JSON list of changes + flags).
Rule IDs refer to rules/formatting-rules.md.
"""
import argparse, json, re, sys, unicodedata, copy
from datetime import datetime, timezone
from pathlib import Path
from lxml import etree

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
w = lambda t: f'{{{W}}}{t}'
AUTHOR, INITIALS = 'Claude Digital Editor Agent', 'CDE'
DATE = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
TABLE_TYPES = {'terms': 'term', 'people': 'person', 'places': 'place', 'texts': 'text'}
SPONSOR_RE = re.compile(r'\[\s*Sponsor(?:ed|ship)?\b[^\]]*\]', re.I)
PLACEHOLDER_RE = re.compile(r'X{3,}|\[TK\]|\{TK\d*\}')
TEMPLATE_RE = re.compile(  # C-TEMPLATE: template instructions and role placeholders left in the text
    r'\[(?:Please|List|Insert|Add|Enter|Delete|Replace)\b[^\]]*\]'
    r'|\b(?:TRANSLATOR|TRANSLATORS|EDITOR\(S\)|EDITORS?|COPYEDITOR|TECHNICAL EDITOR)\b'
    r'|^Acknowledge?ment template\b', re.M)
SPONSOR_TEXT = ('Sponsorship placeholder. Sponsors may be confirmed shortly before publication: '
                'the digital editor applies the sponsorship text before publication.')
INVIS = '[﻿​]'


class Doc:
    """One XML part (document.xml or endnotes.xml) with tracked-change helpers."""
    _rev = [900000]

    def __init__(self, path):
        self.path = path
        self.tree = etree.parse(str(path))
        self.root = self.tree.getroot()

    def save(self):
        self.tree.write(str(self.path), xml_declaration=True, encoding='UTF-8', standalone=True)

    @classmethod
    def rid(cls):
        cls._rev[0] += 1
        return str(cls._rev[0])

    @staticmethod
    def tnodes(p):
        out = []
        for t in p.iter(w('t')):
            anc = t.getparent(); dead = False
            while anc is not None and anc is not p:
                if anc.tag in (w('del'), w('ins')):
                    dead = True; break
                anc = anc.getparent()
            if not dead:
                out.append(t)
        return out

    def text(self, p):
        return ''.join(t.text or '' for t in self.tnodes(p))

    @staticmethod
    def _rpr(run):
        r = run.find(w('rPr'))
        return copy.deepcopy(r) if r is not None else None

    @staticmethod
    def _mkrun(rpr, text=None, deleted=False):
        r = etree.Element(w('r'))
        if rpr is not None:
            r.append(copy.deepcopy(rpr))
        if text is not None:
            t = etree.SubElement(r, w('delText') if deleted else w('t'))
            t.text = text
            t.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
        return r

    def _split_at_t(self, t, a, b):
        run = t.getparent()
        rpr = self._rpr(run)
        kids = [c for c in run if c.tag != w('rPr')]
        i = kids.index(t)
        txt = t.text or ''
        pre = self._mkrun(rpr); post = self._mkrun(rpr)
        for c in kids[:i]:
            pre.append(c)
        if txt[:a]:
            pre.append(self._mkrun(None, txt[:a])[0])
        mid = self._mkrun(rpr, txt[a:b])
        if txt[b:]:
            post.append(self._mkrun(None, txt[b:])[0])
        for c in kids[i + 1:]:
            post.append(c)
        has = lambda x: any(c.tag != w('rPr') for c in x)
        parts = ([pre] if has(pre) else []) + [mid] + ([post] if has(post) else [])
        parent = run.getparent(); idx = parent.index(run)
        parent.remove(run)
        for k, x in enumerate(parts):
            parent.insert(idx + k, x)
        return mid

    def replace(self, p, start, end, new):
        """Tracked replacement of paragraph text [start, end) with `new`."""
        nodes, pos, spans = self.tnodes(p), 0, []
        for t in nodes:
            L = len(t.text or '')
            a, b = max(start, pos), min(end, pos + L)
            if a < b or (start == end and pos <= start <= pos + L and not spans):
                spans.append((t, a - pos, b - pos if a < b else a - pos))
            pos += L
        if not spans:
            return False
        anchor = None
        for t, a, b in reversed(spans):
            if b > a:
                mid = self._split_at_t(t, a, b)
                dl = etree.Element(w('del'), {w('id'): self.rid(), w('author'): AUTHOR, w('date'): DATE})
                mid.addprevious(dl)
                dl.append(mid)
                mt = mid.find(w('t')); mt.tag = w('delText')
                anchor = dl
            else:
                mid = self._split_at_t(t, a, a)
                anchor = mid
        if new:
            src_run = anchor if anchor.tag == w('r') else anchor.find(w('r'))
            ins = etree.Element(w('ins'), {w('id'): self.rid(), w('author'): AUTHOR, w('date'): DATE})
            ins.append(self._mkrun(self._rpr(src_run), new))
            anchor.addnext(ins)
        if anchor is not None and anchor.tag == w('r') and not (anchor.find(w('t')) is not None and anchor.find(w('t')).text):
            anchor.getparent().remove(anchor)
        return True

    def _units(self, p):
        """Run children in order, counted as docx_ingest.chars counts them (text chars, tab, line break, …)."""
        out = []
        for r in p.iter(w('r')):
            if any(a.tag in (w('del'), w('ins')) for a in r.iterancestors()):
                continue
            for c in r:
                if c.tag == w('t'):
                    out.append((c, len(c.text or '')))
                elif c.tag in (w('tab'), w('cr'), w('sym'), w('endnoteReference')) or \
                        (c.tag == w('br') and c.get(w('type')) in (None, 'textWrapping')):
                    out.append((c, 1))
        return out

    def _isolate(self, child):
        """Move one run child into a run of its own (same formatting); return that run."""
        run = child.getparent()
        rpr = self._rpr(run)
        kids = [c for c in run if c.tag != w('rPr')]
        i = kids.index(child)
        pre, post = kids[:i], kids[i + 1:]
        mine = self._mkrun(rpr); mine.append(child)
        run.addnext(mine)
        if post:
            after = self._mkrun(rpr)
            for c in post:
                after.append(c)
            mine.addnext(after)
        if not pre:
            run.getparent().remove(run)
        return mine

    def split_paragraph(self, p, start, end):
        """Tracked paragraph split: chars [start, end) (spaces, line breaks) deleted and a new paragraph mark
        inserted in their place (F-SRCDESC). Returns the new second paragraph or None."""
        pos, picked = 0, []
        for c, L in self._units(p):
            if pos < end and pos + L > start:
                picked.append((c, max(start, pos) - pos, min(end, pos + L) - pos, L))
            pos += L
        if not picked:
            return None
        runs = []
        for c, a, b, L in picked:
            runs.append(self._split_at_t(c, a, b) if c.tag == w('t') else self._isolate(c))
        last = None
        for r in runs:
            if r.getparent() is not p:
                return None                      # inside a hyperlink or field: leave to the editor
            dl = etree.Element(w('del'), {w('id'): self.rid(), w('author'): AUTHOR, w('date'): DATE})
            r.addprevious(dl); dl.append(r)
            for t in r.findall(w('t')):
                t.tag = w('delText')
            last = dl
        p2 = etree.Element(w('p'))
        ppr = p.find(w('pPr'))
        if ppr is not None:
            p2.append(copy.deepcopy(ppr))
        for sib in list(last.itersiblings()):
            p2.append(sib)
        p.addnext(p2)
        if ppr is None:
            ppr = etree.Element(w('pPr')); p.insert(0, ppr)
        rpr = ppr.find(w('rPr'))
        if rpr is None:
            rpr = etree.Element(w('rPr'))
            tail = [c for c in ppr if c.tag in (w('sectPr'), w('pPrChange'))]
            (tail[0].addprevious(rpr) if tail else ppr.append(rpr))
        rpr.insert(0, etree.Element(w('ins'), {w('id'): self.rid(), w('author'): AUTHOR, w('date'): DATE}))
        return p2

    def set_style(self, p, style):
        ppr = p.find(w('pPr'))
        if ppr is None:
            ppr = etree.Element(w('pPr')); p.insert(0, ppr)
        old = etree.Element(w('pPr'))
        for c in ppr:
            if c.tag not in (w('rPr'), w('sectPr'), w('pPrChange')):
                old.append(copy.deepcopy(c))
        ps = ppr.find(w('pStyle'))
        if ps is None:
            ps = etree.Element(w('pStyle')); ppr.insert(0, ps)
        ps.set(w('val'), style)
        chg = etree.SubElement(ppr, w('pPrChange'), {w('id'): self.rid(), w('author'): AUTHOR, w('date'): DATE})
        chg.append(old)

    def delete_mark(self, p):
        ppr = p.find(w('pPr'))
        if ppr is None:
            ppr = etree.Element(w('pPr')); p.insert(0, ppr)
        rpr = ppr.find(w('rPr'))
        if rpr is None:
            rpr = etree.Element(w('rPr'))
            tail = [c for c in ppr if c.tag in (w('sectPr'), w('pPrChange'))]
            (tail[0].addprevious(rpr) if tail else ppr.append(rpr))
        rpr.insert(0, etree.Element(w('del'), {w('id'): self.rid(), w('author'): AUTHOR, w('date'): DATE}))

    def anchor(self, p, cid, first=None, last=None):
        kids = [c for c in p if c.tag != w('pPr')]
        if not kids:
            kids = [etree.SubElement(p, w('r'))]
        first = first if first is not None else kids[0]
        last = last if last is not None else kids[-1]
        first.addprevious(etree.Element(w('commentRangeStart'), {w('id'): str(cid)}))
        end = etree.Element(w('commentRangeEnd'), {w('id'): str(cid)})
        last.addnext(end)
        ref = etree.Element(w('r'))
        rpr = etree.SubElement(ref, w('rPr'))
        etree.SubElement(rpr, w('rStyle'), {w('val'): 'CommentReference'})
        etree.SubElement(ref, w('commentReference'), {w('id'): str(cid)})
        end.addnext(ref)


def fold(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s) if not unicodedata.combining(c)).lower()


def main():
    ap = argparse.ArgumentParser()
    for k in ('unpacked', 'passages', 'glossary', 'log', 'skill_scripts'):
        ap.add_argument('--' + k, required=True)
    a = ap.parse_args()
    sys.path.insert(0, a.skill_scripts)
    from comment import add_comment

    unp = Path(a.unpacked)
    existing = set()   # Claude's comments already in the document (a re-run on the vetted copy): not added twice
    if (unp / 'word' / 'comments.xml').exists():
        for c in etree.parse(str(unp / 'word' / 'comments.xml')).getroot().findall(w('comment')):
            if c.get(w('author')) == AUTHOR:
                existing.add(re.sub(r'\s+', ' ', ' '.join(''.join(t.text or '' for t in q_.iter(w('t')))
                                                         for q_ in c.findall(w('p')))).strip())
    doc = Doc(unp / 'word' / 'document.xml')
    en = Doc(unp / 'word' / 'endnotes.xml')
    P = json.load(open(a.passages)); G = json.load(open(a.glossary))
    paras = list(doc.root.iter(w('p')))
    notes = {n.get(w('id')): n for n in en.root.findall(w('endnote'))}
    by_label = {p['label']: p for p in P['passages']}
    log = {'changes': [], 'flags': []}
    pending_comments = []

    def where(src):
        return (doc, paras[src[1]]) if src[0] == 'p' else (en, list(notes[src[1]].iter(w('p'))))

    note_refs = {r.get(w('id')): r.getparent() for r in doc.root.iter(w('endnoteReference'))}

    def flag(part, p, kind, rule, text, loc, first=None, last=None, critical=False):
        tag = 'CRITICAL' if critical else kind
        body = f'[Claude · {tag} · {rule}] {text}'
        if part is en:   # never anchor inside endnotes: use the reference mark in the body
            note = p
            while note is not None and note.tag != w('endnote'):
                note = note.getparent()
            ref_run = note_refs[note.get(w('id'))]
            body = f'[Claude · {tag} · {rule}] In endnote {loc}: {text}'
            part, p, first, last = doc, ref_run.getparent(), ref_run, ref_run
        pending_comments.append((part, p, first, last, body))
        log['flags'].append({'rule': rule, 'kind': kind, 'critical': critical, 'location': loc, 'text': text})

    def change(part, p, start, end, new, rule, loc, why, also_flag=False):
        old = part.text(p)[start:end]
        if part.replace(p, start, end, new):
            log['changes'].append({'rule': rule, 'location': loc, 'old': old, 'new': new, 'why': why,
                                   'class': 'obvious error (fixed + flagged)' if also_flag else 'formatting'})
            if also_flag:
                flag(part, p, 'corrected', rule, f'Corrected “{old}” → “{new}”. {why} Please confirm (accept or reject the tracked change).', loc)
            return True
        return False

    def first_para(src):
        part, q = where(src)
        return part, (q[0] if isinstance(q, list) else q)

    def pstyle(el):
        ps = el.find(f"{w('pPr')}/{w('pStyle')}")
        return ps.get(w('val')) if ps is not None else None

    # ---------------- formatting fixes (tracked) ----------------------------
    for p in P['passages']:   # F-HEAD2: chapter headings only
        if p.get('role') == 'chapter' and p.get('db_type') == 'translationHeader' and p['src'] and p['src'][0] == 'p':
            el = paras[p['src'][1]]
            old = pstyle(el)
            if old != 'Heading2':
                doc.set_style(el, 'Heading2')
                log['changes'].append({'rule': 'F-HEAD2', 'location': f"heading {p['label']}", 'old': old or '(no style)',
                                       'new': 'Heading2', 'why': 'Chapter heading must use the Heading 2 paragraph style.', 'class': 'formatting'})
    for p in P['passages']:   # F-LIST: every paragraph of a list
        if p.get('role') == 'list':
            for i in p.get('srcs', []):
                el = paras[i]
                old = pstyle(el)
                if old != 'ListParagraph':
                    doc.set_style(el, 'ListParagraph')
                    log['changes'].append({'rule': 'F-LIST', 'location': p['label'], 'old': old or '(no style)', 'new': 'ListParagraph',
                                           'why': 'Paragraph of a list without the List Paragraph style.', 'class': 'formatting'})

    def scope_paragraphs():
        seen = set()
        for p in P['passages']:
            if p['src'] is None:
                continue
            if p['src'][0] == 'p':
                for i in p.get('srcs') or [p['src'][1]]:
                    if i not in seen:
                        seen.add(i); yield doc, paras[i], p['label']
            else:
                for q in notes[p['src'][1]].iter(w('p')):
                    yield en, q, p['label']
        inbib = False
        for i, q in enumerate(paras):
            ps = q.find(f"{w('pPr')}/{w('pStyle')}")
            t = doc.text(q).strip().lower()
            if ps is not None and ps.get(w('val')) == 'Heading1':
                inbib = t.startswith('bibliography')
                if t.startswith('glossary'):
                    break
                continue
            if inbib and i not in seen:
                yield doc, q, 'bibliography'

    for part, q, loc in list(scope_paragraphs()):   # F-FOLIO / F-INVIS / F-APOS
        t = part.text(q)
        for m in reversed(list(re.finditer(r'\[F\.\d+\.[ab](\.)\]', t))):
            change(part, q, m.start(1), m.end(1), '', 'F-FOLIO', loc, 'Malformed folio marker (extra period).')
        t = part.text(q)
        for m in reversed(list(re.finditer(INVIS, t))):
            change(part, q, m.start(), m.end(), '', 'F-INVIS', loc, 'Invisible character (BOM / zero-width space).')
        t = part.text(q)
        for m in reversed(list(re.finditer("'", t))):
            change(part, q, m.start(), m.end(), '’', 'F-APOS', loc, 'Straight apostrophe → typographic ’ (house style; Tibetan ’a).')

    # ---------------- Toh-variant works (rules v3.3) ------------------------
    F = P.get('front') or {}
    if F.get('variant_work'):
        tl = F.get('toh_list')
        if tl and tl.get('fix') and tl.get('src'):        # F-TOHLIST
            q = paras[tl['src'][1]]
            change(doc, q, 0, len(doc.text(q)), tl['standard'], 'F-TOHLIST', 'Canonical Reference',
                   'Toh list in the standard form for a Toh-variant work (“Toh 772, Toh 907”).')
        ranges = {}                                        # variant letter -> (lo, hi) folio positions
        by_toh = {t: v for v, t in F.get('variants', {}).items()}
        for d in F.get('source_descriptions', []):
            if d.get('toh') in by_toh and d.get('start'):
                (a1, s1), (a2, s2) = d['start'].split('.'), d['end'].split('.')
                ranges[by_toh[d['toh']]] = (int(a1) * 2 + (s1 == 'b'), int(a2) * 2 + (s2 == 'b'))
        body_src = {i for p in P['passages'] if p['type'] in ('translation', 'colophon') and p['src'] and p['src'][0] == 'p'
                    for i in (p.get('srcs') or [p['src'][1]])}
        loose = re.compile(r'\[F(?:([xyzXYZ])|\.?(\d{2,4})(?=\.\d))?\.(\d+)\.([ab])\.?\]')
        for i in sorted(body_src):                          # F-FOLIOVAR
            q = paras[i]; label = next((p['label'] for p in P['passages'] if p['src'] == ['p', i]), f'p{i}')
            for m in reversed(list(loose.finditer(doc.text(q)))):
                v = m.group(1).lower() if m.group(1) else by_toh.get('toh' + m.group(2)) if m.group(2) else None
                if v is None:
                    pos = int(m.group(3)) * 2 + (m.group(4) == 'b')
                    hits = [k for k, (lo, hi) in ranges.items() if lo <= pos <= hi]
                    v = hits[0] if len(hits) == 1 else None
                if v is None:
                    flag(doc, q, 'context', 'C-MARKUP', f'Folio marker “{m.group(0)}” cannot be assigned to a Toh variant '
                         f'({", ".join(f"[F{k}…] = Toh {t[3:]}" for k, t in F["variants"].items())}). Add the variant letter.',
                         label, critical=True)
                    continue
                std = f'[F{v}.{m.group(3)}.{m.group(4)}]'
                if m.group(0) != std:
                    change(doc, q, m.start(), m.end(), std, 'F-FOLIOVAR', label,
                           f'Folio marker in the Toh-variant form ([F{v}…] = Toh {F["variants"][v][3:]}).')
        splits = {}                                         # F-SRCDESC (last: it adds a paragraph)
        for d in F.get('source_descriptions', []):
            if d.get('split_at'):
                splits.setdefault(d['src'][1], []).append(d['split_at'])
        for i, cuts in splits.items():
            q = paras[i]
            before = doc.text(q)
            for c0, c1 in sorted(cuts, reverse=True):
                q2 = doc.split_paragraph(q, c0, c1)
                if q2 is None:
                    flag(doc, q, 'context', 'C-SRCDESC', 'Put each source description in its own paragraph '
                         '(one per Toh); Claude could not split this paragraph automatically.', 'Canonical Reference')
                    break
            else:
                log['changes'].append({'rule': 'F-SRCDESC', 'location': 'Canonical Reference', 'old': before,
                                       'new': ' ¶ '.join(x['text'] for x in F['source_descriptions'] if x['src'] == ['p', i]),
                                       'why': 'One source description per Toh, each in its own paragraph (Toh-variant work).',
                                       'class': 'formatting'})

    # ---------------- glossary tables: mechanical fixes only ----------------
    body = doc.root.find(w('body'))
    gtables, current, in_g, glossary_head = {}, None, False, None
    for el in body.iter(w('p'), w('tbl')):
        if el.tag == w('p') and el.getparent() is body:
            ps = el.find(f"{w('pPr')}/{w('pStyle')}")
            t = doc.text(el).strip().lower()
            if ps is not None and ps.get(w('val')) == 'Heading1':
                if t.startswith('glossary'):
                    in_g = True; glossary_head = el
                current = TABLE_TYPES.get(t) if in_g else None
                if current:
                    gtables[current + '_heading'] = el
        elif el.tag == w('tbl') and current and current not in gtables:
            gtables[current] = el
    rows = {r['row']: r for r in G['rows']}

    def cell_paras(row_id, col):
        typ, i = row_id.rsplit('-', 1)
        tr = gtables[typ].findall(w('tr'))[int(i)]
        return tr.findall(w('tc'))[col].findall(w('p'))

    def cell_para(row_id, col):
        return cell_paras(row_id, col)[0]

    for rid_, r in rows.items():   # F-CELLBREAK
        for col in (0, 1, 4):
            ps = cell_paras(rid_, col)
            filled = [k for k, q in enumerate(ps) if doc.text(q).strip()]
            if len(filled) >= 2:
                before = ' | '.join(doc.text(q) for q in ps)
                for q in ps[filled[0]:filled[-1]]:
                    t = doc.text(q)
                    if re.search(r'[,;]$', t):        # a list of variants, one per line: keep a space after the comma
                        doc.replace(q, len(t), len(t), ' ')
                    doc.delete_mark(q)
                log['changes'].append({'rule': 'F-CELLBREAK', 'location': rid_, 'old': before,
                                       'new': ''.join(doc.text(q) + (' ' if k < filled[-1] and re.search(r'[,;]$', doc.text(q)) else '')
                                                      for k, q in enumerate(ps) if filled[0] <= k <= filled[-1]),
                                       'why': 'Term split across paragraphs inside one table cell; paragraphs merged.', 'class': 'formatting'})

    for rid_, r in rows.items():
        for col, key in ((0, 'wylie'), (1, 'sanskrit'), (4, 'translation'), (5, 'definition')):
            q = cell_para(rid_, col)
            if q is None:
                continue
            t = doc.text(q)
            for m in reversed(list(re.finditer(INVIS, t))):
                change(doc, q, m.start(), m.end(), '', 'F-INVIS', rid_, 'Invisible character (BOM / zero-width space).')
            t = doc.text(q)
            if key in ('wylie', 'sanskrit', 'translation'):
                for m in reversed(list(re.finditer(r'(?<=\S) {2,}(?=\S)', t))):
                    change(doc, q, m.start(), m.end(), ' ', 'F-SPACES', rid_, 'Multiple spaces inside a term.')
            t = doc.text(q)
            if key == 'wylie':
                for m in reversed(list(re.finditer("'", t))):
                    change(doc, q, m.start(), m.end(), '’', 'F-APOS', rid_, 'Straight apostrophe in Wylie → ’.')
                ql = ([x for x in cell_paras(rid_, col) if doc.text(x).strip()] or [q])[-1]   # last line of the cell
                t = doc.text(ql)
                m = re.search(r',\s*$', t)
                if m:
                    change(doc, ql, m.start(), m.end(), '', 'F-TRAILCOMMA', rid_, 'Trailing comma after the last Wylie variant.')
            if key == 'definition':
                if re.fullmatch(r'\s*Standard definition\s*', t):
                    end = len(t.rstrip())
                    change(doc, q, end, end, '.', 'F-STDDEF', rid_, '“Standard definition” normalised with final period.')
                t = doc.text(q)
                for m in reversed(list(re.finditer(r'\b(?:in|of|see|by)(?=[A-Z][a-z])', t))):
                    change(doc, q, m.end(), m.end(), ' ', 'F-SPACE', rid_, 'Missing space between words.')

    # ---------------- obvious errors (tracked + flagged) --------------------
    # O-TITLE: an italic form differing only by diacritics from a title spelling used >= 3 times
    forms = {}
    for p in P['passages']:
        for x in p['annotations']:
            if x.get('from_italic'):
                s = p['content'][x['start']:x['end']]
                if s[:1].isupper():
                    forms.setdefault(fold(s), {}).setdefault(s, []).append((p, x['type']))
    for key, fs in forms.items():
        if len(fs) < 2:
            continue
        canon = max(fs, key=lambda f: len(fs[f]))
        if len(fs[canon]) < 3 or not any(t == 'inline-title' for _, t in fs[canon]):
            continue
        for f, ps in fs.items():
            if f == canon:
                continue
            for p in {id(pp): pp for pp, _ in ps}.values():
                part, qs = where(p['src'])
                for q in (qs if isinstance(qs, list) else [qs]):
                    t = part.text(q)
                    for m in reversed(list(re.finditer(re.escape(f), t))):
                        change(part, q, m.start(), m.end(), canon, 'O-TITLE', p['label'],
                               f'Spelling differs from the {len(fs[canon])} other occurrences of this title.', also_flag=True)

    # ---------------- converter findings (markup, structure, styles, titles) --
    for f in P['findings']:
        if f['src'] is None:
            continue
        part, q = first_para(f['src'])
        flag(part, q, 'context', f['rule'], f['text'], f['label'], critical=f.get('critical', True))
    for rid_, r in rows.items():
        for ref in r.get('references', []):
            if not ref['standard']:
                rule = 'C-REF' if ref['tag'].lower().startswith('<ref') else 'C-MARKUP'
                flag(doc, cell_para(rid_, 5), 'glossary', rule,
                     f'“{ref["tag"]}” in the definition is not in the standard form “<Reference Toh N [note]>”.'
                     if rule == 'C-REF' else f'Unknown markup “{ref["tag"]}” in the definition.', rid_, critical=True)
    # placeholders: sponsorship (non-critical) vs other placeholders and template text (critical)
    for p in P['passages']:
        if p['src'] is None:
            continue
        c = p['content']
        part, q = first_para(p['src'])
        for m in SPONSOR_RE.finditer(c):
            flag(part, q, 'context', 'C-SPONSOR', SPONSOR_TEXT + f' (“{m.group(0)}”)', p['label'])
        rest = SPONSOR_RE.sub('', c)
        if PLACEHOLDER_RE.search(rest):
            flag(part, q, 'context', 'C-PLACEHOLDER',
                 f'Placeholder text “{PLACEHOLDER_RE.search(rest).group(0)}” must be replaced or removed before publication.',
                 p['label'], critical=True)
        tm = sorted({m.group(0) for m in TEMPLATE_RE.finditer(rest)})
        if tm:
            flag(part, q, 'context', 'C-TEMPLATE',
                 'Template text left in the document: ' + ', '.join(f'“{x}”' for x in tm) +
                 '. Replace it with the real text or delete the paragraph.', p['label'], critical=True)

    # ---------------- glossary structure (critical) -------------------------
    for s in G['structure']:
        q = paras[s['para']] if s.get('para') is not None else glossary_head
        if q is None:
            q = paras[0]
        flag(doc, q, 'glossary', 'G-STRUCT', s['issue'], s['where'], critical=True)

    # ---------------- context flags (comments only) -------------------------
    for wmsg in P['warnings']:
        m = re.match(r'([\w.]+): stanza with (\d+) lines', wmsg)
        if m and m.group(1) in by_label:
            lab, n = m.group(1), int(m.group(2))
            part, q = first_para(by_label[lab]['src'])
            if n == 1:
                flag(part, q, 'context', 'C-VERSE', 'This paragraph is styled as verse but has a single line. Prose styled as verse, or a one-line verse?', lab)
            else:
                flag(part, q, 'context', 'C-STANZA', f'Stanza has {n} lines (most stanzas have 4). Merged or split stanza, or intentionally irregular?', lab)
    if 'i.6' in by_label and 'Toh 3862' in by_label['i.6']['content']:
        part, q = first_para(by_label['i.6']['src'])
        flag(part, q, 'context', 'C-CITE', '“Madhyamakāvatāra, Toh 3862”: in the 84000 catalog Toh 3862 is the autocommentary (An Explanation of “Entering into the Middle Way”); the root verses are usually Toh 3861. Please check with the translator.', 'i.6')

    # ---------------- write comments + anchors -----------------------------
    kept = 0
    for part, q, first, last, body_ in pending_comments:
        if re.sub(r'\s+', ' ', body_).strip() in existing:
            kept += 1; continue
        cid, _, _ = add_comment(unp, body_, author=AUTHOR, initials=INITIALS)
        part.anchor(q, cid, first, last)
    doc.save(); en.save()
    log['existing_claude_comments_kept'] = kept
    json.dump(log, open(a.log, 'w'), ensure_ascii=False, indent=1)
    print('changes', len(log['changes']), 'flags', len(log['flags']), 'already in the document', kept,
          'critical', sum(f['critical'] for f in log['flags']))


if __name__ == '__main__':
    main()
