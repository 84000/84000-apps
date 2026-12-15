#!/usr/bin/env python3
"""Test helper: accept every tracked change in a .docx (document + endnotes + footnotes).

Simulates an editor pressing "Accept all" so the pipeline can be tested end to end.
Handles: w:ins (unwrap), w:del (remove), w:pPrChange / w:rPrChange (drop the record),
deleted paragraph marks (merge the paragraph with the next one).
usage: accept_all.py in.docx out.docx
"""
import sys, zipfile, shutil
from lxml import etree

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
w = lambda t: f'{{{W}}}{t}'
PARTS = ('word/document.xml', 'word/endnotes.xml', 'word/footnotes.xml')


def accept(root):
    for e in list(root.iter(w('pPrChange'), w('rPrChange'))):
        e.getparent().remove(e)
    for e in list(root.iter(w('del'))):
        par = e.getparent()
        if par.tag == w('rPr') and par.getparent().tag == w('pPr'):
            continue                      # paragraph-mark deletion: handled below
        par.remove(e)
    for e in list(root.iter(w('ins'))):
        par = e.getparent()
        if par.tag == w('rPr'):
            par.remove(e); continue
        i = par.index(e)
        for k, c in enumerate(list(e)):
            par.insert(i + k, c)
        par.remove(e)
    # merge paragraphs whose mark was deleted
    for p in list(root.iter(w('p'))):
        rpr = p.find(f"{w('pPr')}/{w('rPr')}")
        mark = rpr.find(w('del')) if rpr is not None else None
        if mark is None:
            continue
        rpr.remove(mark)
        nxt = p.getnext()
        while nxt is not None and nxt.tag != w('p'):
            nxt = nxt.getnext()
        if nxt is None:
            continue
        content = [c for c in p if c.tag != w('pPr')]
        ppr_n = nxt.find(w('pPr'))
        pos = 1 if ppr_n is not None else 0
        for k, c in enumerate(content):
            nxt.insert(pos + k, c)
        p.getparent().remove(p)


def main(src, dst):
    shutil.copy(src, dst)
    zin = zipfile.ZipFile(src)
    tmp = dst + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename in PARTS:
                root = etree.fromstring(data)
                accept(root)
                data = etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)
            zout.writestr(item, data)
    shutil.move(tmp, dst)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
