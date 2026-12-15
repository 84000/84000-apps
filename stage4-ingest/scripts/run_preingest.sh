#!/bin/bash
# Pre-ingest analysis (v3.3) for one Word document.
# usage: run_preingest.sh <input.docx> <toh> <work-xmlId> <workdir> <docx-skill-scripts-dir> [version] [work-meta.json]
#   e.g. run_preingest.sh Toh60.docx toh60 UT22084-042-001 ./run /mnt/skills/public/docx/scripts 3
#   Toh-variant work: <toh> is production works.toh ("toh772,toh907"); work-meta.json gives each Toh's
#   work-level folio range: {"folios": {"toh772": {"volume": 96, "start": "105.b", "end": "111.b"}, …}}
set -euo pipefail
IN=$1; TOH=$2; WORK=$3; WD=$(mkdir -p "$4" && cd "$4" && pwd); SK=$5; V=${6:-3}; META=${7:-}
HERE=$(cd "$(dirname "$0")" && pwd)
LBL=$(echo "$TOH" | sed 's/,toh/-/g')          # file label: toh772,toh907 -> toh772-907
OUT="$WD/${LBL}_preingest_v${V}.docx"
MARGS=(); [ -n "$META" ] && MARGS=(--work-meta "$META")
mkdir -p "$WD/src" "$WD/unp"; rm -rf "$WD/unp"/*
cp "$IN" "$WD/src/$LBL.docx"
# tracked changes already in the source (not Claude's) stay in the output; the analysis reads them accepted
SRC="$WD/src/$LBL.docx"
if python3 -I -c "import sys,zipfile; d=zipfile.ZipFile(sys.argv[1]).read('word/document.xml'); sys.exit(0 if (b'<w:ins ' in d or b'<w:del ' in d or b'<w:moveFrom' in d) else 1)" "$SRC"; then
  python3 -I "$HERE/accept_all.py" "$SRC" "$WD/src/$LBL.analysis.docx"; SRC="$WD/src/$LBL.analysis.docx"
  echo "source has tracked changes: analysing an accepted copy ($SRC)"
fi
# 1-2 converter (passages, front matter, markup findings) and glossary structure
python3 -I "$HERE/docx_ingest.py" "$SRC" --toh "$TOH" --work-xmlid "$WORK" "${MARGS[@]}" --out "$WD/$LBL.passages.json"
python3 -I "$HERE/glossary_parse.py" "$SRC" --out "$WD/$LBL.glossary.json"
# 3 unpack + merge runs (docx skill): the translator's document as it is, tracked changes included
python3 -I -c "import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "$WD/src/$LBL.docx" "$WD/unp"
(cd "$SK" && python3 merge_runs.py "$WD/unp/")
# 4 tracked changes + comments
python3 "$HERE/preingest_docx.py" --unpacked "$WD/unp" --passages "$WD/$LBL.passages.json" \
  --glossary "$WD/$LBL.glossary.json" --log "$WD/$LBL.preingest_log.json" --skill_scripts "$SK"
# 5 zip + validate
(cd "$WD/unp" && rm -f "$OUT" && zip -qXrDy "$OUT" .)
(cd "$SK" && python3 office/validate.py "$OUT" --original "$WD/src/$LBL.docx" --author "Claude Digital Editor Agent")
# 6 round trip (accept all, re-convert, compare) + report
python3 -I "$HERE/verify_roundtrip.py" --source "$SRC" --updated "$OUT" --passages "$WD/$LBL.passages.json" \
  --log "$WD/$LBL.preingest_log.json" --toh "$TOH" --work-xmlid "$WORK" --scripts "$HERE" "${MARGS[@]}" --out "$WD/$LBL.roundtrip.json"
python3 -I "$HERE/build_report.py" --toh "$LBL" --version "$V" --source "$WD/src/$LBL.docx" --updated "$OUT" \
  --log "$WD/$LBL.preingest_log.json" --passages "$WD/$LBL.passages.json" --glossary "$WD/$LBL.glossary.json" \
  --roundtrip "$WD/$LBL.roundtrip.json" --out "$WD/${LBL}_inspection_v${V}.md"
echo "wrote $OUT and $WD/${LBL}_inspection_v${V}.md"
