#!/usr/bin/env bash
# Downloads Washington DOR's quarterly "location codes and rates" ZIPs (newest two quarters)
# into $1 (default ./.wa-rates-raw) and unzips them. Used by scripts/update-wa-tax-rates.mjs.
set -euo pipefail
OUT="${1:-.wa-rates-raw}"
mkdir -p "$OUT"
PAGE="https://dor.wa.gov/taxes-rates/sales-use-tax-rates/downloadable-database"
curl -fsSL "$PAGE" -o "$OUT/page.html"
grep -oE '/sites/default/files/[0-9]{4}-[0-9]{2}/Rates_[0-9]{2}Q[1-4]\.zip' "$OUT/page.html" | sort -u \
  | awk -F'Rates_' '{print $2" "$0}' | sort -r | head -2 | cut -d' ' -f2 > "$OUT/urls.txt"
while read -r path; do
  name=$(basename "$path" .zip)
  curl -fsSL "https://dor.wa.gov$path" -o "$OUT/$name.zip"
  mkdir -p "$OUT/$name"
  unzip -o -q "$OUT/$name.zip" -d "$OUT/$name"
done < "$OUT/urls.txt"
ls -laR "$OUT"
