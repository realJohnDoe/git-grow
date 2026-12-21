#!/usr/bin/env bash
# Builds the fixture repository in the (new, empty) directory given as $1.
# Dates, author and committer are fixed so the commit hashes are stable.
set -euo pipefail
dir=${1:?usage: make-fixture.sh DIR}
mkdir -p "$dir"
cd "$dir"
export GIT_AUTHOR_NAME=Fixture GIT_AUTHOR_EMAIL=fixture@example.com
export GIT_COMMITTER_NAME=Fixture GIT_COMMITTER_EMAIL=fixture@example.com
git init -q -b main
git config commit.gpgsign false
# The Author "Alias" is merged into "Fixture" by this mailmap.
echo 'Fixture <fixture@example.com> Alias <alias@example.com>' > .git/mailmap
git config mailmap.file "$PWD/.git/mailmap"
git remote add origin https://example.com/fixture.git

n=0
commit() {
  n=$((n + 1))
  local d
  d=$(printf '2024-01-%02dT12:00:00+00:00' "$n")
  git add -A
  GIT_AUTHOR_DATE=$d GIT_COMMITTER_DATE=$d git commit -q --allow-empty -m "$1"
}
body() { for i in $(seq 1 20); do echo "$1 line $i"; done; }

# add
echo readme > README.md
mkdir -p src docs tmp "with space" "ünï"
body a > src/a.txt
body b > src/b.txt
body guide > docs/guide.md
echo x > tmp/x.txt
echo s > "with space/file one.txt"
echo c > "ünï/café.txt"
commit "add files"

# modify
echo more >> README.md
GIT_AUTHOR_NAME=Alias GIT_AUTHOR_EMAIL=alias@example.com commit "modify"

# delete; tmp/ empties out
git rm -q src/a.txt tmp/x.txt
GIT_AUTHOR_NAME=Other GIT_AUTHOR_EMAIL=other@example.com commit "delete"

# Move
git mv docs/guide.md docs/manual.md
commit "move"

# Move with edits
mkdir -p lib
git mv src/b.txt lib/b.txt
echo edited >> lib/b.txt
commit "move with edits"

# branch with several commits, merged with --no-ff
git checkout -q -b feature
echo 1 > feature1.txt; commit "feature 1"
echo 2 > feature2.txt; commit "feature 2"
echo 3 >> feature1.txt; commit "feature 3"
git checkout -q main
echo main > main.txt; commit "main work"
n=$((n + 1)); d=$(printf '2024-01-%02dT12:00:00+00:00' "$n")
GIT_AUTHOR_DATE=$d GIT_COMMITTER_DATE=$d git merge -q --no-ff feature -m "merge feature"

# tmp/ gets files again
mkdir -p tmp; echo y > tmp/y.txt
commit "refill tmp"

# deleted and re-added at the same Path
git rm -q README.md
commit "delete readme"
echo again > README.md
commit "re-add readme"

# all four kinds of Change in one Commit
echo more >> README.md
echo new > added.txt
git rm -q main.txt
git mv feature2.txt feature2-renamed.txt
commit "add, modify, delete and move"
