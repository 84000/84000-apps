#!/usr/bin/env python3
"""Ingest (skill 2): write a vetted work's passages, passage annotations and bibliography
with direct SQL, to the LOCAL test database or, with --production, to production for an
approved pilot work only (Toh 60).

Input is the pre-ingest output: the converter payload (<toh>.passages.json), the pre-ingest
log (critical flags) and the vetted .docx (bibliography). Output is one SQL file that runs in a
single transaction, ending in ROLLBACK (dry run, the default) or COMMIT (--commit).

Toh-variant works (rules v3.3, design/toh-variant-works.md): one source description per Toh row; each
folio mention carries its variant's Toh ([Fx.105.b] -> toh772, folio in vol. 96) in passage_annotations.toh
and in its content; every other annotation is shared by all variants (toh null).
84000 hyperlinks: an `internal-link` to the target work (or passage) when it is found in the target database,
else a plain `link` with the original href; a link to a specific passage also gets a comment
"MARKUP: convert this link to a mention".

Scope: passages, passage_annotations (incl. folio/bampo mentions and endnote links),
bibliographies, titles, the work's folio source description, and comments (unresolved Word
comments and pending-link comments from <Reference Toh …>), each anchored by a `comment`
annotation. Not written: glossary, including Word comments on glossary rows (the glossary staging
import writes those). content_tsv / search_tsv are generated columns and never written.

usage: ingest_sql.py --passages run/toh60.passages.json --log run/toh60.preingest_log.json
                     --docx run/src/toh60.docx --work-uuid 61a1fa1f-… --out run/toh60.ingest
                     [--dsn postgresql://postgres:postgres@127.0.0.1:54322/postgres] [--commit] [--replace]
                     [--production] [--sql-only]
"""
import argparse, collections, html, json, os, re, subprocess, sys, uuid, zipfile
from urllib.parse import urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from docx_ingest import PLACEHOLDER_HEADING, W, RNS, chars, load_rels, norm  # noqa: E402
from verify_roundtrip import compare_db  # noqa: E402
from lxml import etree  # noqa: E402

DEFAULT_DSN = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
LOCAL_HOSTS = {'127.0.0.1', 'localhost', '::1'}
PROD_REF = 'ivwvvjgudwqwjbclvfjy'
DEGE = 'f2c5e900-6cae-4d03-af89-bf19e5404754'
PASSAGE_COLS = ['uuid', 'work_uuid', 'xmlId', 'label', 'sort', 'parent', 'type', 'toh', 'content']
ANN_COLS = ['uuid', 'passage_uuid', 'passage_xmlId', 'toh', 'type', 'start', 'end', 'content']
BIB_COLS = ['uuid', 'work_uuid', 'sort', 'xmlId', 'heading_xmlId', 'heading', 'heading_uuid', 'is_heading', 'bibl_html']
SKIPPED_TYPES = {'reflink', 'word_comment'}  # written as comments, not as payload annotations
LOCAL_COMMENT_USER = '66666666-6666-6666-6666-666666666666'  # local sandbox: Test Reader
CLAUDE_USER = '97a09bad-0203-48a9-ac78-f82baa79caf9'  # production: Claude Digital Editor Agent
COMMENT_USER = LOCAL_COMMENT_USER  # set from the target in main()
PILOT_WORKS = {'61a1fa1f-a426-4fca-82e8-4cb061e07e29'}  # production writes approved for these works only (Toh 60)
CLAUDE_NAME = 'Claude Digital Editor Agent'
W14 = '{http://schemas.microsoft.com/office/word/2010/wordml}'
W15 = '{http://schemas.microsoft.com/office/word/2012/wordml}'
CLAUDE_FLAG = re.compile(r'^\[Claude · (\w+) · ([A-Z]+-[A-Z]+)\]\s*')
FOLIO_RE = re.compile(r'^F\.(\d+)\.([ab])$')


def die(msg):
    sys.exit('REFUSED: ' + msg)


def check_target(dsn, production, work_uuid, replace):
    """Local by default; production only when asked, for a pilot work, and never with --replace."""
    u = urlparse(dsn)
    if not production:
        if u.hostname not in LOCAL_HOSTS or PROD_REF in dsn:
            die(f'target {u.hostname!r} is not the local stack; use --production for an approved production write.')
        return
    if PROD_REF not in dsn:
        die(f'--production needs a DSN for the production project {PROD_REF}.')
    if work_uuid not in PILOT_WORKS:
        die(f'work {work_uuid} is not approved for production writes.')
    if replace:
        die('--replace is not allowed in production.')


def psql(dsn, sql=None, file=None):
    cmd = ['psql', dsn, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1']
    cmd += ['-f', file] if file else ['-c', sql]
    r = subprocess.run(cmd, capture_output=True, text=True, env={**os.environ, 'PGCONNECT_TIMEOUT': '5'})
    if r.returncode:
        sys.exit(f'psql failed:\n{r.stderr.strip()}')
    return r.stdout


class TextArray(list):
    """A list written as text[] rather than jsonb."""


def q(v):
    """SQL literal."""
    if v is None:
        return 'NULL'
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, int):
        return str(v)
    if isinstance(v, TextArray):
        return 'ARRAY[' + ', '.join(q(x) for x in v) + ']::text[]'
    if isinstance(v, (list, dict)):
        return q(json.dumps(v, ensure_ascii=False)) + '::jsonb'
    return "'" + str(v).replace("'", "''") + "'"


def insert(table, cols, rows, chunk=1000):
    assert not {'content_tsv', 'search_tsv'} & set(cols)
    head = f'INSERT INTO public.{table} (' + ', '.join(f'"{c}"' for c in cols) + ') VALUES\n'
    return [head + ',\n'.join('(' + ', '.join(q(r[c]) for c in cols) + ')' for r in rows[i:i + chunk]) + ';'
            for i in range(0, len(rows), chunk)]


# ---- bibliography -------------------------------------------------------------------------

def bibliography(docx):
    """[(kind, text, html)] for the H1 Bibliography section: kind 'heading' (H2+) or 'entry'."""
    z = zipfile.ZipFile(docx)
    doc = etree.fromstring(z.read('word/document.xml'))
    stx = etree.fromstring(z.read('word/styles.xml'))
    sname = {s.get(W + 'styleId'): s.find(W + 'name').get(W + 'val') for s in stx.findall(W + 'style')
             if s.find(W + 'name') is not None}
    rels = load_rels(z, 'word/_rels/document.xml.rels')
    out, on = [], False
    for p in doc.iter(W + 'p'):
        s = p.find(f'{W}pPr/{W}pStyle')
        st = norm(sname.get(s.get(W + 'val'), s.get(W + 'val'))) if s is not None else ''
        raw = [(c, a) for c, a in chars(p, rels) if len(c) == 1 and ord(c) >= 0x20 or c == '\t']
        txt = re.sub(r'\s+', ' ', ''.join(c for c, _ in raw)).strip()
        if st == 'heading1':
            if on:
                break
            on = txt.lower().startswith('bibliography')
            continue
        if not on or not txt:
            continue
        if re.fullmatch(r'heading\d', st):
            if PLACEHOLDER_HEADING.search(txt):  # template placeholder, dropped as in the passages
                continue
            out.append(('heading', txt, html.escape(txt, quote=False)))
        else:
            out.append(('entry', txt, '<p>' + runs_html(raw) + '</p>'))
    return out


def runs_html(raw):
    """Italic → <em>, hyperlink → <a href>, whitespace collapsed, as in the existing bibl_html."""
    segs = []  # (italic, href, text)
    for c, a in raw:
        it = 'italic' in a
        href = next((v for k, v in (x for x in a if isinstance(x, tuple)) if k == 'link'), None)
        c = ' ' if c.isspace() else c
        if segs and segs[-1][:2] == (it, href):
            segs[-1] = (it, href, segs[-1][2] + c)
        else:
            segs.append((it, href, c))
    out = ''
    for it, href, t in segs:
        t = html.escape(re.sub(r' +', ' ', t), quote=False)
        if it and t.strip():  # keep spaces outside <em>, as in the data
            lead, core, trail = re.match(r'^(\s*)(.*?)(\s*)$', t, re.S).groups()
            t = f'{lead}<em>{core}</em>{trail}'
        if href:
            t = f'<a href="{html.escape(href)}">{t}</a>'
        out += t
    return re.sub(r' +', ' ', out).strip()


# ---- Word comments -----------------------------------------------------------------------

def word_comments(docx):
    """{id: {author, date, paras, resolved}} from comments.xml and commentsExtended.xml."""
    z = zipfile.ZipFile(docx)
    try:
        root = etree.fromstring(z.read('word/comments.xml'))
    except KeyError:
        return {}
    try:
        ext = etree.fromstring(z.read('word/commentsExtended.xml'))
        done = {e.get(W15 + 'paraId'): e.get(W15 + 'done') == '1' for e in ext}
    except KeyError:
        done = {}
    out = {}
    for c in root.findall(W + 'comment'):
        ps = c.findall(W + 'p')
        paras = [re.sub(r'\s+', ' ', ''.join(t.text or '' for t in p.iter(W + 't'))).strip() for p in ps]
        out[c.get(W + 'id')] = {'author': c.get(W + 'author') or '', 'date': (c.get(W + 'date') or '')[:10],
                                'paras': [x for x in paras if x],
                                'resolved': bool(ps) and done.get(ps[-1].get(W14 + 'paraId'), False)}
    return out


def comment_html(paras):
    return ''.join(f'<p>{html.escape(x, quote=False)}</p>' for x in paras)


def word_comment_row(wc, accounts):
    """(content html, tags, user). Claude's pre-ingest flags keep their class as a tag. Another
    author's comment is theirs when their account is found; otherwise Claude's, naming them."""
    paras = list(wc['paras'])
    m = CLAUDE_FLAG.match(paras[0]) if paras else None
    if wc['author'] == CLAUDE_NAME and m:
        return comment_html(paras), ['claude', m.group(1)], COMMENT_USER
    if (u := accounts.get(author_key(wc['author']))):
        return comment_html(paras), ['word-comment'], u
    head = f'Word comment by {wc["author"] or "unknown"}' + (f', {wc["date"]}' if wc['date'] else '') + ':'
    return comment_html([head] + paras), ['word-comment'], COMMENT_USER


def author_key(name):
    return re.sub(r'\s+', ' ', name or '').strip().casefold()


def author_accounts(dsn, names):
    """{author key: auth user id} for Word authors matching exactly one profile by full name
    (or, failing that, username). An ambiguous match counts as not found."""
    keys = sorted({author_key(n) for n in names if author_key(n)})
    if not keys:
        return {}
    lst = q('\n'.join(keys))
    out = psql(dsn, f"""with k(key) as (select regexp_split_to_table({lst}, E'\\n'))
      select k.key, coalesce(
        (select min(p.id::text) from user_profiles p join auth.users u on u.id = p.id
          where lower(regexp_replace(btrim(p.full_name), '\\s+', ' ', 'g')) = k.key
          having count(*) = 1),
        (select min(p.id::text) from user_profiles p join auth.users u on u.id = p.id
          where lower(btrim(p.username)) = k.key having count(*) = 1)) from k""")
    return {k: u for k, u in (line.split('|') for line in out.splitlines()) if u}


def glossary_comment_ids(docx):
    """Ids of Word comments anchored in the glossary tables (from H1 'Glossary' on, as in
    glossary_parse): the glossary staging import writes these, never the ingest."""
    z = zipfile.ZipFile(docx)
    doc = etree.fromstring(z.read('word/document.xml'))
    stx = etree.fromstring(z.read('word/styles.xml'))
    sname = {s.get(W + 'styleId'): s.find(W + 'name').get(W + 'val') for s in stx.findall(W + 'style')
             if s.find(W + 'name') is not None}
    ids, on = set(), False
    for el in doc.find(W + 'body'):
        if el.tag == W + 'p':
            s = el.find(f'{W}pPr/{W}pStyle')
            if s is not None and norm(sname.get(s.get(W + 'val'), s.get(W + 'val'))) == 'heading1':
                on = on or ''.join(t.text or '' for t in el.iter(W + 't')).strip().lower().startswith('glossary')
        if on and el.tag == W + 'tbl':
            ids |= {c.get(W + 'id') for c in el.iter(W + 'commentRangeStart', W + 'commentReference')}
    return ids


READ_LINK = re.compile(r'^https?://(?:read\.|www\.)?84000(?:-translate)?\.(?:org|co)/translation/(toh[\w-]+?)(?:\.html)?/?(?:#(.+))?$')


def resolve_links(dsn, payload):
    """84000 hyperlinks -> `internal-link` when the target work (and passage) is in the target database;
    otherwise the `link` stays, with the original href. Rewrites the payload annotations in place and
    marks those that point to a specific passage (`_passage_link`) for the MARKUP comment."""
    found = []
    for p in payload['passages']:
        for a in p['annotations']:
            if a['type'] == 'link' and (m := READ_LINK.match(a['content'][0].get('href', ''))):
                found.append((p, a, m))
    if not found:
        return []
    tohs = sorted({m.group(1)[3:] for _, _, m in found})
    works = {}
    for line in psql(dsn, f"""select distinct on (fa.toh) fa.toh, fa.work_uuid from folio_annotations fa
      where fa.annotation_type = 'work' and fa.toh in ({', '.join(q(t) for t in tohs)}) order by fa.toh""").splitlines():
        t, w_ = line.split('|'); works['toh' + t] = w_
    xmls = sorted({m.group(2) for _, _, m in found if m.group(2)})
    passages = {}
    if xmls:
        for line in psql(dsn, f"""select p."xmlId", p.uuid, p.work_uuid, p.type from passages p
          where p."xmlId" in ({', '.join(q(x) for x in xmls)})""").splitlines():
            x, u, w_, t = line.split('|'); passages[x] = (u, w_, t)
    own = set((payload.get('front') or {}).get('tohs') or [payload['toh']])
    report = []
    for p, a, m in found:
        toh, xml, href = m.group(1), m.group(2), a['content'][0]['href']
        w_ = works.get(toh)
        pas = passages.get(xml) if xml else None
        if pas and pas[1] == w_:
            a['type'] = 'internal-link'
            a['content'] = [{'href': f'/translation/{toh}#{xml}'}, {'uuid': pas[0]}, {'type': 'passage'},
                            {'subtype': pas[2]}, {'toh': toh}, {'same_work': toh in own}]
            how = 'internal-link (passage)'
        elif w_:
            a['type'] = 'internal-link'
            a['content'] = [{'href': f'/translation/{toh}'}, {'uuid': w_}, {'type': 'work'},
                            {'subtype': 'translation'}, {'toh': toh}]
            how = 'internal-link (work)' + (' — passage not found' if xml else '')
        else:
            how = 'link (target work not in this database)'
        if xml:
            a['_passage_link'] = {'toh': toh, 'xmlId': xml, 'href': href}
        report.append({'label': p['label'], 'href': href, 'target': toh + (f'#{xml}' if xml else ''), 'written_as': how})
    return report


def markup_link_row(x):
    paras = ['MARKUP: convert this link to a mention', f'target: "{x["toh"]}", passage "{x["xmlId"]}"', f'href: "{x["href"]}"']
    return comment_html(paras), ['pending']


def folio_row(folio):
    return comment_html([f'Folio marker [{folio}] could not be resolved to a folio of this work, so no folio '
                         'mention was created here. Check the marker and add the mention in the editor.']), ['claude', 'qa']


def word_span(text, pos):
    """The whitespace-delimited word ending at (or just before) pos."""
    e = pos
    while e > 0 and text[e - 1] == ' ':
        e -= 1
    b = e
    while b > 0 and text[b - 1] != ' ':
        b -= 1
    if b == e:  # nothing before: the word after
        b = pos
        while b < len(text) and not text[b].isalnum():
            b += 1
        e = b
        while e < len(text) and (text[e].isalnum() or text[e] in '’-'):
            e += 1
    return b, e


def reflink_row(c):
    paras = [f'target: "{c["target"]}"', f'text: "{c["text"]}"']
    return comment_html(paras), ['pending']


# ---- titles -------------------------------------------------------------------------------

def title_rows(front):
    """Titles from the front matter: slot titles (placeholders already dropped) and additional titles."""
    rows = [{'type': t['type'], 'language': t['language'], 'content': t['title'], 'slot': t['slot']}
            for t in front.get('titles', [])]
    rows += [{'type': 'eft:otherTitle', 'language': None, 'content': t['title'], 'slot': 'Additional title'}
             for t in front.get('other_titles', [])]
    return rows


def titles_sql(work_uuid, titles):
    """Titles are only added, never replaced: existing rows stay even where they duplicate a
    type and language (editors deduplicate by hand). A title the work already has with the same
    type, language and content is not added again."""
    W_ = q(work_uuid)
    return [f"""INSERT INTO public.titles (work_uuid, type, language, content)
  SELECT {W_}, {q(t['type'])}, {q(t['language'])}, {q(t['content'])}
  WHERE NOT EXISTS (SELECT 1 FROM titles WHERE work_uuid = {W_} AND type = {q(t['type'])}
    AND language IS NOT DISTINCT FROM {q(t['language'])} AND content = {q(t['content'])});"""
            for t in titles]


# ---- build --------------------------------------------------------------------------------

def variant_map(payload):
    """{letter: toh} for a Toh-variant work, else {}."""
    f = payload.get('front') or {}
    return dict(f.get('variants') or {}) if f.get('variant_work') else {}


def primary_toh(payload):
    v = variant_map(payload)
    return v['x'] if v else payload['toh']


def build(payload, docx, work_uuid, folios):
    """folios: {toh: {'F.n.s': folios.uuid}} (one map per Toh of the work)."""
    work = payload['work_xmlId']; variants = variant_map(payload); toh = primary_toh(payload)
    ps = sorted(payload['passages'], key=lambda p: p['sort'])
    n = 0
    rows, by_note, unresolved, skipped = [], {}, [], collections.Counter()
    for p in ps:
        xml, parent = p['xmlId'], p['parent']
        if p['db_type'] == 'translationHeader' and p['role'] == 'section-heading':
            xml = parent = f'{work}-translation'  # as on toh145
        if xml is None:
            n += 1; xml = f'{work}-{n}'
        r = {'uuid': str(uuid.uuid4()), 'work_uuid': work_uuid, 'xmlId': xml, 'label': p['db_label'],
             'sort': p['sort'], 'parent': parent, 'type': p['db_type'], 'toh': p['toh'], 'content': p['content'],
             '_src': p}
        rows.append(r)
        if p['db_type'] == 'endnotes':
            by_note[p['src'][1]] = r
    ids = [r['xmlId'] for r in rows]
    assert len(ids) == len(set(ids)), 'duplicate xmlId'

    anns, last_folio, last_toh = [], None, toh  # the running folio: a bampo sits on the page of the last folio marker
    for r in rows:
        # a folio marker at the same offset as a bampo comes first (1.1: [F.1.b] then [B1])
        pts = sorted(r['_src']['annotations'], key=lambda a: (a['start'], a['type'] != 'folio'))
        for a in pts:
            t, c, tt = a['type'], a['content'], None
            if t in SKIPPED_TYPES:
                skipped[t] += 1; continue
            if t == 'folio':
                vt = variants.get(c.get('variant')) if variants else toh   # [Fx…] -> toh772
                f = folios.get(vt, {}).get(c['folio']) if vt else None
                if f is None:
                    unresolved.append((r['label'], (f'F{c.get("variant") or ""}' + c['folio'][1:]) if variants else c['folio'],
                                       a['start'])); continue
                last_folio, last_toh = f, vt
                t, c, tt = 'mention', [{'toh': vt, 'type': 'folio', 'uuid': f, 'same_work': True}], vt
            elif t == 'bampo':
                f, bt = (last_folio, last_toh) if last_folio else next_folio(r, rows, folios, variants, toh)
                if f is None:
                    unresolved.append((r['label'], f'B{c["bampo"]}', a['start'])); continue
                t, c, tt = 'mention', [{'toh': bt, 'text': f'[B{c["bampo"]}]', 'type': 'folio', 'uuid': f,
                                        'subtype': 'bampo', 'same_work': True}], bt
            elif t == 'endnote_link':
                note = by_note.get(c['endnote_id'])
                if note is None:
                    die(f'{r["label"]}: endnote {c["endnote_id"]} has no passage')
                t, c = 'end-note-link', [{'uuid': note['uuid'], 'endnote_xmlId': note['xmlId']}]
            elif not isinstance(c, list):
                die(f'{r["label"]}: unmapped annotation {t} {c}')
            anns.append({'uuid': str(uuid.uuid4()), 'passage_uuid': r['uuid'], 'passage_xmlId': r['xmlId'],
                         'toh': tt, 'type': t, 'start': a['start'], 'end': a['end'], 'content': c})

    bib, head, hn = [], None, 0
    for i, (kind, txt, h) in enumerate(bibliography(docx), 1):
        if kind == 'heading':
            hn += 1; x = f'{work}-listBibl-{hn}'
            head = {'uuid': str(uuid.uuid4()), 'work_uuid': work_uuid, 'sort': i, 'xmlId': x, 'heading_xmlId': x,
                    'heading': None, 'heading_uuid': None, 'is_heading': True, 'bibl_html': h, '_text': txt}
            bib.append(head)
        else:
            n += 1
            bib.append({'uuid': str(uuid.uuid4()), 'work_uuid': work_uuid, 'sort': i, 'xmlId': f'{work}-{n}',
                        'heading_xmlId': head and head['xmlId'], 'heading': head and head['_text'],
                        'heading_uuid': head and head['uuid'], 'is_heading': False, 'bibl_html': h, '_text': txt})
    return rows, anns, bib, unresolved, skipped


def build_comments(rows, docx, unresolved_points=(), accounts=None):
    """Comment rows + their `comment` anchors: one per unresolved Word comment (on the first passage
    its range touches) and one per <Reference Toh …> tag. Returns (comments, anchors, report)."""
    wcs = word_comments(docx)
    glossary = glossary_comment_ids(docx)
    accounts = accounts or {}
    comments, anchors, placed = [], [], set()

    def add(r, start, end, content, tags, user=None):
        cu = str(uuid.uuid4())
        comments.append({'uuid': cu, 'entity_uuid': r['uuid'], 'entity_type': 'passage', 'content': content,
                         'user_uuid': user or COMMENT_USER, 'tags': tags, '_label': r['label'],
                         '_anchor': r['content'][start:end]})
        anchors.append({'uuid': str(uuid.uuid4()), 'passage_uuid': r['uuid'], 'passage_xmlId': r['xmlId'], 'toh': None,
                        'type': 'comment', 'start': start, 'end': end, 'content': [{'uuid': cu}]})

    for r in rows:
        spans = collections.defaultdict(list)
        for a in r['_src']['annotations']:
            if a['type'] == 'word_comment':
                spans[a['content']['comment_id']].append((a['start'], a['end']))
            elif a['type'] == 'reflink':
                add(r, a['start'], a['end'], *reflink_row(a['content']))
            elif a.get('_passage_link'):
                add(r, a['start'], a['end'], *markup_link_row(a['_passage_link']))
        for lbl, pos, folio in unresolved_points:
            if lbl == r['label']:
                add(r, *word_span(r['content'], pos), *folio_row(folio))
        for cid, ss in spans.items():
            wc = wcs.get(cid)
            if cid in placed or cid in glossary or wc is None or wc['resolved']:
                continue
            placed.add(cid)
            add(r, min(x for x, _ in ss), max(y for _, y in ss), *word_comment_row(wc, accounts))
    open_ = {k: v for k, v in wcs.items() if not v['resolved']}
    brief = lambda k, v: {'id': k, 'author': v['author'], 'text': ' '.join(v['paras'])[:120]}  # noqa: E731
    by_user = collections.Counter(
        ('word comment: author account' if c['user_uuid'] != COMMENT_USER else 'word comment: named in text')
        if 'word-comment' in c['tags'] else 'pending link' if 'pending' in c['tags'] else 'claude flag'
        for c in comments)
    report = {'word_comments': len(wcs), 'unresolved': len(open_), 'resolved_skipped': len(wcs) - len(open_),
              'placed': len(placed), 'unresolved_folio_comments': len(unresolved_points),
              'authors': dict(by_user), 'author_accounts': accounts,
              'deferred_glossary': [brief(k, v) for k, v in open_.items() if k in glossary],
              'not_in_passages': [brief(k, v) for k, v in open_.items() if k not in placed and k not in glossary]}
    return comments, anchors, report


def next_folio(r, rows, folios, variants=None, toh=None):
    """(folio uuid, toh) of the first resolvable folio marker from passage r on."""
    for x in rows[rows.index(r):]:
        for a in sorted(x['_src']['annotations'], key=lambda a: a['start']):
            if a['type'] == 'folio':
                vt = (variants or {}).get(a['content'].get('variant')) if variants else toh
                f = folios.get(vt, {}).get(a['content']['folio'])
                if f:
                    return f, vt
    return None, None


def work_row_sql(work_uuid, toh, alias='fa', strict=False):
    """Condition selecting the work-level folio_annotations row(s): on a multi-Toh work, the row of
    the ingested Toh (its `toh` column has no prefix). strict: that Toh's row only (Toh-variant works)."""
    t = q(toh[3:] if toh.startswith('toh') else toh); W_ = q(work_uuid)
    if strict:
        return f"{alias}.work_uuid = {W_} AND {alias}.annotation_type = 'work' AND {alias}.toh = {t}"
    return (f"{alias}.work_uuid = {W_} AND {alias}.annotation_type = 'work' AND ({alias}.toh = {t} OR NOT EXISTS "
            f"(SELECT 1 FROM folio_annotations x WHERE x.work_uuid = {W_} AND x.annotation_type = 'work' AND x.toh = {t}))")


def load_folios(dsn, work_uuid, payload):
    """{toh: {F.n.s: folios.uuid}}: for each Toh of the work (one for an ordinary work), the folios of its
    Degé volume(s), from that Toh's work-level folio_annotations range."""
    variants = variant_map(payload)
    if variants:
        return {t: load_folios_toh(dsn, work_uuid, t, strict=True) for t in variants.values()}
    return {payload['toh']: load_folios_toh(dsn, work_uuid, payload['toh'])}


def load_folios_toh(dsn, work_uuid, toh, strict=False):
    out = psql(dsn, f"""select f.folio_number, f.side, f.uuid from folios f
      join folio_annotations fa on {work_row_sql(work_uuid, toh, strict=strict)}
      join folios s on s.uuid = fa.start_folio_uuid join folios e on e.uuid = fa.end_folio_uuid
      where f.source_text_uuid = s.source_text_uuid and f.volume_number between s.volume_number and e.volume_number""")
    m = {}
    for line in out.splitlines():
        fn, side, u = line.split('|')
        m[f'F.{fn}.{side}'] = u
    return m


# ---- SQL ----------------------------------------------------------------------------------

COMMENT_COLS = ['uuid', 'entity_uuid', 'entity_type', 'content', 'user_uuid', 'tags']


def comment_user_sql(users):
    """Comments need existing author accounts."""
    return '\n'.join(f"""DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = {q(u)}) THEN
    RAISE EXCEPTION 'comment author {u} not found';
  END IF;
END $$;""" for u in sorted(users))


def source_descriptions(payload):
    """[(toh, text, strict)]: one per Toh row for a Toh-variant work (descriptions the pre-ingest could not
    assign to a Toh are left out: that row keeps its value), else the work's one description."""
    f = payload.get('front') or {}
    if variant_map(payload):
        return [(d['toh'], d['text'], True) for d in f.get('source_descriptions', []) if d.get('toh')]
    return [(payload['toh'], f['source_description'], False)] if f.get('source_description') else []


def sql_script(work_uuid, rows, anns, bib, commit, replace, titles=(), source_description=None, comments=(),
               toh='', restriction=None):
    """source_description: [(toh, text, strict)] from source_descriptions()."""
    W_ = q(work_uuid)
    s = ['\\set ON_ERROR_STOP on', 'BEGIN;',
         f"""DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM works WHERE uuid = {W_}) THEN RAISE EXCEPTION 'work not found'; END IF;
END $$;"""]
    if replace:
        s += [f"DELETE FROM public.comments WHERE entity_type = 'passage' AND entity_uuid IN (SELECT uuid FROM passages WHERE work_uuid = {W_});",
              f'DELETE FROM public.passage_annotations WHERE passage_uuid IN (SELECT uuid FROM passages WHERE work_uuid = {W_});',
              f'DELETE FROM public.passages WHERE work_uuid = {W_};',
              f'DELETE FROM public.bibliographies WHERE work_uuid = {W_};']
    s.append(f"""DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM passages WHERE work_uuid = {W_}) THEN RAISE EXCEPTION 'work already has passages (use --replace)'; END IF;
  IF EXISTS (SELECT 1 FROM bibliographies WHERE work_uuid = {W_}) THEN RAISE EXCEPTION 'work already has bibliography rows (use --replace)'; END IF;
END $$;""")
    s += insert('passages', PASSAGE_COLS, rows)
    s += insert('passage_annotations', ANN_COLS, anns)
    s += insert('bibliographies', BIB_COLS, bib)
    if comments:
        s.append(comment_user_sql({c['user_uuid'] for c in comments}))
        s += insert('comments', COMMENT_COLS, [dict(c, tags=TextArray(c['tags'])) for c in comments])
    s += titles_sql(work_uuid, titles)
    for sd_toh, sd_text, strict in source_description or ():
        s.append(f"""DO $$ BEGIN
  UPDATE public.folio_annotations fa SET source_description = {q(sd_text)}
    WHERE {work_row_sql(work_uuid, sd_toh, strict=strict)};
  IF NOT FOUND THEN RAISE EXCEPTION 'no work-level folio_annotations row for {sd_toh}'; END IF;
END $$;""")
    if restriction is not None:
        s.append(f'UPDATE public.works SET restriction = {q(bool(restriction))} WHERE uuid = {W_};')
    s.append(export_sql(work_uuid, toh))
    s.append('COMMIT;' if commit else 'ROLLBACK;')
    return '\n'.join(s) + '\n'


def export_sql(work_uuid, toh=''):
    """One JSON line: the work's stored rows, as verify_roundtrip.compare_db reads them."""
    W_ = q(work_uuid)
    return f"""SELECT 'EXPORT ' || json_build_object(
  'passages', (SELECT json_agg(json_build_object('uuid', p.uuid, 'xmlId', p."xmlId", 'label', p.label, 'sort', p.sort,
      'parent', p.parent, 'type', p.type, 'toh', p.toh, 'content', p.content,
      'tsv', p.content_tsv IS NOT NULL AND p.search_tsv IS NOT NULL) ORDER BY p.sort) FROM passages p WHERE p.work_uuid = {W_}),
  'annotations', (SELECT json_agg(json_build_object('passage_uuid', a.passage_uuid, 'passage_xmlId', a."passage_xmlId",
      'toh', a.toh, 'type', a.type, 'start', a.start, 'end', a."end", 'content', a.content,
      'folio', CASE WHEN a.type = 'mention' THEN (SELECT 'F.' || f.folio_number || '.' || f.side FROM folios f
                    WHERE f.uuid = (a.content->0->>'uuid')::uuid) END,
      'note_label', CASE WHEN a.type = 'end-note-link' THEN (SELECT n.label FROM passages n
                    WHERE n.uuid = (a.content->0->>'uuid')::uuid AND n."xmlId" = a.content->0->>'endnote_xmlId') END))
      FROM passage_annotations a JOIN passages p ON p.uuid = a.passage_uuid WHERE p.work_uuid = {W_}),
  'bibliographies', (SELECT json_agg(json_build_object('sort', b.sort, 'xmlId', b."xmlId", 'heading_xmlId', b."heading_xmlId",
      'heading', b.heading, 'heading_ok', b.heading_uuid IS NOT DISTINCT FROM h.uuid, 'is_heading', b.is_heading,
      'bibl_html', b.bibl_html) ORDER BY b.sort)
      FROM bibliographies b LEFT JOIN bibliographies h ON h.uuid = b.heading_uuid WHERE b.work_uuid = {W_}),
  'titles', (SELECT json_agg(json_build_object('type', t.type, 'language', t.language, 'content', t.content)
      ORDER BY t.type, t.language NULLS LAST, t.content) FROM titles t WHERE t.work_uuid = {W_}),
  'source_description', (SELECT json_agg(fa.source_description) FROM folio_annotations fa
      WHERE {work_row_sql(work_uuid, toh)}),
  'source_descriptions', (SELECT json_object_agg('toh' || fa.toh, fa.source_description) FROM folio_annotations fa
      WHERE fa.work_uuid = {W_} AND fa.annotation_type = 'work'),
  'restriction', (SELECT w.restriction FROM works w WHERE w.uuid = {W_}),
  'comments', (SELECT json_agg(json_build_object('label', p.label, 'tags', c.tags, 'content', c.content,
      'user', c.user_uuid, 'anchors', (SELECT json_agg(json_build_object('start', a.start, 'end', a."end",
        'text', substr(p.content, a.start::int + 1, (a."end" - a.start)::int)))
        FROM passage_annotations a WHERE a.passage_uuid = p.uuid AND a.type = 'comment'
          AND a.content->0->>'uuid' = c.uuid::text)) ORDER BY p.sort)
      FROM comments c JOIN passages p ON p.uuid = c.entity_uuid AND c.entity_type = 'passage' WHERE p.work_uuid = {W_})
)::text;"""


def backup_sql(work_uuid, toh):
    """The work's existing rows the ingest overwrites (titles, source description, restriction)."""
    W_ = q(work_uuid)
    return f"""SELECT json_build_object(
  'titles', (SELECT json_agg(to_jsonb(t) ORDER BY t.type, t.language, t.content) FROM titles t WHERE t.work_uuid = {W_}),
  'folio_annotations', (SELECT json_agg(json_build_object('uuid', fa.uuid, 'toh', fa.toh,
      'source_description', fa.source_description)) FROM folio_annotations fa
      WHERE fa.work_uuid = {W_} AND fa.annotation_type = 'work'),
  'restriction', (SELECT w.restriction FROM works w WHERE w.uuid = {W_}),
  'passages', (SELECT count(*) FROM passages WHERE work_uuid = {W_}),
  'bibliographies', (SELECT count(*) FROM bibliographies WHERE work_uuid = {W_})
)::text;"""


def check_extras(db, titles, srcdesc, comments, restriction=None):
    """Titles, source description and comments as stored, against what was written."""
    probs = []
    have = {(t['type'], t['language'], t['content']) for t in db.get('titles') or []}
    have |= {(t['type'], None, t['content']) for t in db.get('titles') or []}  # additional: language may be set later
    for t in titles:
        if (t['type'], t['language'], t['content']) not in have:
            probs.append(f'title missing: {t["slot"]} {t["content"]!r}')
    have_sd = db.get('source_descriptions') or {}
    for sd_toh, sd_text, strict in srcdesc or ():
        got = have_sd.get(sd_toh) if strict else (db.get('source_description') or [None])
        if (got != sd_text) if strict else (got != [sd_text]):
            probs.append(f'source_description {sd_toh}: {got!r} != {sd_text!r}')
    if restriction is not None and db.get('restriction') != bool(restriction):
        probs.append(f'works.restriction {db.get("restriction")!r} != {bool(restriction)!r}')
    sc = db.get('comments') or []
    if len(sc) != len(comments):
        probs.append(f'comments: {len(comments)} written, {len(sc)} stored')
    for c in sc:
        if not c['anchors'] or len(c['anchors']) != 1:
            probs.append(f'{c["label"]}: comment with {len(c["anchors"] or [])} anchors')
    return probs


def counts(rows, anns, bib):
    return {'passages': dict(collections.Counter(r['type'] for r in rows)),
            'annotations': dict(collections.Counter(
                (a['type'] + (':' + a['content'][0].get('subtype', 'folio') if a['type'] == 'mention' else '')) for a in anns)),
            'bibliography': dict(collections.Counter('heading' if b['is_heading'] else 'entry' for b in bib))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--passages', required=True); ap.add_argument('--log', required=True)
    ap.add_argument('--docx', required=True); ap.add_argument('--work-uuid', required=True)
    ap.add_argument('--out', required=True, help='output prefix')
    ap.add_argument('--dsn', default=DEFAULT_DSN)
    ap.add_argument('--commit', action='store_true', help='COMMIT instead of the default ROLLBACK')
    ap.add_argument('--replace', action='store_true', help="delete the work's existing passages and bibliography first")
    ap.add_argument('--allow-unresolved-folios', action='store_true',
                    help='write a QA comment for each folio/bampo marker with no folio instead of refusing (test documents)')
    ap.add_argument('--production', action='store_true',
                    help='write to production (approved pilot works only; no --replace)')
    ap.add_argument('--sql-only', action='store_true', help='write the SQL file and stop, without running it')
    a = ap.parse_args()
    global COMMENT_USER
    check_target(a.dsn, a.production, a.work_uuid, a.replace)
    if a.production and a.allow_unresolved_folios:
        die('--allow-unresolved-folios is for test documents, not production.')
    COMMENT_USER = CLAUDE_USER if a.production else LOCAL_COMMENT_USER

    log = json.load(open(a.log))
    crit = [f for f in log['flags'] if f.get('critical')]
    if crit:
        die(f'{len(crit)} critical flag(s) in the pre-ingest log: ' + '; '.join(f'{f["rule"]} {f["location"]}' for f in crit))
    if log.get('changes'):
        die(f'{len(log["changes"])} tracked change(s) from pre-ingest; accept or reject them and re-run pre-ingest.')
    with zipfile.ZipFile(a.docx) as z:
        d = z.read('word/document.xml').decode('utf8')
    if re.search(r'<w:(ins|del|moveFrom|moveTo)\b', d):
        die('the .docx has unresolved tracked changes.')

    payload = json.load(open(a.passages))
    wx = psql(a.dsn, f'select "xmlId" from works where uuid = {q(a.work_uuid)}').strip()
    if wx != payload['work_xmlId']:
        die(f'work {a.work_uuid} has xmlId {wx!r}, payload is for {payload["work_xmlId"]!r}')
    variants = variant_map(payload)
    if variants:   # Toh-variant work: the work must hold every listed Toh (S-TOHVAR, checked again here)
        have = {('toh' + t) for t in psql(a.dsn, f"""select toh from folio_annotations
          where work_uuid = {q(a.work_uuid)} and annotation_type = 'work'""").split()}
        if set(variants.values()) - have:
            die(f'work {a.work_uuid} has work-level rows for {sorted(have)}; the document lists {sorted(variants.values())}.')
    folios = load_folios(a.dsn, a.work_uuid, payload)
    links = resolve_links(a.dsn, payload)
    rows, anns, bib, unresolved, skipped = build(payload, a.docx, a.work_uuid, folios)
    points = [(lbl, pos, f) for lbl, f, pos in unresolved] if a.allow_unresolved_folios else []
    wcs = word_comments(a.docx)
    accounts = author_accounts(a.dsn, [v['author'] for v in wcs.values()
                                       if not v['resolved'] and v['author'] != CLAUDE_NAME])
    comments, anchors, creport = build_comments(rows, a.docx, points, accounts)
    titles = title_rows(payload.get('front', {}))
    srcdesc = source_descriptions(payload)

    sql = a.out + ('.commit.sql' if a.commit else '.dryrun.sql')
    open(sql, 'w').write(sql_script(a.work_uuid, rows, anns + anchors, bib, a.commit, a.replace,
                                    titles, srcdesc, comments, primary_toh(payload), payload.get('front', {}).get('restriction')))
    expected = counts(rows, anns + anchors, bib)
    print(f'target: {"PRODUCTION" if a.production else "local"} | comment author: {COMMENT_USER}')
    print('folios available: ' + ', '.join(f'{t} {len(m)}' for t, m in folios.items()) +
          f' | unresolved markers: {len(unresolved)} {unresolved[:20]}')
    if variants:
        print('Toh variants: ' + ', '.join(f'[F{v}…] -> {t}' for v, t in variants.items()) +
              ' | folio mentions: ' + ', '.join(f'{t} {sum(1 for x in anns if x["type"] == "mention" and x["toh"] == t)}'
                                                for t in variants.values()))
    print('source descriptions: ' + '; '.join(f'{t}: {d}' for t, d, _ in srcdesc))
    for l_ in links:
        print(f'84000 link {l_["label"]}: {l_["href"]} -> {l_["written_as"]}')
    print(f'skipped (out of scope): {dict(skipped)}')
    print(f'comments: {len(comments)} {creport["authors"]} | author accounts found: {accounts} | '
          f'glossary comments deferred: {len(creport["deferred_glossary"])} | '
          f'not in passages: {len(creport["not_in_passages"])}')
    if unresolved and not a.allow_unresolved_folios:
        die('unresolved folio/bampo markers; nothing run (--allow-unresolved-folios for a test document).')
    if a.sql_only:
        print(f'wrote {sql} (not run)')
        return

    backup = a.out + '.backup.' + ('commit' if a.commit else 'dryrun') + '.json'
    open(backup, 'w').write(psql(a.dsn, backup_sql(a.work_uuid, primary_toh(payload))))
    print(f'backup of existing rows: {backup}')
    out = psql(a.dsn, file=sql)
    exp = next((l[7:] for l in out.splitlines() if l.startswith('EXPORT ')), None)
    db = json.loads(exp)
    json.dump(db, open(a.out + '.db_export.json', 'w'), ensure_ascii=False)
    json.dump({'passages': [{k: v for k, v in r.items() if k != '_src'} for r in rows],
               'bibliographies': [{k: v for k, v in b.items()} for b in bib]},
              open(a.out + '.rows.json', 'w'), ensure_ascii=False)
    db_main = dict(db, annotations=[x for x in (db.get('annotations') or []) if x['type'] != 'comment'])
    drop = {(lbl, pos) for lbl, _, pos in unresolved}
    cmp_payload = dict(payload, passages=[dict(p, annotations=[x for x in p['annotations'] if not (
        x['type'] in ('folio', 'bampo') and (p['label'], x['start']) in drop)]) for p in payload['passages']])
    res = compare_db(cmp_payload, db_main, [b['_text'] for b in bib], skipped=SKIPPED_TYPES)
    res['problems'] += check_extras(db, titles, srcdesc, comments, payload.get('front', {}).get('restriction'))
    res['n_problems'] = len(res['problems']); res['ok'] = not res['problems']
    res['mode'] = 'COMMIT' if a.commit else 'ROLLBACK (dry run)'
    res['expected'] = expected
    res['unresolved_markers'] = unresolved
    res['skipped'] = dict(skipped)
    res['comments'] = creport
    res['titles'] = db.get('titles')
    res['source_description'] = db.get('source_descriptions') if variants else db.get('source_description')
    res['links'] = links
    res['restriction'] = db.get('restriction')
    res['stored_comments'] = db.get('comments')
    json.dump(res, open(a.out + ('.commit' if a.commit else '.dryrun') + '.result.json', 'w'), ensure_ascii=False, indent=1)
    print(json.dumps({k: res[k] for k in ('mode', 'db_counts', 'ok', 'problems')}, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
