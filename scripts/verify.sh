#!/bin/zsh
# `make verify`: the live release is the last one deployed, is on origin/master and serves the page.

set -u

LABEL="com.jkrumm.startpage"
URL="http://127.0.0.1:7750"
REPO="${0:A:h:h}"

fail() { print -u2 "[verify] FAIL: $*"; exit 1; }

# With a token in env.tpl every path but /health wants it; it goes to curl on stdin, never on its command line.
get() {
  local tpl="${STARTPAGE_DIR:-$HOME/.config/basalt-startpage}/env.tpl"
  if [[ ! -f "$tpl" ]]; then
    curl -fsS -m 5 "$URL$1"
    return
  fi
  "$HOME/.local/bin/secrets-run" run --env-file="$tpl" -- /bin/sh -c '
    [ -z "$STARTPAGE_TOKEN" ] || header="authorization: Bearer $STARTPAGE_TOKEN"
    printf "%s\n" "${header-}" | curl -fsS -m 5 -H @- "$1"
  ' sh "$URL$1"
}

launchctl print "gui/$(id -u)/$LABEL" 2>/dev/null | grep -q 'state = running' || fail "$LABEL is not running"
sha=$(<"$HOME/.startpage/deployed-sha") || fail "no deploy recorded"
live=$(curl -fsS -m 5 "$URL/health" | jq -r .version) || fail "/health does not answer"
[[ "$live" == "$sha" ]] || fail "/health names $live, the last deploy was $sha"
git -C "$REPO" merge-base --is-ancestor "$sha" origin/master || fail "$sha is not on origin/master"
built=$(get /commit.txt) || fail "the built client is not served"
[[ "$built" == "$sha" ]] || fail "the client was built from $built"
get / >/dev/null || fail "the page does not answer"
get /api/snapshot >/dev/null || fail "/api/snapshot does not answer"
print "[verify] ok: ${sha[1,12]} serves $URL"
