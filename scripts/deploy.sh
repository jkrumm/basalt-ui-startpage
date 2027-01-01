#!/bin/zsh
# `make deploy`: export origin/master as a release, install and build it beside the live one, switch the LaunchAgent
# to it and prove /health names its commit. A release that never does is removed, the previous one is booted again
# and the deploy exits 1. `REF=<commit> make deploy` releases another commit, to go back by hand.
#
#   ~/.startpage/releases/<commit>   one immutable export with its own node_modules and built client
#   ~/.startpage/deployed-sha        the commit of the last healthy deploy
#
# The plist names the release path, so a deploy never changes the code under a running process. The page's files and
# env.tpl live in ~/.config/basalt-startpage, its memory in ~/.local/state/basalt-startpage: neither is in a release.

set -u

LABEL="com.jkrumm.startpage"
ROOT="$HOME/.startpage"
RELEASES="$ROOT/releases"
LOCK="$ROOT/deploy.lock"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
KEEP_RELEASES=3
HEALTH_URL="http://127.0.0.1:7750/health"
HEALTH_WAIT_SECS=60
REPO="${0:A:h:h}"
UID_DOMAIN="gui/$(id -u)"

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

log() { print "[deploy] $*"; }
die() { print -u2 "[deploy] ERROR: $*"; exit 1; }

loaded() { launchctl print "$UID_DOMAIN/${1:-$LABEL}" >/dev/null 2>&1; } # $1 label, the server's without one

current_release() { # the release the installed plist runs, empty if none
  [[ -f "$PLIST" ]] || return 0
  /usr/libexec/PlistBuddy -c 'Print :WorkingDirectory' "$PLIST" 2>/dev/null
}

unload() { # $1 label, the server's without one
  local label="${1:-$LABEL}"
  loaded "$label" || return 0
  launchctl bootout "$UID_DOMAIN/$label" 2>/dev/null
  # bootout returns before the job is gone, and a bootstrap in between fails.
  for _ in {1..40}; do loaded "$label" || return 0; sleep 1; done
  die "$label did not unload within 40s"
}

# Returns instead of dying: the old agent is already unloaded here, so the caller has to go back.
start() { # $1 release
  local tmp="$PLIST.tmp.$$" want answer
  sed -e "s|__RELEASE__|$1|g" -e "s|__HOME__|$HOME|g" "$1/launchd/$LABEL.plist.template" >"$tmp" &&
    plutil -lint "$tmp" >/dev/null && mv -f "$tmp" "$PLIST" || { rm -f "$tmp"; return 1; }
  launchctl bootstrap "$UID_DOMAIN" "$PLIST" || return 1
  want="${1:t}"
  for _ in {1..$HEALTH_WAIT_SECS}; do
    answer=$(curl -fsS -m 2 "$HEALTH_URL" 2>&1) && [[ "$answer" == *"\"version\":\"$want\""* ]] && return 0
    sleep 1
  done
  print -u2 "[deploy] waited for version $want, last answer: $answer"
  return 1
}

command -v launchctl >/dev/null || die "launchctl not found: deploys run on the mini only"
mkdir -p "$RELEASES" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
mkdir "$LOCK" 2>/dev/null || die "another deploy holds $LOCK (remove it if none runs)"
trap 'rmdir "$LOCK" 2>/dev/null' EXIT
trap 'exit 130' INT TERM HUP

git -C "$REPO" fetch --quiet origin master || die "git fetch origin master failed"
sha=$(git -C "$REPO" rev-parse --verify "${REF:-origin/master}^{commit}") || die "no such commit: ${REF:-origin/master}"
release="$RELEASES/$sha"
previous="$(current_release)"

if [[ ! -f "$release/.complete" ]]; then
  log "building release ${sha[1,12]}"
  rm -rf "$release"
  mkdir -p "$release"
  git -C "$REPO" archive "$sha" | tar -x -C "$release" || die "export failed"
  print -r -- "$sha" >"$release/.git-sha"
  (cd "$release" && bun install --frozen-lockfile >/dev/null && GIT_SHA="$sha" bun run build >/dev/null) ||
    { rm -rf "$release"; die "install or build failed; nothing was stopped"; }
  touch "$release/.complete"
fi
[[ -f "$release/launchd/$LABEL.plist.template" && -f "$release/scripts/launch.sh" ]] ||
  die "${sha[1,12]} predates the deploy files; nothing was stopped"
zsh "$release/scripts/launch.sh" --check || die "secrets do not resolve; nothing was stopped"

log "switching $LABEL to ${sha[1,12]}"
unload
if ! start "$release"; then
  print -u2 "[deploy] ${sha[1,12]} is not healthy; its last errors:"
  tail -n 20 "$HOME/Library/Logs/startpage.err.log" >&2
  unload
  if [[ -n "$previous" && "$previous" != "$release" && -d "$previous" ]]; then
    log "booting the previous release again: ${previous:t}"
    start "$previous" || print -u2 "[deploy] the previous release did not come back healthy either"
    rm -rf "$release"
  elif [[ "$previous" == "$release" ]]; then
    log "it is the release that ran before: leaving it loaded for launchd to retry"
    start "$release" || print -u2 "[deploy] still not healthy"
  else
    rm -f "$PLIST"
  fi
  die "deploy of ${sha[1,12]} failed"
fi
print -r -- "$sha" >"$ROOT/deployed-sha"
touch "$release"
log "ok: ${sha[1,12]} is live"

# The nightly paint times measure the live release. Their job is reloaded only when its plist changed or it is not
# loaded: a reload ends a run in progress. A release from before them has no template and takes the job out.
PAINT_LABEL="$LABEL-paint"
PAINT_PLIST="$HOME/Library/LaunchAgents/$PAINT_LABEL.plist"
PAINT_TEMPLATE="$release/launchd/$PAINT_LABEL.plist.template"
if [[ -f "$PAINT_TEMPLATE" ]]; then
  paint_tmp="$PAINT_PLIST.tmp.$$"
  sed -e "s|__HOME__|$HOME|g" "$PAINT_TEMPLATE" >"$paint_tmp" && plutil -lint "$paint_tmp" >/dev/null ||
    { rm -f "$paint_tmp"; die "the server is live, but the plist of $PAINT_LABEL did not render"; }
  if cmp -s "$paint_tmp" "$PAINT_PLIST" && loaded "$PAINT_LABEL"; then
    rm -f "$paint_tmp"
  else
    unload "$PAINT_LABEL"
    mv -f "$paint_tmp" "$PAINT_PLIST" && launchctl bootstrap "$UID_DOMAIN" "$PAINT_PLIST" ||
      die "the server is live, but $PAINT_LABEL did not load"
  fi
else
  unload "$PAINT_LABEL"
  rm -f "$PAINT_PLIST"
fi

# Keep the newest few releases, the running one and the one to go back to among them.
for old in ${(f)"$(ls -1t "$RELEASES" | tail -n +$((KEEP_RELEASES + 1)))"}; do
  [[ -z "$old" || "$RELEASES/$old" == "$release" || "$RELEASES/$old" == "$previous" ]] || rm -rf "${RELEASES:?}/$old"
done
