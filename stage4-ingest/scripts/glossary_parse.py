#!/usr/bin/env python3
"""Parse the glossary tables of an 84000 translation .docx into JSON rows, and
check the glossary STRUCTURE (rule G-STRUCT, rules v2).

Each table follows a Heading1 named terms / people / places / texts (texts optional)
and has 7 columns: Tibetan Wylie | Sanskrit | Skt Source | Chinese | Translation |
Definition | Alternatives. The Chinese column may hold Pali if used consistently.
A blank Tibetan cell is valid (Sanskrit- or Chinese-only sources).

Content validation (authorities, names, definitions, duplicates) is NOT done here:
it runs post-ingest in the glossary staging tables.

Usage: python3 -I glossary_parse.py input.docx --out glossary.json
"""
import argparse, json, re, zipfile, collections
from lxml import etree

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
TABLE_TYPES = {'terms': 'term', 'people': 'person', 'places': 'place', 'texts': 'text'}
COLS = ['wylie', 'sanskrit', 'skt_source', 'chinese', 'translation', 'definition', 'alternatives']
ATTESTATION = {
    'AS': 'attestedSource', 'AO': 'attestedOther', 'AD': 'attestedDictionary',
    'AA': 'attestedApproximate', 'RP': 'reconstructedPhonetic', 'RS': 'reconstructedSemantic',
    'SU': 'sourceUnspecified', '': None,
}
RUN_STYLE_HTML = {
    'text-sa': ('<span class="foreign text-sa" lang="sa-LATN">', '</span>'),
    'foreign': ('<span class="foreign" lang="sa-LATN">', '</span>'),
    'term': ('<span class="foreign text-sa" lang="sa-LATN">', '</span>'),
    'text-wy': ('<span class="foreign text-wy" lang="bo-LATN">', '</span>'),
    'text-en': ('<span class="text-en">', '</span>'),
    'Emphasis': ('<em>', '</em>'),
    'HTMLCite': ('<cite>', '</cite>'),
    'ignore': ('<span class="ignore">', '</span>'),
    'translation': ('<span class="translation">', '</span>'),
}
REF_STD = re.compile(r'<Reference Toh (\d+[a-z]?(?:-\d+[a-z]?)?)(?:\s+([^<>]*?))?\s*>')
CJK = re.compile('[㐀-鿿豈-﫿\U00020000-\U0002ffff]')
STD_DEF = re.compile(r'^\s*(?:\+\s*)?(?:use\s+)?standard(?:\s+definition)?\.?\s*$', re.I)


def cell_text(tc):
    return ' '.join(''.join(t.text or '' for t in p.iter(W + 't')) for p in tc.iter(W + 'p')).strip()


def clean(s):
    return re.sub(r'\s+', ' ', s.replace('﻿', '').replace('​', '')).strip()


def cell_html(tc):
    paras = []
    for p in tc.iter(W + 'p'):
        out = []
        for r in p.iter(W + 'r'):
            txt = ''.join(t.text or '' for t in r.iter(W + 't'))
            if not txt:
                continue
            txt = txt.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
            rpr = r.find(W + 'rPr')
            rs = rpr.find(W + 'rStyle') if rpr is not None else None
            sty = rs.get(W + 'val') if rs is not None else None
            ital = rpr is not None and rpr.find(W + 'i') is not None and \
                rpr.find(W + 'i').get(W + 'val') not in ('0', 'false')
            if sty in RUN_STYLE_HTML:
                o, c = RUN_STYLE_HTML[sty]; txt = o + txt + c
            elif ital:
                txt = '<em>' + txt + '</em>'
            out.append(txt)
        s = ''.join(out).strip()
        if s:
            paras.append(s)
    return ''.join(f'<p class="definition">{s}</p>' for s in paras)


def split_variants(s):
    return [v.strip() for v in re.split(r'\s*[,;]\s*', s) if v.strip()]


def run(path):
    z = zipfile.ZipFile(path)
    doc = etree.fromstring(z.read('word/document.xml'))
    comments = {}
    if 'word/comments.xml' in z.namelist():
        cm = etree.fromstring(z.read('word/comments.xml'))
        for c in cm.findall(W + 'comment'):
            comments[c.get(W + 'id')] = {'author': c.get(W + 'author'),
                                         'text': ' '.join(''.join(t.text or '' for t in p.iter(W + 't')) for p in c.iter(W + 'p'))}
    body = doc.find(W + 'body')
    rows, structure, notes = [], [], []
    current, in_glossary, heading_name, heading_idx = None, False, None, None
    seen_tables = collections.Counter()
    paras = list(doc.iter(W + 'p'))
    pidx = {id(p): i for i, p in enumerate(paras)}
    for el in body.iter(W + 'p', W + 'tbl'):
        if el.tag == W + 'p' and el.getparent().tag == W + 'body':
            ps = el.find(f'{W}pPr/{W}pStyle')
            txt = ''.join(t.text or '' for t in el.iter(W + 't')).strip().lower()
            if ps is not None and ps.get(W + 'val') == 'Heading1':
                if txt.startswith('glossary'):
                    in_glossary = True; current = None; heading_name = None; continue
                if in_glossary:
                    current = TABLE_TYPES.get(txt); heading_name = txt; heading_idx = pidx[id(el)]
                    if current:
                        seen_tables[current] += 1
                        if seen_tables[current] > 1:
                            structure.append({'where': f'heading “{txt}”', 'para': heading_idx,
                                              'issue': f'Duplicate glossary table heading “{txt}”.'})
        elif el.tag == W + 'tbl' and in_glossary and el.getparent().tag == W + 'body':
            if current is None:
                structure.append({'where': f'table after “{heading_name or "Glossary"}”', 'para': heading_idx,
                                  'issue': f'Glossary table not preceded by a Heading 1 named terms, people, places or texts '
                                           f'(found “{heading_name or "none"}”).'})
                continue
            trs = el.findall(W + 'tr')
            header = [cell_text(tc).lower() for tc in trs[0].findall(W + 'tc')] if trs else []
            if len(header) != 7:
                structure.append({'where': f'{current} table', 'para': heading_idx,
                                  'issue': f'Table has {len(header)} columns; the template has 7 '
                                           f'(Tibetan Wylie · Sanskrit · Skt Source · Chinese · Translation · Definition · Alternatives).'})
                continue
            for i, tr in enumerate(trs[1:], 1):
                tcs = tr.findall(W + 'tc')
                vals = [cell_text(tc) for tc in tcs]
                if not any(v.strip('﻿​ ') for v in vals):
                    continue
                if len(tcs) != 7:
                    structure.append({'where': f'{current}-{i}', 'para': heading_idx,
                                      'issue': f'Row has {len(tcs)} cells; expected 7.'})
                    continue
                vals = [clean(v) for v in vals]
                row = dict(zip(COLS, vals))
                row['definition_html'] = cell_html(tcs[5])
                row['type'] = current
                row['row'] = f'{current}-{i}'
                row['comments'] = [comments[c.get(W + 'id')] for c in tr.iter(W + 'commentRangeStart')
                                   if c.get(W + 'id') in comments]
                row['wylie_variants'] = split_variants(row['wylie'])
                row['sanskrit_variants'] = split_variants(row['sanskrit'])
                row['translation_variants'] = split_variants(row['translation'])
                row['alternative_variants'] = split_variants(row['alternatives'])
                code = row['skt_source'].strip().upper()
                row['attestation'] = ATTESTATION.get(code)
                if code not in ATTESTATION:
                    notes.append({'row': row['row'], 'note': f'unknown Skt Source code {code!r} (staging)'})
                # v3: standard-definition markers ("Standard definition.", "use standard definition",
                # "use standard", or a custom definition followed by "+ use standard definition")
                d = row['definition']
                row['standard_definition'] = ('only' if STD_DEF.match(d) else
                                              'appended' if re.search(r'\+\s*use standard', d, re.I) else None)
                row['references'] = []
                for m in re.finditer(r'<[^<>]*>', row['definition']):
                    s = REF_STD.fullmatch(m.group(0))
                    row['references'].append({'tag': m.group(0), 'standard': bool(s),
                                              'target': ('toh' + s.group(1)) if s else None})
                rows.append(row)
    # Chinese column: Chinese or Pali, consistently
    filled = [r for r in rows if r['chinese']]
    kinds = collections.Counter('zh' if CJK.search(r['chinese']) else 'Pi-Ltn' for r in filled)
    chinese_lang = None
    if len(kinds) == 1:
        chinese_lang = next(iter(kinds))
    elif len(kinds) > 1:
        sample = {k: [r['row'] for r in filled if ('zh' if CJK.search(r['chinese']) else 'Pi-Ltn') == k][:5] for k in kinds}
        structure.append({'where': 'Chinese column', 'para': None,
                          'issue': f'The Chinese column mixes Chinese ({kinds["zh"]} rows, e.g. {", ".join(sample["zh"])}) and '
                                   f'Latin-script/Pali ({kinds["Pi-Ltn"]} rows, e.g. {", ".join(sample["Pi-Ltn"])}). '
                                   'It may hold Pali only if used so consistently.'})
    if not in_glossary:
        structure.append({'where': 'document', 'para': None, 'issue': 'No Glossary section (Heading 1 “Glossary”) found.'})
    for t in ('term', 'person', 'place'):
        if in_glossary and not seen_tables[t]:
            structure.append({'where': 'Glossary', 'para': None,
                              'issue': f'Missing glossary table “{ {v: k for k, v in TABLE_TYPES.items()}[t] }” (only “texts” may be omitted).'})
    return {'rows': rows, 'structure': structure, 'notes': notes, 'chinese_lang': chinese_lang,
            'tables': {k: sum(1 for r in rows if r['type'] == v) for k, v in TABLE_TYPES.items()},
            'tables_present': [k for k, v in TABLE_TYPES.items() if seen_tables[v]]}


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('docx'); ap.add_argument('--out', required=True)
    a = ap.parse_args()
    res = run(a.docx)
    json.dump(res, open(a.out, 'w'), ensure_ascii=False, indent=1)
    print('rows:', len(res['rows']), res['tables'], 'present:', res['tables_present'])
    print('structure issues:', len(res['structure']), 'chinese column:', res['chinese_lang'])
