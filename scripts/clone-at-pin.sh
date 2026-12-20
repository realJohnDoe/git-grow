#!/usr/bin/env bash
# Clones one commit of a repository with its full history (the CLI needs it,
# so no --depth). usage: clone-at-pin.sh URL COMMIT DIR   (DIR must not exist)
set -euo pipefail
[ $# -eq 3 ] || { echo "usage: clone-at-pin.sh URL COMMIT DIR" >&2; exit 2; }
url=$1 commit=$2 dir=$3
git init --quiet "$dir"
git -C "$dir" remote add origin "$url"
git -C "$dir" fetch --quiet --no-tags origin "$commit"
git -C "$dir" -c advice.detachedHead=false checkout --quiet FETCH_HEAD
[ "$(git -C "$dir" rev-parse HEAD)" = "$commit" ] || { echo "clone-at-pin: wrong commit checked out" >&2; exit 1; }
