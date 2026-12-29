#!/usr/bin/env bash
# Proves the live demo (make verify-demo): the page, what it asks for, and that it was built from the expected commit,
# which is origin/master unless a second argument names one. A new version takes a moment to reach the edge.
set -euo pipefail

site="${1:?usage: verify-demo.sh <site url> [commit]}"
expected="${2:-}"
if [[ -z "$expected" ]]; then
  git fetch --quiet origin master
  expected="$(git rev-parse origin/master)"
fi
tries="${VERIFY_TRIES:-12}"

die() { echo "verify: $*" >&2; exit 1; }
get() { curl -fsS --max-time 20 "$@"; }

served=""
for ((try = 1; try <= tries; try++)); do
  served="$(get "$site/commit.txt" | tr -d '[:space:]')" || served=""
  [[ "$served" == "$expected" ]] && break
  ((try == tries)) || sleep 10
done
[[ "$served" == "$expected" ]] || die "$site/commit.txt says '$served', expected $expected"
echo "ok  commit $served"

page="$(get "$site/")" || die "$site/ does not answer"
grep -q 'id="root"' <<<"$page" || die "$site/ has no id=\"root\""
script="$(grep -o 'src="/assets/[^"]*\.js"' <<<"$page" | head -n 1 | cut -d'"' -f2)"
[[ -n "$script" ]] || die "$site/ names no script"
get -o /dev/null "$site$script" || die "$site$script does not answer"
echo "ok  / and its script"

get "$site/dashboard.yaml" | grep -q '^apiVersion: startpage/v1$' || die "$site/dashboard.yaml is not the page"
echo "ok  /dashboard.yaml"

icon="$(get -o /dev/null -w '%{content_type}' "$site/api/icons/image")" || die "$site/api/icons/image does not answer"
[[ "$icon" == image/svg+xml* ]] || die "$site/api/icons/image is served as $icon"
echo "ok  /api/icons"
