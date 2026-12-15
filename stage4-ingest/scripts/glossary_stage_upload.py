#!/usr/bin/env python3
"""Upload the glossary of a vetted 84000 Word document into the staging tables
(staging.glossary_batches / _entries / _names), with a first pass of matching.

Pipeline (design/glossary-import-plan.md, schema/glossary-staging.md):
  1. parse     glossary_parse.py (same folder): rows, structure check (G-STRUCT)
  2. normalise variants split; curly apostrophes in Wylie; soft hyphens removed
  3. names     one staged name per variant (Bo-Ltn, Sa-Ltn, zh/Pi-Ltn, en);
               first Translation rendering = translationMain, the rest translationAlternative
  4. match     authority candidates from public.names (read only), scored as in glossary_match.py:
               matched / probable / ambiguous / new. Person and place entries are never 'matched'
               automatically (homonymous authorities are common): an exact match is 'probable'.
  5. validate  names of matched entries: existing (name_uuid) / new_variant / conflict / near_miss
  6. define    definition defaults for matched and new entries (standard marker, standard definition,
               similarity); an own definition identical to the standard -> overrideWithStandard;
               "use standard" with no standard -> left for the editor (copy from another
               publication in the editing tool); a blank definition -> standard if there is one,
               else 'none' for terms and texts, left open for people and places
  7. upload    batch + entries + names through the Supabase Data API (service_role), status in_review

Reads public.* (names, authorities, authority_classifications, glossaries, works); writes staging.* only.
Requires the `staging` schema to be exposed in the Data API (Dashboard > Project Settings > Data API).

Credentials: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from the environment, or from a .env file
in the current folder, the script's folder or any folder above it (e.g. ~/glossary_builder/.env).
Variables already set in the environment win over the .env file.

Usage:
  export SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=...   # or put them in .env
  python3 glossary_stage_upload.py toh60_vetted.docx --toh 60 --dry-run --out toh60_stage.json
  python3 glossary_stage_upload.py toh60_vetted.docx --toh 60 --out toh60_stage.json
Options:
  --work-uuid UUID       instead of --toh
  --replace              delete this work's earlier unpromoted batch first (cascades)
  --created-by UUID      your auth user id, recorded on the batch
  --offline              parse and build rows only, no database (implies --dry-run; all statuses pending)
  --allow-tracked-changes  stage a document that still has tracked changes (normally refused)
Dependencies: requests, lxml; optional pyewts (Tibetan Unicode for content_transformed).

Changes in 1.1 (2026-12-10, Toh 60 editor review; findings/glossary-editor-feedback-2026-12-10.md):
  - person / place: an exact match is 'probable', never 'matched' (term / text unchanged)
  - definitions compared on normalised text (tags, case, spacing, quote styles and final punctuation
    ignored); an own definition identical to the standard defaults to overrideWithStandard
  - blank definition: standard if the authority has one; else 'none' for term / text, open for person / place
"""
import argparse, collections, difflib, hashlib, html, json, os, re, sys, unicodedata, uuid, zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import glossary_parse  # noqa: E402

VERSION = 'glossary_stage_upload 1.1'
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
TABLE_CLASS = {'term': 'eft-term', 'person': 'eft-person', 'place': 'eft-place', 'text': 'eft-text'}
AUTO_MATCH_TYPES = ('term', 'text')          # person / place need an editor's confirmation
DEFINITION_REQUIRED_TYPES = ('person', 'place')  # need a definition for disambiguation
ACTIVE = ('staged', 'matching', 'in_review', 'ready')
SOFT = '­'
# authority labels that are placeholders, treated as empty (936 authorities auto-created by a migration)
PLACEHOLDER_LABELS = {'migration_glossaries_import'}

try:
    import pyewts
    _EWTS = pyewts.pyewts()
except Exception:  # optional
    _EWTS = None


# ---------------------------------------------------------------------------
# .env loading (no dependency): first .env found in the cwd, the script folder, or their parents
# ---------------------------------------------------------------------------
def load_dotenv():
    seen = set()
    for start in (Path.cwd(), Path(__file__).resolve().parent):
        for d in (start, *start.parents):
            f = d / '.env'
            if f in seen:
                continue
            seen.add(f)
            if f.is_file():
                for line in f.read_text(encoding='utf-8').splitlines():
                    m = re.match(r'\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$', line)
                    if not m or line.lstrip().startswith('#'):
                        continue
                    k, v = m.groups()
                    if len(v) >= 2 and v[0] == v[-1] and v[0] in '"\'':
                        v = v[1:-1]
                    else:
                        v = re.sub(r'\s+#.*$', '', v)
                    os.environ.setdefault(k, v)
                return f
    return None


# ---------------------------------------------------------------------------
# Data API client (PostgREST)
# ---------------------------------------------------------------------------
class Api:
    def __init__(self, url, key):
        import requests
        self.s = requests.Session()
        # SUPABASE_URL is the project URL; a bare PostgREST URL (local tests) may be given via SUPABASE_REST_URL
        self.base = os.environ.get('SUPABASE_REST_URL', url.rstrip('/') + '/rest/v1').rstrip('/') + '/'
        self.s.headers.update({'apikey': key, 'Authorization': f'Bearer {key}'})

    def _check(self, r):
        if r.status_code >= 400:
            raise SystemExit(f'Data API error {r.status_code} on {r.request.method} {r.url[:200]}: {r.text[:500]}')
        return r

    def get(self, table, params, schema='public', page=1000):
        out, start = [], 0
        while True:
            h = {'Accept-Profile': schema, 'Range-Unit': 'items', 'Range': f'{start}-{start + page - 1}'}
            r = self._check(self.s.get(self.base + table, params=params, headers=h))
            rows = r.json(); out += rows
            if len(rows) < page:
                return out
            start += page

    def get_in(self, table, col, values, params, schema='public', chunk=40):
        """GET with col=in.(...) over chunks of values."""
        values = sorted({v for v in values if v})
        out = []
        for i in range(0, len(values), chunk):
            p = dict(params); p[col] = 'in.(' + ','.join(quote(v) for v in values[i:i + chunk]) + ')'
            out += self.get(table, p, schema)
        return out

    def post(self, table, rows, schema='staging', chunk=200):
        for i in range(0, len(rows), chunk):
            h = {'Content-Profile': schema, 'Prefer': 'return=minimal', 'Content-Type': 'application/json'}
            self._check(self.s.post(self.base + table, data=json.dumps(rows[i:i + chunk]), headers=h))

    def patch(self, table, params, body, schema='staging'):
        h = {'Content-Profile': schema, 'Prefer': 'return=minimal', 'Content-Type': 'application/json'}
        self._check(self.s.patch(self.base + table, params=params, data=json.dumps(body), headers=h))

    def delete(self, table, params, schema='staging'):
        h = {'Content-Profile': schema, 'Prefer': 'return=minimal'}
        self._check(self.s.delete(self.base + table, params=params, headers=h))


def quote(v):
    """PostgREST in-list value: double-quoted, with backslash and double quote escaped."""
    return '"' + str(v).replace('\\', '\\\\').replace('"', '\\"') + '"'


# ---------------------------------------------------------------------------
# Normalisation helpers
# ---------------------------------------------------------------------------
def norm_space(s):
    return re.sub(r'\s+', ' ', (s or '').replace(SOFT, '')).strip()


def norm_wylie(s):
    return norm_space(s).replace("'", '’').replace('‘', '’')


def key(s, lang=None):
    """Comparison key: soft hyphens, spacing and apostrophe forms ignored; case ignored except in
    Wylie (Bo-Ltn), where capitals are meaningful (shA, Di, n+ya)."""
    k = norm_space(s).replace("'", '’').replace('‘', '’')
    return k if lang == 'Bo-Ltn' else k.lower()


def fold(s):
    """Diacritics and case folded, for near-miss detection."""
    return ''.join(c for c in unicodedata.normalize('NFD', key(s)) if not unicodedata.combining(c))


def lev(a, b, cap=3):
    if abs(len(a) - len(b)) > cap:
        return cap + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def text_of(h):
    return norm_space(html.unescape(re.sub(r'<[^>]+>', ' ', h or ''))).lower()


_QUOTES = str.maketrans({'‘': "'", '’': "'", '“': '"', '”': '"'})
_FINAL_PUNCT = re.compile(r'''[\s.,;:!?'")\]]+$''')


def norm_definition(h):
    """Definition text for comparison: tags stripped, entities decoded, lowercase, whitespace collapsed,
    curly quotes folded to straight, and punctuation at the end removed (a missing or different final
    full stop does not make two definitions different). Same rules as normalizeDefinition in the app."""
    return _FINAL_PUNCT.sub('', text_of(h).translate(_QUOTES)).strip()


def similarity(a_html, b_html):
    a, b = norm_definition(a_html), norm_definition(b_html)
    if not a or not b:
        return None
    if a == b:
        return 1.0
    return round(difflib.SequenceMatcher(None, a, b).ratio(), 3)


def case_forms(s):
    return {s, s.lower(), s[:1].upper() + s[1:]}


def has_tracked_changes(path):
    doc = zipfile.ZipFile(path).read('word/document.xml')
    return bool(re.search(rb'<w:(ins|del|moveFrom|moveTo)\b', doc))


# ---------------------------------------------------------------------------
# Build staged rows from the parsed glossary
# ---------------------------------------------------------------------------
def build(parsed, work_uuid, batch_uuid, work_xmlid, first_n):
    entries, names = [], []
    chinese_lang = parsed.get('chinese_lang')
    for idx, r in enumerate(parsed['rows']):
        eid = str(uuid.uuid4())
        issues = []
        code = r['skt_source'].strip().upper()
        if code and code not in glossary_parse.ATTESTATION:
            issues.append({'rule': 'G-SKTSRC', 'severity': 'warning',
                           'message': f'Unknown Skt Source code “{code}”; attestation left as sourceUnspecified.'})
        for ref in r.get('references', []):
            issues.append({'rule': 'I-REFLINK' if ref['standard'] else 'C-REF',
                           'severity': 'warning' if ref['standard'] else 'blocking',
                           'message': (f'Definition cites {ref["tag"]}: becomes a pending-link comment.' if ref['standard']
                                       else f'Malformed reference tag in definition: {ref["tag"]}')})
        if not r['definition']:
            issues.append({'rule': 'G-NODEF', 'severity': 'warning', 'message': 'The Word row has no definition.'})
        defn_html = r['definition_html']
        if r.get('standard_definition') == 'appended':
            defn_html = re.sub(r'\s*\+\s*use standard(?:\s+definition)?\.?\s*(?=</p>)', '', defn_html, flags=re.I)
        entry = {
            'uuid': eid, 'batch_uuid': batch_uuid, 'work_uuid': work_uuid,
            'row_ref': r['row'], 'table_type': r['type'], 'classification_xmlid': TABLE_CLASS[r['type']],
            'raw_cells': {k: r[k] for k in glossary_parse.COLS},
            'wylie': norm_wylie(r['wylie']) or None, 'sanskrit': norm_space(r['sanskrit']) or None,
            'skt_source': code if code in glossary_parse.ATTESTATION and code else None,
            'chinese': norm_space(r['chinese']) or None,
            'chinese_language': chinese_lang if r['chinese'] else None,
            'translation': norm_space(r['translation']) or None, 'alternatives': norm_space(r['alternatives']) or None,
            'definition_raw': r['definition'] or None, 'definition_html': defn_html or None,
            'standard_marker': r.get('standard_definition') or 'none',
            'reference_tags': r.get('references', []), 'word_comments': r.get('comments', []),
            'authority_status': 'pending', 'authority_candidates': [], 'new_authority': None,
            'glossary_xmlid': f'{work_xmlid}-{first_n + idx}' if work_xmlid else None,
            'issues': issues,
        }
        entries.append(entry)

        seen, pos = set(), collections.Counter()

        def add(col, lang, content, **kw):
            content = norm_wylie(content) if lang == 'Bo-Ltn' else norm_space(content)
            if not content or (lang, content) in seen:
                return
            seen.add((lang, content)); pos[col] += 1
            names.append({'uuid': str(uuid.uuid4()), 'entry_uuid': eid, 'batch_uuid': batch_uuid,
                          'source_column': col, 'position': pos[col], 'language': lang, 'content': content,
                          'content_transformed': (_EWTS.toUnicode(content.replace('’', "'")) if lang == 'Bo-Ltn' and _EWTS else None),
                          'term_type': kw.get('term_type'), 'attestation': kw.get('attestation'),
                          'gloss_mode': 'match', 'verified': 'false', 'name_status': 'pending', 'issues': []})

        for v in r['wylie_variants']:
            add('wylie', 'Bo-Ltn', v, attestation='attestedSource')
        sa_att = glossary_parse.ATTESTATION.get(code) or 'sourceUnspecified'
        for v in r['sanskrit_variants']:
            add('sanskrit', 'Sa-Ltn', v, attestation=sa_att)
        if r['chinese']:
            for v in glossary_parse.split_variants(r['chinese']):
                add('chinese', chinese_lang or 'zh', v, attestation='attestedSource')
        for i, v in enumerate(r['translation_variants']):
            add('translation', 'en', v, term_type='translationMain' if i == 0 else 'translationAlternative')
        for v in r['alternative_variants']:
            add('alternatives', 'en', v, term_type='translationAlternative')
    return entries, names


# ---------------------------------------------------------------------------
# Matching (read-only lookups in public.*)
# ---------------------------------------------------------------------------
def score(entry, enames, cand):
    """cand: {'names': {lang: {key: name_row}}, 'class': set, 'works': int, ...}"""
    by = collections.defaultdict(set)
    for n in enames:
        by[n['language']].add(key(n['content'], n['language']))
    ev = {
        'bo': bool(by['Bo-Ltn'] & set(cand['names'].get('Bo-Ltn', {}))) or
              (not by['Bo-Ltn'] and bool((by['zh'] | by['Pi-Ltn']) & (set(cand['names'].get('zh', {})) | set(cand['names'].get('Pi-Ltn', {}))))),
        'sa': bool(by['Sa-Ltn'] & set(cand['names'].get('Sa-Ltn', {}))),
        'en': bool(by['en'] & set(cand['names'].get('en', {}))),
        'type': entry['classification_xmlid'] in cand['class'],
    }
    return 3 * ev['bo'] + 2 * ev['sa'] + 2 * ev['en'] + ev['type'], ev


def decide(entry, enames, cands):
    """Same rules as glossary_match.py v1.1."""
    if not cands:
        return 'new', [], []
    scored = []
    for a, c in cands.items():
        s, ev = score(entry, enames, c)
        scored.append({'authority_uuid': a, 'headword': c['headword'], 'label': c['label'],
                       'classifications': sorted(c['class']), 'works': c['works'], 'score': s, 'evidence': ev,
                       'has_standard_definition': bool(c['definition'])})
    scored.sort(key=lambda x: (-x['score'], -x['works']))
    top, ev = scored[0], scored[0]['evidence']
    has_skt = any(n['language'] == 'Sa-Ltn' for n in enames)
    strong = ev['bo'] and (ev['sa'] or not has_skt) and ev['en']
    notes = []
    ties = [c for c in scored if c['score'] == top['score']]
    if len(ties) > 1:
        if top['works'] >= 5 * max(1, ties[1]['works']):
            status = 'probable'
            notes.append(f'Tie with {len(ties) - 1} other authority(ies); the most-used one is suggested '
                         f'({top["works"]} works vs {ties[1]["works"]}). Possible duplicate authorities or homonyms.')
        else:
            status = 'ambiguous'
            notes.append(f'{len(ties)} authorities have identical evidence: duplicate authorities, or homonyms.')
    elif strong and ev['type']:
        if entry['table_type'] in AUTO_MATCH_TYPES:
            status = 'matched'
        else:
            status = 'probable'
            notes.append(f'Exact match, but distinct {entry["table_type"]} authorities often share a name: '
                         'confirm that this is the same one.')
    else:
        status = 'probable'
    if has_skt and ev['bo'] and ev['en'] and not ev['sa']:
        notes.append(f'Sanskrit “{entry["sanskrit"]}” is not among the names of “{top["headword"]}”: new variant or typo?')
    if not ev['bo'] and ev['sa']:
        notes.append(f'Wylie “{entry["wylie"]}” is not among the authority’s names: new Tibetan variant?')
    if not ev['en']:
        notes.append(f'Translation “{entry["translation"]}” is not among the authority’s English names.')
    if not ev['type']:
        notes.append(f'Authority classification {", ".join(top["classifications"]) or "none"} differs from table “{entry["table_type"]}”.')
    return status, scored[:5], notes


def validate_names(enames, auth, global_hits):
    """Set name_status for the names of an entry whose authority is known."""
    for n in enames:
        k = key(n['content'], n['language'])
        mine = auth['names'].get(n['language'], {})
        if k in mine:
            n['name_status'], n['name_uuid'] = 'existing', mine[k]['uuid']
            continue
        if n['language'] != 'en':
            other = [h for h in global_hits.get((n['language'], k), []) if h['authority_uuid'] != auth['uuid']]
            if other:
                n['name_status'], n['conflict_authority_uuid'] = 'conflict', other[0]['authority_uuid']
                n['issues'].append({'rule': 'G-NAMECONFLICT', 'severity': 'blocking',
                                    'message': f'“{n["content"]}” is a name of another authority ({other[0]["authority_uuid"]}).'})
                continue
            f = fold(n['content'])
            near = [m['content'] for kk, m in mine.items() if fold(kk) != f and lev(fold(kk), f) <= (1 if len(f) <= 5 else 2)]
            same_fold = [m['content'] for kk, m in mine.items() if fold(kk) == f]
            if same_fold or near:
                n['name_status'], n['near_miss_of'] = 'near_miss', (same_fold or near)[0]
                n['issues'].append({'rule': 'O-NEARMISS', 'severity': 'blocking',
                                    'message': f'“{n["content"]}” is close to the existing name “{n["near_miss_of"]}”: typo?'})
                continue
        n['name_status'] = 'new_variant'


def apply_definition(entry, auth):
    """Default definition decision. auth: candidate dict or None (new authority).

    | Word definition            | standard | -> rend / source / final                                   |
    | "use standard" (only)      | yes      | overrideWithStandard / standard / null                     |
    | "use standard" (only)      | no       | open, G-DEFCOPY (copy from another publication)            |
    | own + "use standard"       | yes      | appendWithStandard / own / own                             |
    | own + "use standard"       | no       | incompatibleWithStandard / own / own, G-NOSTD              |
    | own, identical to standard | yes      | overrideWithStandard / standard / null, G-DEFSAME          |
    | own, similarity >= 0.9     | yes      | incompatibleWithStandard / own / own, G-DEFSAME (confirm)  |
    | own                        | any      | incompatibleWithStandard / own / own                       |
    | blank                      | yes      | overrideWithStandard / standard / null                     |
    | blank, term / text         | no       | incompatibleWithStandard / none / null                     |
    | blank, person / place      | no       | open: a disambiguating definition is required              |
    """
    std = auth['definition'] if auth else None
    marker, own = entry['standard_marker'], entry['definition_html']
    if marker == 'only':
        if std:
            entry.update(definition_rend='overrideWithStandard', definition_source='standard', definition_final=None)
        else:
            entry['issues'].append({'rule': 'G-DEFCOPY', 'severity': 'warning',
                                    'message': '“Use standard”, but the authority has no standard definition: '
                                               'copy an entry definition from another publication, or write one.'})
    elif marker == 'appended':
        if std:
            entry.update(definition_rend='appendWithStandard', definition_source='own', definition_final=own)
        else:
            entry.update(definition_rend='incompatibleWithStandard', definition_source='own', definition_final=own)
            entry['issues'].append({'rule': 'G-NOSTD', 'severity': 'warning',
                                    'message': 'Own text + “use standard definition”, but there is no standard: own text kept.'})
    elif norm_definition(own):
        entry.update(definition_rend='incompatibleWithStandard', definition_source='own', definition_final=own)
        if std:
            sim = similarity(own, std)
            entry['definition_similarity'] = sim
            if sim == 1.0:
                entry.update(definition_rend='overrideWithStandard', definition_source='standard', definition_final=None)
                entry['issues'].append({'rule': 'G-DEFSAME', 'severity': 'warning',
                                        'message': 'Own definition is identical to the standard: standard used, '
                                                   'the entry definition will be removed.'})
            elif sim is not None and sim >= 0.9:
                entry['issues'].append({'rule': 'G-DEFSAME', 'severity': 'warning',
                                        'message': f'Own definition is near-identical to the standard ({sim}): '
                                                   'confirm that the difference is intended.'})
    elif std:
        entry.update(definition_rend='overrideWithStandard', definition_source='standard', definition_final=None)
    elif entry['table_type'] in DEFINITION_REQUIRED_TYPES:
        entry['issues'].append({'rule': 'G-NODEF', 'severity': 'warning',
                                'message': f'A {entry["table_type"]} needs a short definition for disambiguation '
                                           '(e.g. “Name of a city.”): write one or copy one from another publication.'})
    else:
        entry.update(definition_rend='incompatibleWithStandard', definition_source='none', definition_final=None)


def prematch(api, entries, names):
    by_entry = collections.defaultdict(list)
    for n in names:
        by_entry[n['entry_uuid']].append(n)
    # 1. global lookup of the non-English names (exact content, a few case forms, soft hyphens ignored)
    wanted = collections.defaultdict(set)
    for n in names:
        if n['language'] != 'en':
            if n['language'] == 'Bo-Ltn':  # Wylie is case-sensitive; apostrophes stored either way
                wanted[n['language']] |= {n['content'], n['content'].replace('’', "'")}
            else:
                wanted[n['language']] |= case_forms(n['content'])
    global_hits = collections.defaultdict(list)
    for lang, vals in wanted.items():
        for h in api.get_in('names', 'content', vals, {'select': 'uuid,authority_uuid,language,content', 'language': f'eq.{lang}'}):
            global_hits[(lang, key(h['content'], lang))].append(h)
    # 2. candidate authorities per entry
    cand_ids = {}
    for e in entries:
        ids = set()
        for n in by_entry[e['uuid']]:
            if n['language'] != 'en':
                ids |= {h['authority_uuid'] for h in global_hits.get((n['language'], key(n['content'], n['language'])), [])}
        cand_ids[e['uuid']] = ids
    all_ids = set().union(*cand_ids.values()) if cand_ids else set()
    # 3. details of all candidates
    auths = {a['uuid']: {'uuid': a['uuid'], 'headword': a['headword'],
                         'label': None if (a.get('label') or '').strip() in PLACEHOLDER_LABELS else a.get('label'), 'definition': a.get('definition'),
                         'names': collections.defaultdict(dict), 'class': set(), 'works': 0}
             for a in api.get_in('authorities', 'uuid', all_ids, {'select': 'uuid,headword,label,definition'})}
    for n in api.get_in('names', 'authority_uuid', all_ids, {'select': 'uuid,authority_uuid,language,content'}):
        if n['authority_uuid'] in auths:
            auths[n['authority_uuid']]['names'][n['language']][key(n['content'], n['language'])] = n
    for c in api.get_in('authority_classifications', 'authority_uuid', all_ids, {'select': 'authority_uuid,classification_xmlId'}):
        if c['authority_uuid'] in auths and c.get('classification_xmlId'):
            auths[c['authority_uuid']]['class'].add(c['classification_xmlId'])
    works = collections.defaultdict(set)
    for g in api.get_in('glossaries', 'authority_uuid', all_ids, {'select': 'authority_uuid,work_uuid', 'termType': 'eq.translationMain'}, chunk=20):
        works[g['authority_uuid']].add(g['work_uuid'])
    for a, ws in works.items():
        if a in auths:
            auths[a]['works'] = len(ws)
    # 4. decide, validate names, default definitions
    for e in entries:
        en = by_entry[e['uuid']]
        status, cands, notes = decide(e, en, {a: auths[a] for a in cand_ids[e['uuid']] if a in auths})
        e['authority_status'], e['authority_candidates'] = status, cands
        e['issues'] += [{'rule': 'G-MATCH', 'severity': 'warning', 'message': m} for m in notes]
        if status == 'matched':
            e['authority_uuid'] = cands[0]['authority_uuid']
            validate_names(en, auths[e['authority_uuid']], global_hits)
            apply_definition(e, auths[e['authority_uuid']])
        elif status == 'new':
            sa = next((n['content'] for n in en if n['language'] == 'Sa-Ltn'), None)
            bo = next((n['content'] for n in en if n['language'] == 'Bo-Ltn'), None)
            hw, hl = (sa, 'Sa-Ltn') if sa else (bo, 'Bo-Ltn') if bo else (e['translation'], 'en')
            e['new_authority'] = {'headword': hw, 'headword_language': hl,
                                  'label': f'{(hw or "").upper()} ({bo})' if bo and hl != 'Bo-Ltn' else (hw or '').upper(),
                                  'classification_xmlid': e['classification_xmlid']}
            for n in en:  # nothing exists yet; conflicts still matter (the name may belong to another authority)
                hits = global_hits.get((n['language'], key(n['content'], n['language'])), []) if n['language'] != 'en' else []
                n['name_status'] = 'new_variant'
                if hits:
                    n['name_status'], n['conflict_authority_uuid'] = 'conflict', hits[0]['authority_uuid']
            apply_definition(e, None)
    return auths


# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('docx')
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument('--toh'); g.add_argument('--work-uuid')
    ap.add_argument('--work-xmlid', help='needed only with --offline')
    ap.add_argument('--out', default=None, help='write the payload and report as JSON')
    ap.add_argument('--dry-run', action='store_true'); ap.add_argument('--offline', action='store_true')
    ap.add_argument('--replace', action='store_true'); ap.add_argument('--created-by')
    ap.add_argument('--allow-tracked-changes', action='store_true')
    a = ap.parse_args()
    if a.offline:
        a.dry_run = True

    path = Path(a.docx)
    sha = hashlib.sha256(path.read_bytes()).hexdigest()
    if has_tracked_changes(path) and not a.allow_tracked_changes:
        raise SystemExit('Refused: the document still has tracked changes. Accept or reject them in Word first '
                         '(or pass --allow-tracked-changes for a test run).')
    parsed = glossary_parse.run(str(path))
    if parsed['structure']:
        for s in parsed['structure']:
            print('G-STRUCT:', s['where'], '—', s['issue'], file=sys.stderr)
        raise SystemExit('Refused: glossary structure problems (G-STRUCT). Fix them in Word and re-run pre-ingest.')

    api = None
    if not a.offline:
        env_file = load_dotenv()
        if env_file:
            print(f'Read settings from {env_file}')
        url, k = os.environ.get('SUPABASE_URL'), os.environ.get('SUPABASE_SERVICE_ROLE_KEY')
        if not url or not k:
            raise SystemExit('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or use --offline).')
        api = Api(url, k)

    # work
    if api:
        if a.work_uuid:
            w = api.get('works', {'select': 'uuid,toh,xmlId,title', 'uuid': f'eq.{a.work_uuid}'})
        else:
            t = a.toh.lower().removeprefix('toh')
            w = api.get('works', {'select': 'uuid,toh,xmlId,title', 'toh': f'in.({quote(t)},{quote("toh" + t)})'})
        if len(w) != 1:
            raise SystemExit(f'Work not found or not unique ({len(w)} rows).')
        work = w[0]
    else:
        work = {'uuid': a.work_uuid or '00000000-0000-0000-0000-000000000000', 'toh': a.toh, 'xmlId': a.work_xmlid, 'title': None}
    toh = 'toh' + str(work.get('toh') or a.toh or '').lower().removeprefix('toh')
    print(f'Work: {toh} {work.get("title") or ""} ({work["uuid"]}, {work.get("xmlId")})')

    # earlier batches, and numbering after any live glossary entries
    first_n = 1
    if api:
        prev = api.get('glossary_batches', {'select': 'uuid,status,source_sha256,created_at', 'work_uuid': f'eq.{work["uuid"]}'}, schema='staging')
        active = [b for b in prev if b['status'] in ACTIVE]
        if active and not a.replace:
            raise SystemExit(f'Refused: this work already has an unpromoted batch ({active[0]["uuid"]}, {active[0]["status"]}). '
                             'Finish or abandon it, or re-run with --replace to delete it and stage again.')
        live = api.get('glossaries', {'select': 'glossary_xmlId', 'work_uuid': f'eq.{work["uuid"]}', 'termType': 'eq.translationMain'})
        nums = [int(m.group(1)) for x in live if (m := re.search(r'-(\d+)$', x.get('glossary_xmlId') or ''))]
        if live:
            print(f'Note: the work already has {len(live)} live glossary entries; new glossary_xmlIds start after them.')
        first_n = max(nums, default=0) + 1
    else:
        active = []

    batch_uuid = str(uuid.uuid4())
    entries, names = build(parsed, work['uuid'], batch_uuid, work.get('xmlId'), first_n)
    if api:
        prematch(api, entries, names)
    batch = {'uuid': batch_uuid, 'work_uuid': work['uuid'], 'work_xmlid': work.get('xmlId') or '', 'toh': toh,
             'source_file': path.name, 'source_sha256': sha, 'parser_version': 'glossary_parse v3',
             'matcher_version': None if a.offline else VERSION, 'status': 'staged' if a.offline else 'in_review',
             'created_by': a.created_by,
             'notes': f'Staged by {VERSION}: {len(entries)} entries, {len(names)} names.'}

    summary = {
        'entries': len(entries), 'names': len(names),
        'by_table': dict(collections.Counter(e['table_type'] for e in entries)),
        'authority_status': dict(collections.Counter(e['authority_status'] for e in entries)),
        'name_status': dict(collections.Counter(n['name_status'] for n in names)),
        'standard_marker': dict(collections.Counter(e['standard_marker'] for e in entries)),
        'definition_source': dict(collections.Counter(e.get('definition_source') or 'undecided' for e in entries)),
        'issues': dict(collections.Counter(i['rule'] for e in entries for i in e['issues'])),
    }
    print(json.dumps(summary, ensure_ascii=False, indent=1))

    # every row of a bulk insert must carry the same columns
    for rows, extra in ((entries, ('authority_uuid', 'definition_rend', 'definition_source', 'definition_final',
                                   'definition_similarity')),
                        (names, ('name_uuid', 'conflict_authority_uuid', 'near_miss_of'))):
        for r in rows:
            for c in extra:
                r.setdefault(c, None)
    if a.out:
        Path(a.out).write_text(json.dumps({'batch': batch, 'summary': summary, 'entries': entries, 'names': names},
                                          ensure_ascii=False, indent=1))
        print('Payload written to', a.out)
    if a.dry_run:
        print('Dry run: nothing written.')
        return

    if active:
        for b in active:
            api.delete('glossary_batches', {'uuid': f'eq.{b["uuid"]}'})
            print('Deleted earlier batch', b['uuid'])
    api.post('glossary_batches', [batch])
    try:
        api.post('glossary_entries', entries)
        api.post('glossary_names', names)
    except SystemExit:
        api.delete('glossary_batches', {'uuid': f'eq.{batch_uuid}'})  # roll back (cascades)
        print('Upload failed; the batch was removed again.', file=sys.stderr)
        raise
    blockers = api.get('glossary_promotion_blockers', {'select': 'rule', 'batch_uuid': f'eq.{batch_uuid}'}, schema='staging')
    print(f'Uploaded batch {batch_uuid}: {len(entries)} entries, {len(names)} names.')
    print('Promotion blockers:', dict(collections.Counter(b['rule'] for b in blockers)))


if __name__ == '__main__':
    main()
