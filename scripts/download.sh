#!/usr/bin/env bash
# Fetch the 2020 census small-area boundaries, one archive per prefecture.
#
# The URL is deterministic and needs no account: the survey id names the 2020
# 国勢調査 小地域, coordSys=1 is the world geodetic system, and the code is the
# prefecture, zero padded. Padding is not optional; code=1 is a 404 and code=01
# is Hokkaido.
#
# Each archive is kept as it arrived. The server sends neither Last-Modified
# nor Content-Length, so the manifest records the md5, the size, and the
# newest timestamp inside the archive. That last one is the real publication
# date: the shapefile members of the Tokyo archive are dated 20220623.
set -euo pipefail
cd "$(dirname "$0")/.."

BASE="https://www.e-stat.go.jp/gis/statmap-search/data"
SURVEY="${SURVEY:-A002005212020}"   # 2020 census, small area
OUT=data/shape
mkdir -p "$OUT"

# md5sum and stat -c are GNU; macOS has md5 -q and stat -f.
md5_of() { if command -v md5sum >/dev/null; then md5sum "$1" | cut -d' ' -f1; else md5 -q "$1"; fi; }
size_of() { stat -c%s "$1" 2>/dev/null || stat -f%z "$1"; }

# A miss must stop the run. Do not write `fetch a || fetch b`: that turns
# errexit off for the left-hand side, so a failed curl leaves a zero-byte file
# behind and the manifest records its hash as if it were an archive.
# The newest member timestamp in a zip, as YYYYMMDD. `unzip -l` prints dates in
# a different order on Linux and macOS, so read the sortable form of zipinfo.
member_date() {
  local d
  d=$(unzip -Z -T "$1" | grep -oE '[0-9]{8}\.[0-9]{6}' | sort | tail -1)
  if [ -z "$d" ]; then
    echo "could not read the member dates of $1" >&2
    return 1
  fi
  echo "${d%%.*}"
}

fetch() {
  local code="$1" name="${SURVEY}DDSWC${1}.zip"
  if ! curl -sSf --max-time 600 -o "$OUT/$name" -D "$OUT/$name.headers" \
       "$BASE?dlserveyId=$SURVEY&code=$code&coordSys=1&format=shape&downloadType=5"; then
    rm -f "$OUT/$name" "$OUT/$name.headers"
    echo "could not fetch prefecture $code" >&2
    return 1
  fi
  test -s "$OUT/$name"
  # A shapefile archive holds four members. An HTML error page saved as a zip
  # would pass the size test and fail here.
  unzip -tqq "$OUT/$name"
  local date
  date=$(member_date "$OUT/$name")
  printf '%s  %12d  %s  %s\n' \
    "$(md5_of "$OUT/$name")" \
    "$(size_of "$OUT/$name")" \
    "$date" \
    "$name"
  rm -f "$OUT/$name.headers"
}

: > "$OUT/MANIFEST.md5"
for i in $(seq -w 1 47); do
  fetch "$i" >> "$OUT/MANIFEST.md5"
done
sort -k4 "$OUT/MANIFEST.md5" -o "$OUT/MANIFEST.md5"

diff <(awk '{print $NF}' "$OUT/MANIFEST.md5" | sort) \
     <(cd "$OUT" && ls *.zip | sort)
wc -l < "$OUT/MANIFEST.md5" | xargs printf '%s archives frozen\n'
du -sh "$OUT"
