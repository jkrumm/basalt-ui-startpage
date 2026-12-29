#!/bin/zsh
# `make verify`: the live release is the last one deployed, is on origin/master and serves the page.

set -u

LABEL="com.jkrumm.startpage"
URL="http://127.0.0.1:7750"
REPO="${0:A:h:h}"

fail() { print -u2 "[verify] FAIL: $*"; exit 1; }

launchctl print "gui/$(id -u)/$LABEL" 2>/dev/null | grep -q 'state = running' || fail "$LABEL is not running"
sha=$(<"$HOME/.startpage/deployed-sha") || fail "no deploy recorded"
live=$(curl -fsS -m 5 "$URL/health" | jq -r .version) || fail "/health does not answer"
[[ "$live" == "$sha" ]] || fail "/health names $live, the last deploy was $sha"
git -C "$REPO" merge-base --is-ancestor "$sha" origin/master || fail "$sha is not on origin/master"
built=$(curl -fsS -m 5 "$URL/commit.txt") || fail "the built client is not served"
[[ "$built" == "$sha" ]] || fail "the client was built from $built"
curl -fsS -m 5 -o /dev/null "$URL/" || fail "the page does not answer"
curl -fsS -m 5 -o /dev/null "$URL/api/snapshot" || fail "/api/snapshot does not answer"
print "[verify] ok: ${sha[1,12]} serves $URL"
