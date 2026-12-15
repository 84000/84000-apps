#!/usr/bin/env python3
"""Score authority candidates for each Word glossary row.

Inputs: glossary.json (glossary_parse.py) and candidates.json (rows of
r, a, langs, hw, t, w, en from the authority-candidates SQL).
Output: per-row decision with status:
  matched    - one clear authority: Tibetan + (Sanskrit or English) agree, type agrees.
               Terms and texts only: for people and places this is 'probable' (v1.1, 2026-12-10),
               because distinct authorities often share a name.
  probable   - best candidate is clear but evidence is partial, or a person / place (review)
  ambiguous  - two or more candidates tie (editor chooses)
  new        - no existing authority shares the Tibetan or Sanskrit (create one)
"""
import argparse, json, collections, math

PREFIX = {'term': 't', 'person': 'p', 'place': 'l', 'text': 'x'}
AUTO_MATCH_TYPES = ('term', 'text')


def norm(s):
    return s.lower().replace('’', "'").strip()


def score(row, c):
    langs = set(c['langs'].split('+'))
    en = {norm(x) for x in (c.get('en') or '').split(';') if x.strip()}
    trans = {norm(x) for x in row['translation_variants'] + row['alternative_variants']}
    ev = {'bo': 'Bo' in langs, 'sa': 'Sa' in langs, 'en': bool(en & trans),
          'type': (c.get('t') or '') .find(row['type']) >= 0}
    s = 3 * ev['bo'] + 2 * ev['sa'] + 2 * ev['en'] + 1 * ev['type']
    return s, ev


def decide(row, cands):
    if not cands:
        return {'status': 'new', 'candidates': [], 'notes': []}
    scored = []
    for c in cands:
        s, ev = score(row, c)
        scored.append({'authority_uuid': c['a'], 'headword': c['hw'], 'type': c.get('t'), 'works': c['w'],
                       'en': c.get('en'), 'score': s, 'evidence': ev})
    scored.sort(key=lambda x: (-x['score'], -x['works']))
    top = scored[0]; ev = top['evidence']
    second = scored[1]['score'] if len(scored) > 1 else -1
    has_skt = bool(row['sanskrit_variants'])
    strong = ev['bo'] and (ev['sa'] or not has_skt) and ev['en']
    notes = []
    ties = [c for c in scored if c['score'] == top['score']]
    if len(ties) > 1:
        # same evidence on several authorities: usually duplicate authorities in the DB.
        if top['works'] >= 5 * max(1, ties[1]['works']):
            status = 'probable'
            notes.append(f"tie with {len(ties) - 1} other authority(ies); suggesting the most-used one "
                         f"({top['works']} works vs {ties[1]['works']}). Possible duplicate authorities or homonyms.")
        else:
            status = 'ambiguous'
            notes.append(f"{len(ties)} authorities have identical evidence; possible duplicate authorities, or distinct homonyms (e.g. several people of the same name).")
    elif strong and ev['type']:
        if row['type'] in AUTO_MATCH_TYPES:
            status = 'matched'
        else:
            status = 'probable'
            notes.append(f"exact match, but distinct {row['type']} authorities often share a name: confirm it is the same one")
    else:
        status = 'probable'
    if has_skt and ev['bo'] and ev['en'] and not ev['sa']:
        notes.append(f"Sanskrit '{row['sanskrit']}' not among the authority's names (headword '{top['headword']}'): "
                     "new variant or typo?")
    if not ev['bo'] and ev['sa']:
        notes.append(f"Wylie '{row['wylie']}' not among the authority's names: new Tibetan variant?")
    if not ev['en']:
        notes.append(f"translation '{row['translation']}' not among the authority's English names")
    if not ev['type']:
        notes.append(f"authority type '{top['type']}' differs from table '{row['type']}'")
    return {'status': status, 'candidates': scored[:4], 'notes': notes}


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('glossary'); ap.add_argument('candidates'); ap.add_argument('--out', required=True)
    a = ap.parse_args()
    g = json.load(open(a.glossary)); cands = json.load(open(a.candidates))
    by = collections.defaultdict(list)
    for c in cands:
        by[c['r']].append(c)
    out = []
    for row in g['rows']:
        rid = PREFIX[row['type']] + row['row'].split('-')[1]
        d = decide(row, by.get(rid, []))
        out.append({'row': row['row'], 'type': row['type'], 'wylie': row['wylie'], 'sanskrit': row['sanskrit'],
                    'translation': row['translation'], 'attestation': row['attestation'], **d})
    json.dump(out, open(a.out, 'w'), ensure_ascii=False, indent=1)
    print(collections.Counter(x['status'] for x in out))
    print(collections.Counter((x['type'], x['status']) for x in out))
