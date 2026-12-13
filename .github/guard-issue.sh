#!/usr/bin/env bash
# Strażnik: zakłada zgłoszenie (Issue) z etykietą „straznik” dla jednej anomalii. Jedno otwarte zgłoszenie na regułę.
# Użycie: guard-issue.sh <id reguły> <poziom> <opis> [źródło]
# Repozytorium jest publiczne: opis pochodzi z reguł strażnika i zawiera tylko nazwę reguły oraz liczby.
set -u
id="${1:-}"; sev="${2:-warn}"; text="${3:-}"; src="${4:-strażnik}"
[ -n "$id" ] || exit 0
repo="${GITHUB_REPOSITORY:?}"
title="[strażnik] ${id}"
gh label create straznik --repo "$repo" --color B60205 --description "Anomalia wykryta automatycznie przez strażnika" >/dev/null 2>&1 || true
open=$(gh issue list --repo "$repo" --label straznik --state open --limit 100 --json number,title -q ".[] | select(.title==\"${title}\") | .number" 2>/dev/null | head -1)
if [ -n "$open" ]; then echo "strażnik: zgłoszenie #${open} dla reguły ${id} jest już otwarte"; exit 0; fi
run="${GITHUB_SERVER_URL:-https://github.com}/${repo}/actions/runs/${GITHUB_RUN_ID:-}"
body=$(printf '%s\n' \
  "**Reguła:** \`${id}\`" \
  "**Poziom:** ${sev}" \
  "**Opis:** ${text}" \
  "**Źródło:** ${src}" \
  "**Wykryto:** $(date -u +'%d-%m-%Y %H:%M') UTC" \
  "**Przebieg:** ${run}" \
  "" \
  "Zgłoszenie założył automat. Postępowanie opisuje plik \`routines/straznik.md\`." \
  "Po usunięciu przyczyny zgłoszenie należy zamknąć; przy ponownym wykryciu powstanie nowe.")
gh issue create --repo "$repo" --title "$title" --label straznik --body "$body" && echo "strażnik: założono zgłoszenie dla reguły ${id}"
