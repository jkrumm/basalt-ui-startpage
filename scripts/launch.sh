#!/bin/zsh
# The ProgramArguments of the LaunchAgent com.jkrumm.startpage, run from a release (~/.startpage/releases/<commit>).
# A wrapper, because launchd must not start a Homebrew binary directly. Secrets and his own settings come from env.tpl
# beside dashboard.yaml, resolved by secrets-run; without that file the server starts with none. It fails closed
# (exit 78) on a reference that does not resolve to a value. No secret is ever printed. A command source runs here: its
# program is one that connections.yaml names, which only the person on this host writes.
#
#   launch.sh            start the server
#   launch.sh --check    only prove env.tpl resolves (the deploy runs this before it stops anything)

set -u

DIR="${0:A:h:h}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
[[ -f "$DIR/apps/server/src/main.ts" ]] || { print -u2 "startpage: no server in $DIR"; exit 78; }
command -v bun >/dev/null || { print -u2 "startpage: bun not on PATH"; exit 78; }
cd "$DIR/apps/server" || exit 78
[[ -f "$DIR/.git-sha" ]] && export GIT_SHA="$(<"$DIR/.git-sha")"

TPL="${STARTPAGE_DIR:-$HOME/.config/basalt-startpage}/env.tpl"
if [[ ! -f "$TPL" ]]; then
  [[ "${1:-}" == "--check" ]] && exit 0
  exec bun src/main.ts --allow-commands
fi

KEYS=(${(f)"$(/usr/bin/grep -hoE '^[A-Za-z_][A-Za-z0-9_]*=' "$TPL" | /usr/bin/tr -d =)"})
exec "$HOME/.local/bin/secrets-run" run --env-file="$TPL" -- /bin/sh -c '
  check=$1; shift
  for key in "$@"; do
    eval "value=\${$key-}"
    [ -n "$value" ] || { echo "startpage: $key of env.tpl resolved to nothing" >&2; exit 78; }
  done
  [ "$check" = --check ] && exit 0
  exec bun src/main.ts --allow-commands
' sh "${1:-start}" "${KEYS[@]}"
