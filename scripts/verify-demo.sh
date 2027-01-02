#!/usr/bin/env bash
# Proves the live demo (make verify-demo): the page, what it asks for, and that it was built from the expected commit:
# the one of the last run of deploy-web.yml that deployed (asked through `gh`), unless a second argument names one. CI
# releases twice a day, so master is usually ahead of the site. A new version reaches the edge file by file, so the whole
# set is asked again until it all holds: the commit can be new while the page's script still answers 404.
set -euo pipefail

site="${1:?usage: verify-demo.sh <site url> [commit]}"
expected="${2:-}"

# A run counts only by its deploy step: a skipped run succeeds without deploying, and a run that failed after the step
# did deploy. The list reaches back over many skipped runs (500 days of them). Status and branch are filtered by jq, not
# by gh's --status and --branch: GitHub's filtered list lags behind a run that has just finished.
deployed_commit() {
  local runs id sha count
  runs="$(gh run list --workflow deploy-web.yml --limit 1000 \
    --json databaseId,headBranch,headSha,status \
    --jq '.[] | select(.status == "completed" and .headBranch == "master") | "\(.databaseId) \(.headSha)"')" || return 1
  while read -r id sha; do
    [[ -n "$id" ]] || continue
    count="$(gh run view "$id" --json jobs \
      --jq '[.jobs[].steps[] | select(.name == "Deploy the demo" and .conclusion == "success")] | length')" || return 1
    if ((count > 0)); then
      echo "$sha"
      return
    fi
  done <<<"$runs"
  return 1
}

if [[ -z "$expected" ]]; then
  expected="$(deployed_commit)" || {
    echo "verify: found no deploy run of deploy-web.yml; start one: gh workflow run deploy-web.yml" >&2
    exit 1
  }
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
