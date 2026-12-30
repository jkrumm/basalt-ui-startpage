#!/usr/bin/env bash
# Proves the live demo (make verify-demo): the page, what it asks for, and that it was built from the expected commit,
# which is origin/master unless a second argument names one. A new version reaches the edge file by file, so the whole
# set is asked again until it all holds: the commit can be new while the page's script still answers 404.
set -euo pipefail

site="${1:?usage: verify-demo.sh <site url> [commit]}"
expected="${2:-}"
if [[ -z "$expected" ]]; then
  git fetch --quiet origin master
  expected="$(git rev-parse origin/master)"
fi
tries="${VERIFY_TRIES:-12}"
wait_seconds="${VERIFY_WAIT:-10}"

get() { curl -fsS --max-time 20 "$@"; }
# Each check names what it found wrong and returns, so the loop can ask again.
not() { why="$*"; return 1; }

check() {
  local served page script icon
  served="$(get "$site/commit.txt" | tr -d '[:space:]')" || served=""
  [[ "$served" == "$expected" ]] || { not "$site/commit.txt says '$served', expected $expected"; return; }

  page="$(get "$site/")" || { not "$site/ does not answer"; return; }
  grep -q 'id="root"' <<<"$page" || { not "$site/ has no id=\"root\""; return; }
  script="$(grep -o 'src="/assets/[^"]*\.js"' <<<"$page" | head -n 1 | cut -d'"' -f2)" || script=""
  [[ -n "$script" ]] || { not "$site/ names no script"; return; }
  get -o /dev/null "$site$script" || { not "$site$script does not answer"; return; }

  get "$site/dashboard.yaml" | grep '^apiVersion: startpage/v1$' >/dev/null ||
    { not "$site/dashboard.yaml is not the page"; return; }

  icon="$(get -o /dev/null -w '%{content_type}' "$site/api/icons/si-immich")" ||
    { not "$site/api/icons/si-immich does not answer"; return; }
  [[ "$icon" == image/svg+xml* ]] || { not "$site/api/icons/si-immich is served as $icon"; return; }
}

why=""
for ((try = 1; try <= tries; try++)); do
  if check; then
    echo "ok  $site serves commit $expected: page, script, dashboard.yaml, icons"
    exit 0
  fi
  ((try == tries)) || sleep "$wait_seconds"
done
echo "verify: $why" >&2
exit 1
