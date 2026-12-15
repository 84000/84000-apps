#!/usr/bin/env python3
"""Convert an 84000 translation .docx (translator template) into draft
`passages` + `passage_annotations` rows (JSON), front-matter metadata, markup findings and warnings.

v3 (2026-11-24), rules v3 (rules/formatting-rules.md) and the template mapping in
schema/template-mapping.md (worked example: 84000_Sample_text.docx):
- Paragraph styles -> block annotations (STYLE_MAP): Verse, Block, Block-Verse, Mantra,
  Mantra-Block, Mantra-Block-Verse, Trailer. Verse lines (soft breaks) are joined by one space;
  each `line` span includes its trailing space; one `line-group` per Verse paragraph.
- Headings: Word Heading n -> `heading` [{"heading-level":"h{n+1}"},{"heading-type":"section-title"}];
  typed `<level N heading>` at the start of a paragraph -> level N (beyond Word's Heading 9).
- Lists: consecutive list paragraphs -> ONE passage with a `list` span and `list-item` spans;
  deeper Word levels -> nested `list` inside the parent item ({"nesting": k}). Word's list format
  sets `list-item-style` on the `list`: bullets -> "dots", numbers -> "numbers", letters -> "letters",
  Roman numerals -> "roman_numerals" (Celso 2026-11-24; observed Toh 3808, Toh 12, Toh 1-2 i.53, Toh 4568-1 ap.). Word's numbers are not put in the text.
- Tables (body, back matter, endnotes) -> ONE passage: `table` > `table-body-row` >
  `table-body-header` (first row) / `table-body-data`; cells joined by one space.
- Character formatting: italics (auto-classified, N-ITALIC), small caps -> Unicode small capitals
  + span small-caps, bold -> span text-style text-bold, underline -> span text-style underline,
  hyperlinks -> `link` [{"href": …}].
- Front matter: List of Titles (9 fixed slots), Additional Titles, Canonical Reference,
  Tantra-warning checkbox -> `front` (titles / folio_annotations.source_description / works.restriction).
- Unchanged from v2: <q>…</q> -> blockquote; <break> -> leading-space; <Reference Toh …> -> reflink;
  heading-outline `parent`; passages.toh null; folio/bampo/endnote links resolved at ingest.

Usage: python3 -I docx_ingest.py input.docx --toh toh60 --work-xmlid UT22084-042-001 --out out.json
"""
import argparse, json, re, sys, zipfile, collections
from lxml import etree

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
RNS = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'

# ---- sentinels inside a raw (char, attrs) stream (private-use characters) ---
ENOTE = ''   # endnote reference
BR = ''      # soft line break
OPEN = ''    # open a structural span; attrs = {('open', type, json-content)}
CLOSE = ''   # close the innermost structural span
SEP = ''     # paragraph separator inside a cell / item (acts as one space)
SENTINELS = ENOTE + BR + OPEN + CLOSE + SEP


def o(typ, content=()):
    return (OPEN, frozenset({('open', typ, json.dumps(list(content), ensure_ascii=False))}))


C = (CLOSE, frozenset())


def wrap(raw, specs):
    """specs: [(type, content)] outer -> inner."""
    return [o(t, c) for t, c in specs] + raw + [C] * len(specs)


def heading_spec(level, htype='section-title'):
    return ('heading', [{'heading-level': f'h{level}'}, {'heading-type': htype}])


# Paragraph style (normalised name) -> structural annotations, outer -> inner.
STYLE_MAP = {
    'verse': [('line-group', [])],
    'block': [('blockquote', [])],
    'blockverse': [('blockquote', []), ('line-group', [])],
    'mantra': [('indent', [])],
    'mantrablock': [('indent', []), ('blockquote', [])],
    'mantrablockverse': [('indent', []), ('blockquote', []), ('line-group', [])],
    'trailer': [('trailer', [])],
}
PLAIN_STYLES = {'', 'normal', 'listparagraph', 'endnotetext', 'footnotetext', 'normalweb', 'nospacing',
                'bodytext', 'commenttext'}
SECTIONS = {  # Heading1 text (normalised) -> (section, label prefix, xmlId base, db type)
    'summary': ('summary', 's', 'summary', 'summary'),
    'acknowledgements': ('acknowledgment', 'ac', 'acknowledgment', 'acknowledgment'),
    'acknowledgments': ('acknowledgment', 'ac', 'acknowledgment', 'acknowledgment'),
    'introduction': ('introduction', 'i', 'introduction', 'introduction'),
    'the translation': ('translation', None, 'translation', 'translation'),
    'abbreviations': ('abbreviations', 'ab', 'abbreviations', 'abbreviations'),
    'appendix': ('appendix', 'ap', 'appendix', 'appendix'),
}
SKIP_SECTIONS = ('glossary', 'bibliography', 'terms', 'people', 'places', 'texts')  # other skills
FRONT_HEADINGS = {'list of titles': 'titles', 'additional titles': 'addtitles', 'canonical reference': 'canon'}
TITLE_SLOTS = [  # fixed order (Celso, comment on the template)
    ('Main Title Tibetan Wylie', 'eft:mainTitle', 'Bo-Ltn'), ('Main Title Tibetan', 'eft:mainTitle', 'bo'),
    ('Main Title English', 'eft:mainTitle', 'en'), ('Main Title Sanskrit', 'eft:mainTitle', 'Sa-Ltn'),
    ('Long Title Tibetan', 'eft:longTitle', 'bo'), ('Long Title Tibetan Wylie', 'eft:longTitle', 'Bo-Ltn'),
    ('Long Title English', 'eft:longTitle', 'en'), ('Long Title Sanskrit', 'eft:longTitle', 'Sa-Ltn'),
    ('Chinese Title', 'eft:otherTitle', 'zh'),
]
PLACEHOLDER_HEADING = re.compile(r'placeholder heading', re.I)
CHAPTER_RE = re.compile(r'^(?:Chapter\s+(\d+)(?:\s*[:.]\s*(.+))?|(Prologue|Epilogue))\s*$')
LEVEL_TAG = re.compile(r'^\s*<level\s+(\d+)\s+heading>\s*', re.I)
REF_STD = r'<Reference Toh (\d+[a-z]?(?:-\d+[a-z]?)?)(?:\s+([^<>]*?))?\s*>'
MARKER_RE = re.compile(
    r'\[F(?:[xyzXYZ]|\.?\d{2,4}(?=\.\d))?\.(\d+)\.([ab])\.?\]'   # 1,2 folio [F.12.a]; Toh-variant [Fx.12.a] and loose forms (F-FOLIOVAR)
    r'|\[B(\d+)\]'                             # 3   bampo  [B3]
    r'|(<break>)'                              # 4   break
    r'|<(/?)q>'                                # 5   quote open/close
    r'|' + REF_STD.replace('(\\d', '(?P<toh>\\d', 1).replace('(?:\\s+([^<>]*?))', '(?:\\s+(?P<note>[^<>]*?))', 1)
)
ANGLE_RE = re.compile(r'<[^<>\n]{0,120}>')
SQUARE_MARKER_RE = re.compile(r'\[(?:F[xyz]?\.|B\d)[^\]\n]{0,30}\]')
KNOWN_SQUARE = re.compile(r'\[F[xyz]?\.\d+\.[ab]\.?\]|\[B\d+\]$')
# Toh-variant works (rules v3.3, design/toh-variant-works.md)
VARIANT_LETTERS = 'xyz'
LOOSE_FOLIO_RE = re.compile(r'\[F(?:([xyzXYZ])|\.?(\d{2,4})(?=\.\d))?\.(\d+)\.([ab])\.?\]')   # [F.n.a] [Fx…] [FX…] [F772.n.a] [F.772.n.a]
TOH_LIST_RE = re.compile(r'Toh\.?\s*\d+[a-z]?(?:\s*(?:,|/|;|&|and)\s*(?:Toh\.?\s*)?\d+[a-z]?)*', re.I)
SRCDESC_SPLIT = re.compile(r'\s*(?=Deg[ée]\s+(?:Kangyur|Tengyur)\b)')
SRCDESC_RE = re.compile(r'Degé (Kangyur|Tengyur), vol\. (\d+) \(([^()]+)\), folios (\d+)\.([ab])\s*[–-]\s*(\d+)\.([ab])')


def toh_key(t):
    m = re.match(r'(?:toh)?(\d+)', t)
    return (int(m.group(1)) if m else 0, t)


def fpos(n, side):
    return int(n) * 2 + (side == 'b')
BODY_SECTIONS = ('translation', 'colophon')   # folio/bampo milestones are converted only here (N-FOLIO)
SYM = {('wingdings', 'F0E0'): '→', ('wingdings', 'F0E8'): '→', ('symbol', 'F0AE'): '→'}
SMALLCAPS = dict(zip('abcdefghijklmnopqrstuvwxyz', 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ'))
INLINE = {  # attr -> (type, content)
    'small_caps': ('span', [{'text-style': 'small-caps'}]),
    'bold': ('span', [{'text-style': 'text-bold'}]),       # observed: Toh 1183 1.1.7
    'underline': ('span', [{'text-style': 'underline'}]),  # observed: Toh 354 n.18
}


def norm(name):
    return re.sub(r'[^a-z0-9]', '', (name or '').lower())


def on(rpr, tag):
    e = rpr.find(W + tag) if rpr is not None else None
    return e is not None and e.get(W + 'val') not in ('0', 'false', 'none')


def load_rels(z, part):
    try:
        root = etree.fromstring(z.read(part))
    except KeyError:
        return {}
    return {r.get('Id'): r.get('Target') for r in root}


def chars(p, rels=None):
    """(char, attrs) for a paragraph; endnote refs / soft breaks as sentinels."""
    out, open_comments = [], set()
    for r in p.iter(W + 'r', W + 'commentRangeStart', W + 'commentRangeEnd'):
        if r.tag == W + 'commentRangeStart':
            open_comments.add(r.get(W + 'id')); continue
        if r.tag == W + 'commentRangeEnd':
            open_comments.discard(r.get(W + 'id')); continue
        rpr = r.find(W + 'rPr')
        rs = rpr.find(W + 'rStyle') if rpr is not None else None
        link = None
        par = r.getparent()
        if par.tag == W + 'hyperlink':
            href = (rels or {}).get(par.get(RNS + 'id'), '') or ''
            if par.get(W + 'anchor'):
                href += '#' + par.get(W + 'anchor')
            link = href or None
        attrs = frozenset([a for a, ok in (
            ('italic', on(rpr, 'i')), ('small_caps', on(rpr, 'smallCaps')),
            ('bold', on(rpr, 'b')), ('underline', on(rpr, 'u')),
            ('h2char', rs is not None and rs.get(W + 'val') == 'Heading2Char'),
        ) if ok] + ([('link', link)] if link else []) + [('comment', c) for c in open_comments])
        for c in r:
            if c.tag == W + 't':
                out += [(ch, attrs) for ch in (c.text or '')]
            elif c.tag == W + 'tab':
                out.append(('\t', attrs))
            elif c.tag == W + 'br' and c.get(W + 'type') in (None, 'textWrapping'):
                out.append((BR, attrs))
            elif c.tag == W + 'cr':
                out.append((BR, attrs))
            elif c.tag == W + 'sym':
                out.append((SYM.get(((c.get(W + 'font') or '').lower(), (c.get(W + 'char') or '').upper()), '�'), attrs))
            elif c.tag == W + 'endnoteReference':
                out.append((ENOTE, frozenset({'n' + c.get(W + 'id')})))
    return out


def plain(raw):
    return ''.join(' ' if c in (BR, SEP) else c for c, _ in raw if c not in (ENOTE, OPEN, CLOSE))


class Outline:
    """Heading-outline ids: base id plus one `-n` segment per level below the section heading."""

    def __init__(self, work):
        self.work, self.base, self.levels, self.counts = work, None, [], collections.Counter()

    def start(self, base):
        self.base, self.levels, self.counts = base, [], collections.Counter()
        return self.id()

    def sub(self, depth):
        """depth 1 = first level below the section heading."""
        lv = self.levels[:depth - 1]
        while len(lv) < depth - 1:
            lv.append(1)
        self.counts[tuple(lv)] += 1
        self.levels = lv + [self.counts[tuple(lv)]]
        return self.id()

    def seg(self):
        return '-'.join(str(n) for n in self.levels)

    def id(self):
        return f'{self.work}-{self.base}' + ''.join(f'-{n}' for n in self.levels)


class Builder:
    def __init__(self, toh):
        self.toh, self.passages, self.notes_order, self.warn = toh, [], [], []
        self.findings = []           # pre-ingest flags raised by the converter
        self.pending = []            # point annotations waiting for the next passage
        self.quote_open = False
        self.cur_src = None          # ('p', paragraph index in document.xml) or ('n', endnote id)
        self.section = None
        self.first_folio = None      # first folio marker in the translation body (C-FOLIOVAR anchor)

    def warnf(self, msg):
        self.warn.append(msg)

    def finding(self, rule, label, text, critical=True, src=None):
        self.findings.append({'rule': rule, 'src': src or self.cur_src, 'label': label, 'text': text,
                              'critical': critical})

    def scan_markup(self, s, label):
        for m in ANGLE_RE.finditer(s):
            t = m.group(0)
            if t in ('<break>', '<q>', '</q>') or re.fullmatch(REF_STD, t):
                continue
            if t.lower().startswith('<ref'):
                self.finding('C-REF', label, f'“{t}” is not in the standard form “<Reference Toh N [note]>”.')
            elif re.fullmatch(r'<level\s+\d+\s+heading>', t, re.I):
                self.finding('C-HEADTAG', label, f'“{t}” must start its own paragraph, followed by the heading text '
                                                 '(it sets a heading level beyond Heading 9).')
            else:
                self.finding('C-MARKUP', label, f'Unknown markup “{t}”: no conversion rule.')
        for m in SQUARE_MARKER_RE.finditer(s):
            if not KNOWN_SQUARE.fullmatch(m.group(0)):
                self.finding('C-MARKUP', label, f'Malformed milestone “{m.group(0)}”.')

    def add(self, ptype, label, parent, raw, xmlid=None, db_type=None, db_label='=', role=None, srcs=None):
        """raw = list of (char, attrs) incl. structural sentinels. Returns passage dict or None if empty."""
        s = ''.join(c for c, _ in raw)
        self.scan_markup(''.join(' ' if c in (BR, SEP) else c for c in s if c not in (ENOTE, OPEN, CLOSE)), label)
        pend, self.pending, carry = self.pending, [], []
        anns, content, attr_runs = [], [], []
        struct, stack, lines, lg_start = [], [], [], None
        skip = {m.start(): m for m in MARKER_RE.finditer(s)}
        milestones = self.section in BODY_SECTIONS

        def trim(floor=0):
            while len(content) > floor and content[-1] == ' ':
                content.pop(); attr_runs.pop()

        def space():
            if content and content[-1] != ' ':
                content.append(' '); attr_runs.append((len(content) - 1, frozenset()))

        i = 0
        while i < len(s):
            if i in skip and not (skip[i].group(1) or skip[i].group(3)) or (i in skip and milestones):
                m = skip[i]; pos = len(content); t = m.group(0)
                if m.group(1):
                    if t.endswith('.]'):
                        self.warnf(f'{label}: malformed folio {t!r}')
                    lm = LOOSE_FOLIO_RE.fullmatch(t)
                    var = (lm.group(1).lower() if lm.group(1) else 'toh' + lm.group(2) if lm.group(2) else None) if lm else None
                    if var and not (len(var) == 1 and t.startswith('[F' + var + '.')):
                        var = 'loose:' + var            # non-standard form: F-FOLIOVAR rewrites it in pre-ingest
                    anns.append((pos, pos, 'folio', {'folio': f'F.{m.group(1)}.{m.group(2)}', 'variant': var}))
                    if self.first_folio is None:
                        self.first_folio = {'src': self.cur_src, 'label': label, 'marker': t}
                elif m.group(3):
                    anns.append((pos, pos, 'bampo', {'bampo': int(m.group(3))}))
                elif m.group(4):
                    carry.append((0, 0, 'leading-space', []))         # N-BREAK
                elif t.endswith('q>'):
                    anns.append((pos, pos, 'quote_end' if m.group(5) else 'quote_start', {}))
                else:                                                # N-REF
                    trim()
                    pos = len(content); ws = pos
                    while ws > 0 and content[ws - 1] != ' ':
                        ws -= 1
                    we = pos                                         # anchor = the word, without
                    while we > ws and not (content[we - 1].isalnum() or content[we - 1] == '’'):
                        we -= 1                                      # surrounding punctuation
                    while ws < we and not (content[ws].isalnum() or content[ws] == '’'):
                        ws += 1
                    pos = we if we > ws else pos
                    if ws == pos:
                        self.warnf(f'{label}: <Reference> with no preceding word')
                    anns.append((ws, pos, 'reflink', {'target': 'toh' + m.group('toh'),
                                                       'text': t[1:-1].strip(), 'note': m.group('note') or ''}))
                i = m.end(); continue
            ch, at = raw[i]
            if ch == ENOTE:
                nid = next(iter(at))[1:]
                self.notes_order.append(nid)
                anns.append((len(content), len(content), 'endnote_link', {'endnote_id': nid}))
                i += 1; continue
            if ch == OPEN:
                (_, typ, cont), = at
                space()
                stack.append((typ, len(content), json.loads(cont)))
                if typ == 'line-group':
                    lg_start = len(content)
                i += 1; continue
            if ch == CLOSE:
                typ, st, cont = stack.pop()
                trim(st)
                if typ == 'line-group' and lg_start is not None:
                    if len(content) > lg_start:
                        space(); lines.append((lg_start, len(content)))
                    lg_start = None
                elif len(content) > st:
                    space()
                struct.append((st, max(st, len(content)), typ, cont))
                i += 1; continue
            if ch == BR:
                trim()
                if lg_start is not None:
                    if len(content) > lg_start:
                        space(); lines.append((lg_start, len(content))); lg_start = len(content)
                else:
                    space()
                i += 1; continue
            if ch in (' ', '\t', SEP):
                if not content or content[-1] == ' ':
                    i += 1; continue
                ch, at = ' ', (frozenset() if ch == SEP else at)
            if 'small_caps' in at:
                ch = SMALLCAPS.get(ch, ch)
            content.append(ch)
            attr_runs.append((len(content) - 1, at))
            i += 1
        text = ''.join(content).rstrip(' ')
        n = len(text)
        # quote pairing (C-QUOTE on malformed)
        qs, q_start = [], (0 if self.quote_open else None)
        for a, b, t, c in sorted(anns, key=lambda x: x[0]):
            if t == 'quote_start':
                if q_start is not None:
                    self.finding('C-QUOTE', label, 'Nested or repeated “<q>” (a quotation is already open).')
                q_start = a
            elif t == 'quote_end':
                if q_start is None:
                    self.finding('C-QUOTE', label, '“</q>” without a matching “<q>”.')
                else:
                    qs.append((q_start, min(a, n), 'q-blockquote', []))
                q_start = None
        if not text.strip():
            self.quote_open = q_start is not None
            self.pending = pend + [x for x in anns if x[2] not in ('quote_start', 'quote_end', 'reflink')] + carry
            return None
        if q_start is not None:
            qs.append((q_start, n, 'q-blockquote', [])); self.quote_open = True
        else:
            self.quote_open = False
        qs = [q for q in qs if q[1] > q[0]]
        anns = [(min(a, n), min(b, n), t, c) for a, b, t, c in anns if t not in ('quote_start', 'quote_end')] + qs
        # inline character formatting
        keys = {k for _, at in attr_runs for k in at if k in ('italic', 'small_caps', 'bold', 'underline')
                or (isinstance(k, tuple) and k[0] in ('link', 'comment'))}
        for attr in sorted(keys, key=str):
            start = last = None
            for idx, at in attr_runs:
                if idx >= n: break
                has = attr in at
                if has and start is None: start = idx
                if not has and start is not None and text[idx] != ' ':
                    anns.append((start, last + 1, attr, {})); start = None
                if has: last = idx
            if start is not None: anns.append((start, last + 1, attr, {}))
        out = []
        for a, b, t, c in anns:
            if t in INLINE:
                t, c = INLINE[t]
            elif isinstance(t, tuple) and t[0] == 'comment':
                t, c = 'word_comment', {'comment_id': t[1]}
            elif isinstance(t, tuple):
                t, c = 'link', [{'href': t[1]}]
            out.append((a, b, t, c))
        struct = [(min(a, n), min(b, n), t, c) for a, b, t, c in struct]
        # bold is part of the look of headings and table header rows: not an annotation there
        styled = sorted((a, b) for a, b, t, _ in struct if t in ('heading', 'table-body-header'))
        def covered(a, b):
            for x, y in styled:
                if x <= a < y:
                    a = y
            return a >= b
        out = [x for x in out if not (x[3] == INLINE['bold'][1] and covered(x[0], x[1]))]
        lines = [(min(a, n), min(b, n), 'line', []) for a, b in lines]
        anns = [(0, 0, t, c) for _, _, t, c in pend] + struct + lines + out
        anns.sort(key=lambda x: (x[0], -x[1]))
        self.pending = carry
        p = {'sort': len(self.passages) + 1, 'label': label, 'type': ptype,
             'db_type': db_type or ptype, 'db_label': label if db_label == '=' else db_label,
             'role': role, 'src': self.cur_src, 'srcs': srcs or ([self.cur_src[1]] if self.cur_src and self.cur_src[0] == 'p' else []),
             'xmlId': xmlid, 'parent': parent, 'toh': None, 'content': text,
             'annotations': [dict({'type': 'blockquote', 'from_q': True} if t == 'q-blockquote' else {'type': t},
                                  start=a, end=b, content=c) for a, b, t, c in anns]}
        self.passages.append(p)
        return p


# ---- lists and tables -------------------------------------------------------
class Numbering:
    def __init__(self, z):
        self.fmt = {}
        try:
            root = etree.fromstring(z.read('word/numbering.xml'))
        except KeyError:
            return
        absn = {a.get(W + 'abstractNumId'): a for a in root.findall(W + 'abstractNum')}
        for n in root.findall(W + 'num'):
            a = absn.get(n.find(W + 'abstractNumId').get(W + 'val'))
            if a is None:
                continue
            for lv in a.findall(W + 'lvl'):
                g = lambda tag: (lv.find(W + tag).get(W + 'val') if lv.find(W + tag) is not None else None)
                self.fmt[(n.get(W + 'numId'), int(lv.get(W + 'ilvl')))] = (g('numFmt') or 'decimal', g('lvlText') or '', int(g('start') or 1))

    def item(self, num_id, lvl):
        """Return Word's numFmt for this list level (bullet, decimal, lowerLetter, …)."""
        return self.fmt.get((num_id, lvl), ('bullet', '', 1))[0]


ITEM_STYLE = {'bullet': 'dots', 'none': 'dots', 'decimal': 'numbers', 'decimalZero': 'numbers',
              'lowerLetter': 'letters', 'upperLetter': 'letters',
              'lowerRoman': 'roman_numerals', 'upperRoman': 'roman_numerals'}   # observed: Toh 4568-1 ap.


def numpr(p):
    n = p.find(f'{W}pPr/{W}numPr')
    if n is None:
        return None
    nid = n.find(W + 'numId'); il = n.find(W + 'ilvl')
    nid = nid.get(W + 'val') if nid is not None else None
    if nid in (None, '0'):
        return None
    return nid, int(il.get(W + 'val')) if il is not None else 0


def list_raw(paras, numbering, rels):
    """Consecutive list paragraphs -> list / list-item structure (nested by Word level).
    `list` content: [{"list-spacing":"horizontal"}, {"list-item-style": dots|numbers|letters|roman_numerals}, {"nesting": k}]
    (nesting only on sub-lists; k = 1 for the first sub-level), as in Toh 1-2 i.53."""
    raw, stack = [], []          # stack of Word levels with an open list
    for p in paras:
        nid, lvl = numpr(p) or ('0', 0)
        fmt = numbering.item(nid, lvl)
        while stack and stack[-1] > lvl:
            raw += [C, C]; stack.pop()                     # close item + list
        if stack and stack[-1] == lvl:
            raw.append(C)                                  # close previous item
        else:
            cont = [{'list-spacing': 'horizontal'}, {'list-item-style': ITEM_STYLE.get(fmt, 'dots')}]
            if stack:
                cont.append({'nesting': len(stack)})
            raw.append(o('list', cont)); stack.append(lvl)
        raw.append(o('list-item'))
        raw += chars(p, rels)
    raw += [C, C] * len(stack)
    return raw


def table_raw(tbl, rels, header_row=True):
    raw = [o('table')]
    for r, tr in enumerate(tbl.findall(W + 'tr')):
        raw.append(o('table-body-row'))
        for tc in tr.findall(W + 'tc'):
            raw.append(o('table-body-header' if (r == 0 and header_row) else 'table-body-data'))
            for k, p in enumerate(tc.findall(W + 'p')):
                if k:
                    raw.append((SEP, frozenset()))
                raw += chars(p, rels)
            raw.append(C)
        raw.append(C)
    raw.append(C)
    return raw


# ---- italic classification --------------------------------------------------
IAST = set('āīūṛṝḷḹṃṁḥṅñṭḍṇśṣĀĪŪṚṜḶṂḤṄÑṬḌṆŚṢ')
WYLIE_CLUSTER = re.compile(r"(?:^|\s)(?:[bdgm]?[rls]?[kgcjtdpbmnzsyrlh]{1,2}[yrw]?)?(?:bs|rg|rgy|sk|dk|mkh|gz|bz|rd|lt|sng|mng|zh|tsh|dz|ny|br|bk|gr|dr|sg|sm|rn|rj|’)")
COMMON_EN = set('a an the of and or to in on for from as is be not up by with all at its'.split())
EMPH = [{'text-style': 'emphasis'}]


def classify_italic(text, ptype, before, after):
    """Return (ann_type, content, confidence 'high'|'doubt')."""
    t = text.strip()
    words = t.split()
    has_iast = any(ch in IAST for ch in t)
    wylie_tokens = bool(words) and all(re.fullmatch(r"[a-z’'+]+", w) and re.search(r'[aeiou]', w) for w in words)
    cluster = bool(WYLIE_CLUSTER.search(' ' + t)) or '’' in t or '+' in t
    reading_ctx = re.search(r'(Reading|instead of|reads?|read as|misprints|addition of|an additional|Tib\.|have|gives|explains|could)\s*$', before) \
        or re.match(r'\s*\(“', after)
    wylie_ok = not (ptype == 'translation' and re.search(r"’s\b", t))
    capital = t[:1].isupper()
    content_words = [w for w in words if w.lower() not in COMMON_EN]
    titlecase = len(words) >= 2 and sum(w[:1].isupper() for w in content_words) >= max(1, len(content_words) - 1)
    after_title_paren = re.search(r'\(\s*$', before) is not None
    if re.search(r'Pali:?\s*$', before):
        return 'span', [{'text-style': 'foreign'}, {'lang': 'Pi-Ltn'}], 'doubt'
    if wylie_ok and not has_iast and wylie_tokens and (cluster or reading_ctx) and len(t) > 1:
        conf = 'high' if (reading_ctx or cluster) and ptype != 'translation' else 'doubt'
        return 'span', [{'text-style': 'foreign'}, {'lang': 'Bo-Ltn'}], conf
    if capital and titlecase:
        conf = 'high' if ptype in ('introduction', 'summary', 'end-notes', 'acknowledgment') else 'doubt'
        return 'inline-title', [{'lang': 'en'}], conf
    if capital and len(words) == 1 and after_title_paren:
        return 'inline-title', [{'lang': 'Sa-Ltn'}], 'high'
    if has_iast:
        if capital:
            return 'inline-title', [{'lang': 'Sa-Ltn'}], 'doubt'
        return 'span', [{'text-style': 'foreign'}, {'lang': 'Sa-Ltn'}], 'high' if len(words) <= 3 or reading_ctx else 'doubt'
    if len(t) == 1:
        return 'span', [{'text-style': 'foreign'}, {'lang': 'Sa-Ltn'}], 'doubt'
    if wylie_tokens and ptype != 'translation' and not all(w in COMMON_EN for w in words) \
            and not re.fullmatch(r'(in|un|non|element)', t):
        return 'span', [{'text-style': 'foreign'}, {'lang': 'Bo-Ltn'}], 'doubt'
    if capital and len(words) == 1:
        return 'span', EMPH, 'doubt'
    return 'span', EMPH, 'high' if ptype == 'translation' else 'doubt'


def classify_passage_italics(p, items):
    c = p['content']; out = []
    for a in p['annotations']:
        if a['type'] != 'italic':
            out.append(a); continue
        s, e = a['start'], a['end']
        while s < e and not (c[s].isalnum() or c[s] in '’'): s += 1
        while e > s and not (c[e - 1].isalnum() or c[e - 1] in '’'): e -= 1
        if s >= e:
            continue                                                   # punctuation-only italic: drop
        typ, content, conf = classify_italic(c[s:e], p['type'], c[max(0, s - 30):s], c[e:e + 30])
        ann = {'type': typ, 'start': s, 'end': e, 'content': content, 'from_italic': True}
        out.append(ann)
        items.append({'text': c[s:e], 'conf': conf, 'ann': ann, 'guess': (typ, content)})
    p['annotations'] = out


def settle_italics(items):
    """A text classified with confidence once is settled everywhere; any remaining doubt -> emphasis (N-ITALIC)."""
    settled = {}
    for it in items:
        if it['conf'] == 'high':
            settled.setdefault(it['text'], it['guess'])
    fallback = 0
    for it in items:
        if it['conf'] == 'high':
            continue
        typ, cont = settled.get(it['text'], ('span', EMPH))
        if it['text'] not in settled:
            fallback += 1
        it['ann']['type'], it['ann']['content'] = typ, cont
    return fallback


def single_chapter_labels(b):
    """A translation without chapter headings is chapter 1: passages 1.1, 1.2 …, body title `1.`
    (as in production, e.g. Toh 772 / 907). Without this its passages took `c.N` and clashed with the colophon."""
    if any(p['role'] == 'chapter' and p['db_type'] == 'translationHeader' for p in b.passages):
        return
    for p in b.passages:
        if p['type'] == 'translation' and p['label'].startswith('c.') and p['role'] is None:
            p['label'] = '1.' + p['label'][2:]
            if p['db_label'] and p['db_label'].startswith('c.'):
                p['db_label'] = '1.' + p['db_label'][2:]
        elif p['role'] == 'body-title':
            p['db_label'] = '1.'


def variant_checks(b, front, meta):
    """Toh list (S-TOH / S-TOHVAR / F-TOHLIST) and source descriptions (F-SRCDESC / C-SRCDESC)."""
    tohs, target = front['tohs'], front['target_tohs']
    front['variant_work'] = len(tohs) > 1 or len(target) > 1
    order = tohs if len(tohs) > 1 else target
    front['variants'] = {VARIANT_LETTERS[i]: t for i, t in enumerate(order[:3])} if front['variant_work'] else {}
    tl = front['toh_list']
    src = tl['src'] if tl else None
    if not tohs:
        b.finding('S-TOH', 'Canonical Reference', 'No Toh number found under Canonical Reference.', src=src)
    elif not set(tohs) & set(target):
        b.finding('S-TOH', 'Canonical Reference', f'The document says “{tl["text"]}” but the target work is '
                  f'{", ".join(target)}. Check the document and the target work.', src=src)
    elif front['variant_work'] and set(tohs) != set(target):
        b.finding('S-TOHVAR', 'Canonical Reference',
                  f'The Canonical Reference lists {", ".join(tohs)}, but in the live database the target work holds '
                  f'{", ".join(target)} (works.toh). The Tohs must be merged on a single work before ingest.', src=src)
    if tl and front['variant_work'] and tl['text'] != tl['standard']:
        front['toh_list']['fix'] = True             # F-TOHLIST, applied by preingest_docx
    if not front['variant_work']:
        return
    # source descriptions: one per Toh, own paragraph
    sds = front['source_descriptions']
    exp = meta.get('folios') or {}
    used = set()
    for d in sds:
        m = SRCDESC_RE.fullmatch(d['text'])
        d['toh'] = None
        if not m:
            d['problem'] = 'not of the form “Degé Kangyur, vol. N (section, letter), folios A–B”'
            continue
        vol, lo, hi = int(m.group(2)), (int(m.group(4)), m.group(5)), (int(m.group(6)), m.group(7))
        d.update(volume=vol, start=f'{lo[0]}.{lo[1]}', end=f'{hi[0]}.{hi[1]}')
        for t in order:
            e = exp.get(t)
            if e and t not in used and int(e['volume']) == vol and e['start'] == d['start'] and e['end'] == d['end']:
                d['toh'] = t; used.add(t); break
    for d, t in zip([d for d in sds if 'problem' not in d], order):    # fall back to order
        if d['toh'] is None and t not in used and not exp.get(t):
            d['toh'] = t; used.add(t)
    for d in sds:
        if d['toh'] is None and 'problem' not in d:
            d['problem'] = 'its volume and folio range match no Toh of this work (folio_annotations)'
    problems = [f'“{d["text"]}”: {d["problem"]}' for d in sds if d.get('problem')]
    missing = [t for t in order if t not in used]
    if missing:
        problems.append('no source description for ' + ', '.join('Toh ' + t[3:] for t in missing))
    if problems:
        b.finding('C-SRCDESC', 'Canonical Reference', 'Source descriptions: ' + '; '.join(problems) +
                  '. That Toh’s current source description will be kept at ingest.', critical=False,
                  src=sds[0]['src'] if sds else src)


def folio_variant_check(b, front):
    """C-FOLIOVAR: translation-body folio markers present for only some variants."""
    if not front['variant_work']:
        return
    have = collections.Counter()
    by_toh = {t: v for v, t in front['variants'].items()}
    for p in b.passages:
        if p['type'] in BODY_SECTIONS:
            for a in p['annotations']:
                if a['type'] == 'folio':
                    v = a['content'].get('variant') or ''
                    v = v[6:] if v.startswith('loose:') else v
                    have[by_toh.get(v, v) or None] += 1
    front['folio_markers_by_variant'] = {k or 'none': v for k, v in have.items()}
    letters = [v for v in front['variants'] if have.get(v)]
    if not b.first_folio or not letters:
        return
    absent = [v for v in front['variants'] if not have.get(v)]
    if absent:
        given = ', '.join('Toh ' + front['variants'][v][3:] for v in letters)
        add = '; '.join(f'Toh {front["variants"][v][3:]} as [F{v}.n.a]' for v in absent)
        b.finding('C-FOLIOVAR', b.first_folio['label'],
                  f'Folio markers are given for {given} only. Add the folio markers for {add}. This is best done in '
                  'the editor after the ingest, but may also be done in this document before it.',
                  critical=False, src=b.first_folio['src'])


def blocks(body):
    for el in body:
        if el.tag in (W + 'p', W + 'tbl'):
            yield el
        elif el.tag == W + 'sdt':
            yield from blocks(el.find(W + 'sdtContent'))


def run(path, toh, work, meta=None):
    """toh: the target's Toh(s), e.g. 'toh60' or 'toh772,toh907' (production works.toh).
    meta (optional, Toh-variant works): {'folios': {toh: {'volume', 'start', 'end'}}} from the work-level
    folio_annotations rows, read-only."""
    meta = meta or {}
    target_tohs = sorted({t.strip() for t in toh.split(',') if t.strip()}, key=toh_key)
    z = zipfile.ZipFile(path)
    doc = etree.fromstring(z.read('word/document.xml'))
    for bad in ('ins', 'del', 'moveFrom', 'moveTo'):
        if doc.find(f'.//{W}{bad}') is not None:
            sys.exit(f'Document contains tracked changes (w:{bad}); accept/reject them first.')
    stx = etree.fromstring(z.read('word/styles.xml'))
    sname = {s.get(W + 'styleId'): s.find(W + 'name').get(W + 'val') for s in stx.findall(W + 'style')
             if s.find(W + 'name') is not None}
    rels = load_rels(z, 'word/_rels/document.xml.rels')
    rels_en = load_rels(z, 'word/_rels/endnotes.xml.rels')
    numbering = Numbering(z)

    def style(p):
        s = p.find(f'{W}pPr/{W}pStyle')
        sid = s.get(W + 'val') if s is not None else ''
        return sid, norm(sname.get(sid, sid))

    def heading_level(nst):
        m = re.fullmatch(r'heading(\d)', nst)
        return int(m.group(1)) if m else None

    def is_list(p):
        return numpr(p) is not None or style(p)[1] == 'listparagraph'

    b = Builder(toh)
    ol = Outline(work)
    all_paras = list(doc.iter(W + 'p'))
    pindex = {id(p): i for i, p in enumerate(all_paras)}
    items = list(blocks(doc.find(W + 'body')))
    section = prefix = chapter = None; counter = 0
    parent = None; meta = {}; front = {'titles': [], 'other_titles': [], 'title_placeholders': [],
                                       'canonical_reference': None, 'source_description': None, 'restriction': None,
                                       'tohs': [], 'target_tohs': target_tohs, 'toh_list': None, 'source_descriptions': [],
                                       'variants': {}, 'variant_work': False}
    fmode = None; title_slot = 0; dbsec = None; started = False
    unmapped = collections.Counter()

    def body_wrappers(el, lbl):
        sid, nst = style(el)
        if nst in STYLE_MAP:
            return STYLE_MAP[nst]
        if nst not in PLAIN_STYLES and not heading_level(nst):
            unmapped[sname.get(sid, sid)] += 1
            if unmapped[sname.get(sid, sid)] == 1:
                b.finding('C-STYLE', lbl, f'Paragraph style “{sname.get(sid, sid)}” has no mapping; it will be imported '
                                          'as a plain paragraph. Use Verse, Block, Block-Verse, Mantra, Mantra-Block, '
                                          'Mantra-Block-Verse or Trailer if a special layout is intended.', critical=False)
        return []

    k = 0
    while k < len(items):
        el = items[k]; k += 1
        if el.tag == W + 'tbl':
            cells = list(el.iter(W + 'p'))
            b.cur_src = ('p', pindex[id(cells[0])]) if cells else None
            if section and not section.startswith(('meta:', 'skip')) and fmode is None:
                lbl = f'{prefix or chapter or "c"}.{counter + 1}'
                if b.add(section, lbl, parent, table_raw(el, rels), db_type=dbsec,
                         srcs=[pindex[id(c)] for c in cells]):
                    counter += 1
            continue
        sid, nst = style(el); raw = chars(el, rels); hl = heading_level(nst)
        b.cur_src = ('p', pindex[id(el)])
        txt = plain(raw).strip()
        tm = LEVEL_TAG.match(txt)
        if tm and hl is None:                                  # typed heading beyond Heading 9
            hl = int(tm.group(1))
            cut = len(re.match(r'\s*<level\s+\d+\s+heading>\s*', ''.join(c for c, _ in raw), re.I).group(0))
            raw = raw[cut:]; txt = plain(raw).strip()
        if hl == 1:
            key = re.sub(r'\s+', ' ', txt.lower().rstrip(':').strip())
            fmode = None
            if key in FRONT_HEADINGS:
                fmode = FRONT_HEADINGS[key]; section = None; continue
            if key.startswith(SKIP_SECTIONS):
                section = 'skip:' + key; continue
            if key in SECTIONS:
                section, prefix, base, dbsec = SECTIONS[key]; counter = 0; chapter = None; started = True
                parent = ol.start(base)
                b.section = section
                if section == 'translation':
                    b.add('translation', 't', None, wrap(raw, [heading_spec(2)]), xmlid=None,
                          db_type='translationHeader', db_label=None, role='section-heading')
                    meta['body_title'] = []
                else:
                    b.add(section, prefix, parent, wrap(raw, [heading_spec(2)]), xmlid=parent,
                          db_type=section + 'Header', db_label=prefix + '.', role='section-heading')
                continue
            if not key:
                continue
            section = 'meta:' + key
            if not started:
                continue
            b.finding('S-HEAD1', key, f'Unknown Heading 1 “{txt}”: its content is not imported. The template’s '
                                      'section headings are fixed (Summary, Acknowledgements, Introduction, The Translation, '
                                      'Abbreviations, Bibliography, Appendix, Glossary).', critical=True)
            continue
        # ---- front matter ----------------------------------------------------
        if fmode == 'titles':
            if not txt:
                continue
            if title_slot < len(TITLE_SLOTS):
                name, typ, lang = TITLE_SLOTS[title_slot]; title_slot += 1
                if txt.lower() == name.lower():
                    front['title_placeholders'].append({'slot': name, 'src': b.cur_src})
                else:
                    front['titles'].append({'slot': name, 'type': typ, 'language': lang, 'title': txt})
            else:
                b.finding('C-TITLE', 'List of Titles', f'More than nine title lines; “{txt}” is not imported.', critical=False)
            continue
        if fmode == 'addtitles':
            if txt and not re.fullmatch(r'\[.*\]', txt):
                front['other_titles'].append({'type': 'eft:otherTitle', 'language': None, 'title': txt})
            continue
        if fmode == 'canon':
            if not txt:
                continue
            if 'tantra warning' in txt.lower():
                front['restriction'] = txt.lstrip().startswith(('☒', '■', '☑'))
            elif TOH_LIST_RE.fullmatch(txt) and front['toh_list'] is None:
                nums = re.findall(r'\d+[a-z]?', txt)
                tohs = sorted({'toh' + n for n in nums}, key=toh_key)
                front['tohs'] = tohs
                front['canonical_reference'] = ','.join(tohs)
                std = ', '.join('Toh ' + t[3:] for t in tohs)
                front['toh_list'] = {'text': txt, 'src': b.cur_src, 'standard': std}
            elif re.search(r'Deg[ée]\s+(?:Kangyur|Tengyur)', txt) or front['source_description'] is None:
                parts = [x for x in SRCDESC_SPLIT.split(txt) if x.strip()] if re.search(r'Deg[ée]', txt) else [txt]
                raw_txt = ''.join(c for c, _ in raw)
                offs = [(m.start(), m.end()) for m in
                        re.finditer(r'(?<=\S)[\s' + BR + r']+(?=Deg[ée]\s+(?:Kangyur|Tengyur)\b)', raw_txt)]
                for j, part in enumerate(parts):
                    front['source_descriptions'].append({'text': part.strip(), 'src': b.cur_src, 'part': j,
                                                         'split_at': offs[j - 1] if j and len(offs) >= j else None})
                if front['source_description'] is None:
                    front['source_description'] = parts[0].strip()
            continue
        if section is None or section.startswith(('meta:', 'skip')):
            if txt and section and section.startswith('meta:'):
                meta.setdefault(section, []).append(txt)
            continue
        if not txt.strip() and not any(c == ENOTE for c, _ in raw):
            continue                                           # spacer paragraph (N-SPACER)
        if hl and PLACEHOLDER_HEADING.search(txt):
            continue
        # ---- lists -------------------------------------------------------------
        if is_list(el) and not hl:
            group = [el]
            while k < len(items) and items[k].tag == W + 'p' and is_list(items[k]) and \
                    not heading_level(style(items[k])[1]):
                group.append(items[k]); k += 1
            lbl = f'{prefix or chapter or "c"}.{counter + 1}'
            if b.add(section, lbl, parent, list_raw(group, numbering, rels), db_type=dbsec,
                     srcs=[pindex[id(g)] for g in group], role='list'):
                counter += 1
            continue
        # ---- translation: chapters / colophon / sub-headings / title lines --
        if section in ('translation', 'colophon'):
            m = CHAPTER_RE.match(txt)
            if txt == 'Colophon' and hl == 2:
                section, prefix, dbsec = 'colophon', 'c', 'colophon'; counter = 0; chapter = None
                b.section = section
                parent = ol.start('colophon')
                b.add('colophon', 'c', parent, wrap(raw, [heading_spec(3)]), xmlid=parent,
                      db_type='colophonHeader', db_label='c.', role='chapter'); continue
            is_chapter = (hl == 2) or (m and not hl) or any('h2char' in a for _, a in raw)
            if hl and hl >= 3 and (chapter or section == 'colophon'):
                parent = ol.sub(hl - 2)
                lab = f'{chapter or "c"}.h{ol.seg()}'
                b.add(section, lab, parent, wrap(raw, [heading_spec(hl + 1)]), xmlid=parent, db_type=dbsec,
                      db_label='', role='sub-heading'); continue
            if is_chapter and section == 'translation':
                if m and m.group(1): chapter = m.group(1); base = f'chapter-{chapter}'
                elif m and m.group(3): chapter = m.group(3)[0].lower(); base = m.group(3).lower()
                else:
                    b.warnf(f'unrecognised translation heading {txt!r}')
                    chapter = (chapter or '0') + '+'; base = f'chapter-{chapter}'
                counter = 0
                if not m and hl != 2:
                    b.warnf(f'chapter heading {txt!r} detected by run style only')
                if m and hl != 2:
                    b.warnf(f'chapter heading {txt!r} lacks Heading2 paragraph style')
                parent = ol.start(base)
                b.add('translation', chapter, parent, wrap(raw, [heading_spec(3)]), xmlid=parent,
                      db_type='translationHeader', db_label=f'{chapter}.', role='chapter')
                continue
            if section == 'translation' and chapter is None and 'body_title' in meta:
                meta['body_title'].append((raw, b.cur_src))
                if len(meta['body_title']) == 2 or (k < len(items) and items[k].tag == W + 'p'
                                                    and heading_level(style(items[k])[1]) == 2):
                    bt = meta.pop('body_title')
                    specs = [('body-title-honorific', bt[0])] + ([('body-title-main', bt[1])] if len(bt) > 1 else []) \
                        if len(bt) > 1 else [('body-title-main', bt[0])]
                    braw = []
                    for htype, (r_, _) in specs:
                        braw += wrap(r_, [heading_spec(2, htype)])
                    b.cur_src = bt[0][1]
                    b.add('translation', 't.title', f'{work}-translation', braw, xmlid=f'{work}-body-title',
                          db_type='translation', db_label=None, role='body-title', srcs=[x[1][1] for x in bt])
                    meta['body_title_done'] = True
                continue
            lbl = f'{chapter or "c"}.{counter + 1}'
            if b.add(section, lbl, parent, wrap(raw, body_wrappers(el, lbl)), db_type=dbsec):
                counter += 1
            continue
        # ---- other sections -------------------------------------------------
        if hl and hl >= 2:
            parent = ol.sub(hl - 1)
            b.add(section, f'{prefix}.h{ol.seg()}', parent, wrap(raw, [heading_spec(hl + 1)]),
                  xmlid=parent, db_type=dbsec, db_label='', role='sub-heading'); continue
        lbl = f'{prefix}.{counter + 1}'
        if section == 'abbreviations':
            t = ''.join(c for c, _ in raw).strip('\t ')
            parts = re.split(r'\t+', t, maxsplit=1)
            if len(parts) == 2 and parts[0].strip() and len(parts[0].strip()) <= 12:
                sig, exp = parts[0].strip(), parts[1].strip()
                raw2 = [o('abbreviation')] + [(c, frozenset()) for c in sig] + [C] + \
                       [o('has-abbreviation')] + [(c, frozenset()) for c in exp] + [C]
                if b.add(section, lbl, parent, raw2, db_type=dbsec, db_label=''): counter += 1
                continue
        if b.add(section, lbl, parent, wrap(raw, body_wrappers(el, lbl)), db_type=dbsec): counter += 1
    if b.quote_open:
        b.finding('C-QUOTE', 'end of text', '“<q>” never closed.')
    variant_checks(b, front, meta)
    if front['title_placeholders']:
        b.finding('C-TITLE', 'List of Titles', 'Title fields still hold the template placeholder and will not be imported: '
                  + ', '.join(t['slot'] for t in front['title_placeholders']) + '.', critical=False,
                  src=front['title_placeholders'][0]['src'])
    # ---- endnotes -----------------------------------------------------------
    b.section = 'end-notes'
    en = etree.fromstring(z.read('word/endnotes.xml'))
    notes = {n.get(W + 'id'): n for n in en.findall(W + 'endnote')
             if n.get(W + 'type') not in ('separator', 'continuationSeparator')}
    seen = []
    for nid in b.notes_order:
        if nid not in seen: seen.append(nid)
    nparent = ol.start('end-notes')
    b.cur_src = None
    b.add('end-notes', 'n', nparent, wrap([(c, frozenset()) for c in 'Notes'], [heading_spec(2)]),
          xmlid=nparent, db_type='endnotesHeader', db_label='n.', role='section-heading')
    for kk, nid in enumerate(seen, 1):
        b.cur_src = ('n', nid)
        parts = []
        for el in notes[nid]:
            if el.tag == W + 'tbl':
                parts.append(table_raw(el, rels_en))
            elif el.tag == W + 'p':
                r_ = [(c, a) for c, a in chars(el, rels_en) if c != ENOTE]
                if plain(r_).strip():
                    parts.append(wrap(r_, body_wrappers(el, f'n.{kk}')))
        multi = len(parts) > 1
        raw = []
        for prt in parts:
            is_tbl = prt and prt[0][0] == OPEN and ('open', 'table', '[]') in prt[0][1]
            raw += prt if (is_tbl or not multi) else wrap(prt, [('paragraph', [])])
        p = b.add('end-notes', f'n.{kk}', nparent, raw, db_type='endnotes')
        if p is None: b.warnf(f'endnote {nid} is empty')
    unused = set(notes) - set(seen)
    if unused: b.warnf(f'endnotes never referenced: {sorted(unused, key=int)}')
    single_chapter_labels(b)
    labels = collections.Counter(p['label'] for p in b.passages)
    for l, kk in labels.items():
        if kk > 1: b.warnf(f'duplicate label {l!r} x{kk}')
    its = []
    for p in b.passages:
        classify_passage_italics(p, its)
    fallback = settle_italics(its)
    folio_variant_check(b, front)
    # ---- QA -----------------------------------------------------------------
    for p in b.passages:
        c = p['content']
        if re.search(r'["\']', c):
            b.warnf(f'{p["label"]}: straight quote/apostrophe present')
        for a in p['annotations']:
            assert 0 <= a['start'] <= a['end'] <= len(c), (p['label'], a)
        for g in (a for a in p['annotations'] if a['type'] == 'line-group'):
            nl = sum(1 for a in p['annotations'] if a['type'] == 'line' and g['start'] <= a['start'] < g['end'])
            if nl != 4:
                b.warnf(f'{p["label"]}: stanza with {nl} lines (check for merged/split stanzas)')
    return {'toh': toh, 'work_xmlId': work, 'front': front, 'meta': {k: v for k, v in meta.items() if k.startswith('meta:')},
            'passages': b.passages, 'warnings': b.warn, 'findings': b.findings,
            'unmapped_styles': dict(unmapped), 'italics': {'total': len(its), 'emphasis_fallback': fallback}}


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('docx'); ap.add_argument('--toh', required=True)
    ap.add_argument('--work-xmlid', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--work-meta', help='JSON: work-level folio ranges per Toh (Toh-variant works)')
    a = ap.parse_args()
    res = run(a.docx, a.toh, a.work_xmlid, json.load(open(a.work_meta)) if a.work_meta else None)
    json.dump(res, open(a.out, 'w'), ensure_ascii=False, indent=1)
    c = collections.Counter(p['db_type'] for p in res['passages'])
    ac = collections.Counter(x['type'] for p in res['passages'] for x in p['annotations'])
    print('passages:', len(res['passages']), dict(c))
    print('annotations:', sum(ac.values()), dict(ac))
    print('warnings:', len(res['warnings']), 'findings:', len(res['findings']))
    print('italics:', res['italics'])
