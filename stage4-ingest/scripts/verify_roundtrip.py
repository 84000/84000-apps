#!/usr/bin/env python3
"""Round-trip check for the updated .docx (pre-ingest step 8).

Accept all of Claude's tracked changes (accept_all.py), re-run the converter, and compare
with the converter output of the source: passage labels must be identical, and every text
difference must be explained by a logged change. Also checks that every original Word
comment is still present.

usage: verify_roundtrip.py --source src.docx --updated updated.docx --passages src.passages.json
                           --log preingest_log.json --toh toh60 --work-xmlid UT… --scripts DIR --out roundtrip.json

With --db, compares the payload with what the ingest stored in the local database instead:
       verify_roundtrip.py --db --passages src.passages.json --docx src.docx --work-uuid … --out db_roundtrip.json
"""
import argparse, json, subprocess, sys, zipfile, collections, difflib, os
from lxml import etree

Wn = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'


def comments(path):
    z = zipfile.ZipFile(path)
    if 'word/comments.xml' not in z.namelist():
        return []
    root = etree.fromstring(z.read('word/comments.xml'))
    return [(c.get(Wn + 'author'), ''.join(t.text or '' for t in c.iter(Wn + 't'))) for c in root.findall(Wn + 'comment')]


def _key(t, s, e, c):
    return (t, s, e, json.dumps(c, ensure_ascii=False, sort_keys=True))


def compare_db(payload, db, bib_texts, skipped=()):
    """Compare the converter payload with the rows stored for the work (ingest round trip).

    db: {'passages', 'annotations', 'bibliographies'} as exported by ingest_sql.export_sql.
    """
    import html as _html, re as _re
    P = sorted(payload['passages'], key=lambda p: p['sort'])
    front = payload.get('front') or {}
    variants = dict(front.get('variants') or {}) if front.get('variant_work') else {}
    base_toh = variants.get('x') or payload['toh']   # Toh-variant work: each folio mention has its variant's Toh
    D = db.get('passages') or []
    A = db.get('annotations') or []
    B = db.get('bibliographies') or []
    probs = []
    note_label = {p['src'][1]: p['db_label'] for p in P if p['db_type'] == 'endnotes'}
    run_toh = base_toh
    if len(P) != len(D):
        probs.append(f'passages: {len(P)} in payload, {len(D)} in database')
    by_uuid = {d['uuid']: d for d in D}
    stored = collections.defaultdict(collections.Counter)
    for a in A:
        d = by_uuid.get(a['passage_uuid'])
        if d is None:
            probs.append(f'annotation on a passage of another work: {a["passage_uuid"]}'); continue
        if a['passage_xmlId'] != d['xmlId']:
            probs.append(f'{d["label"]}: passage_xmlId {a["passage_xmlId"]} != {d["xmlId"]}')
        c = a['content']
        if a['type'] == 'mention':
            sub = c[0].get('subtype', 'folio')
            k = _key('mention', a['start'], a['end'], [sub, c[0].get('text'), a['folio'] if sub == 'folio' else bool(a['folio']),
                                                        a['toh'], c[0].get('toh')])
        elif a['type'] == 'end-note-link':
            k = _key('end-note-link', a['start'], a['end'], a['note_label'])
        else:
            k = _key(a['type'], a['start'], a['end'], c)
        stored[d['uuid']][k] += 1
    for p, d in zip(P, D):
        lbl = p['label']
        for f, want in (('label', p['db_label']), ('type', p['db_type']), ('content', p['content']), ('toh', p['toh'])):
            if d[f] != want:
                probs.append(f'{lbl}: {f} {d[f]!r} != {want!r}')
        for f in ('xmlId', 'parent'):
            if p[f] is not None and d[f] != p[f]:
                probs.append(f'{lbl}: {f} {d[f]!r} != {p[f]!r}')
        if not d['tsv']:
            probs.append(f'{lbl}: content_tsv/search_tsv not generated')
        want = collections.Counter()
        for a in sorted(p['annotations'], key=lambda a: (a['start'], a['type'] != 'folio')):
            t, c = a['type'], a['content']
            if t in skipped:
                continue
            if t == 'folio':
                run_toh = variants.get(c.get('variant')) if variants else base_toh
                k = _key('mention', a['start'], a['end'], ['folio', None, c['folio'], run_toh, run_toh])
            elif t == 'bampo':
                k = _key('mention', a['start'], a['end'], ['bampo', f'[B{c["bampo"]}]', True, run_toh, run_toh])
            elif t == 'endnote_link':
                k = _key('end-note-link', a['start'], a['end'], note_label.get(c['endnote_id']))
            else:
                k = _key(t, a['start'], a['end'], c)
            want[k] += 1
        got = stored.get(d['uuid'], collections.Counter())
        if got != want:
            probs.append(f'{lbl}: annotations differ: missing {list((want - got).elements())[:3]} '
                         f'extra {list((got - want).elements())[:3]}')
    texts = [_re.sub(r'\s+', ' ', _html.unescape(_re.sub(r'<[^>]+>', '', b['bibl_html'] or ''))).strip() for b in B]
    if texts != list(bib_texts):
        probs.append(f'bibliography: {len(B)} rows, text differs from the document '
                     f'(first: {next((x for x in zip(texts, bib_texts) if x[0] != x[1]), None)})')
    probs += [f'bibliography {b["xmlId"]}: heading_uuid does not point to its heading' for b in B if not b['heading_ok']]
    counts = {'passages': dict(collections.Counter(d['type'] for d in D)),
              'annotations': dict(collections.Counter(
                  a['type'] + (':' + a['content'][0].get('subtype', 'folio') if a['type'] == 'mention' else '') for a in A)),
              'bibliography': dict(collections.Counter('heading' if b['is_heading'] else 'entry' for b in B)),
              'totals': {'passages': len(D), 'annotations': len(A), 'bibliography': len(B)}}
    return {'db_counts': counts, 'problems': probs[:200], 'n_problems': len(probs), 'ok': not probs}


def main_db(argv):
    """--db mode: read the work back from the local database and compare it with the payload."""
    ap = argparse.ArgumentParser()
    ap.add_argument('--db', action='store_true')
    for k in ('passages', 'docx', 'work-uuid', 'out'):
        ap.add_argument('--' + k, required=True)
    ap.add_argument('--dsn', default='postgresql://postgres:postgres@127.0.0.1:54322/postgres')
    a = ap.parse_args(argv)
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import ingest_sql
    ingest_sql.check_local(a.dsn)
    out = ingest_sql.psql(a.dsn, ingest_sql.export_sql(a.work_uuid))
    db = json.loads(out.strip()[len('EXPORT '):])
    bib = [t for _, t, _ in ingest_sql.bibliography(a.docx)]
    res = compare_db(json.load(open(a.passages)), db, bib, skipped=ingest_sql.SKIPPED_TYPES)
    json.dump(res, open(a.out, 'w'), ensure_ascii=False, indent=1)
    print(json.dumps(res['db_counts'], indent=1))
    print('problems:', res['n_problems'], res['problems'][:10], '| OK' if res['ok'] else '| FAILED')


def main():
    if '--db' in sys.argv:
        return main_db(sys.argv[1:])
    ap = argparse.ArgumentParser()
    for k in ('source', 'updated', 'passages', 'log', 'toh', 'work-xmlid', 'scripts', 'out'):
        ap.add_argument('--' + k, required=True)
    ap.add_argument('--work-meta')
    a = ap.parse_args()
    wd = os.path.dirname(os.path.abspath(a.out))
    acc = os.path.join(wd, 'accepted.docx'); accj = os.path.join(wd, 'accepted.passages.json')
    subprocess.run([sys.executable, '-I', os.path.join(a.scripts, 'accept_all.py'), a.updated, acc], check=True)
    subprocess.run([sys.executable, '-I', os.path.join(a.scripts, 'docx_ingest.py'), acc, '--toh', a.toh,
                    '--work-xmlid', a.work_xmlid, '--out', accj] + (['--work-meta', a.work_meta] if a.work_meta else []),
                   check=True, capture_output=True)
    A = json.load(open(a.passages)); B = json.load(open(accj)); L = json.load(open(a.log))
    la, lb = [p['label'] for p in A['passages']], [p['label'] for p in B['passages']]
    diffs = []
    for pa, pb in zip(A['passages'], B['passages']):
        if pa['content'] != pb['content']:
            sm = difflib.SequenceMatcher(None, pa['content'], pb['content'], autojunk=False)
            for op, i1, i2, j1, j2 in sm.get_opcodes():
                if op != 'equal':
                    diffs.append({'label': pa['label'], 'old': pa['content'][i1:i2], 'new': pb['content'][j1:j2]})
    # a passage's differences are explained if applying its logged changes to the source text
    # reproduces the accepted text exactly
    by_label = collections.defaultdict(list)
    for c in L['changes']:
        by_label[c['location']].append(c)
    unexplained = []
    for pa, pb in zip(A['passages'], B['passages']):
        if pa['content'] == pb['content']:
            continue
        t = pa['content']
        for c in by_label.get(pa['label'], []):
            if c['old']:
                t = t.replace(c['old'], c['new'])
        if t != pb['content']:
            unexplained += [d for d in diffs if d['label'] == pa['label']]
    # Toh-variant front matter: after accept-all, one source description per paragraph, same Tohs
    fa, fb = A.get('front') or {}, B.get('front') or {}
    front_problems = []
    if fb.get('variant_work'):
        if fb.get('tohs') != fa.get('tohs'):
            front_problems.append(f"Tohs changed: {fa.get('tohs')} -> {fb.get('tohs')}")
        if any(d.get('split_at') for d in fb.get('source_descriptions', [])):
            front_problems.append('source descriptions still share a paragraph')
        if [d.get('toh') for d in fb.get('source_descriptions', [])] != [d.get('toh') for d in fa.get('source_descriptions', [])]:
            front_problems.append('source descriptions changed')
        if fb.get('toh_list', {}).get('text') != fb.get('toh_list', {}).get('standard'):
            front_problems.append('Toh list not in the standard form')
    oc, uc = comments(a.source), comments(a.updated)
    missing = [c for c in oc if c not in uc]
    res = {'labels_identical': la == lb, 'passages': [len(la), len(lb)],
           'text_diffs': diffs, 'unexplained_diffs': unexplained,
           'original_comments': len(oc), 'original_comments_missing': missing,
           'comments_in_updated': len(uc), 'front_problems': front_problems,
           'ok': la == lb and not unexplained and not missing and not front_problems}
    json.dump(res, open(a.out, 'w'), ensure_ascii=False, indent=1)
    print('labels identical:', res['labels_identical'], '| text diffs:', len(diffs), '| unexplained:', len(unexplained),
          '| original comments kept:', len(oc) - len(missing), '/', len(oc),
          '| front:', '; '.join(front_problems) or 'ok', '| OK' if res['ok'] else '| FAILED')


if __name__ == '__main__':
    main()
