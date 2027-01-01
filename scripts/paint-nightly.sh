#!/bin/zsh
# The nightly paint times (`make paint`), run by the LaunchAgent com.jkrumm.startpage-paint from the deployed release.
# It builds in a copy: the live server serves the release's own dist. No test slot: nobody waits at night, and the bar
# already reads how idle the host is. Red means a paint over its bar or a check that failed; jobrun records it.

set -eu

release="${0:A:h:h}"
work="$(mktemp -d)"
work="${work:A}"
trap 'rm -rf "$work"' EXIT
trap 'exit 130' INT TERM HUP

# -c clones on APFS: node_modules costs no copy.
cp -cR "$release/." "$work/"
cd "$work"
GIT_SHA="$(<"$release/.git-sha")" make --no-print-directory paint-run slot=
