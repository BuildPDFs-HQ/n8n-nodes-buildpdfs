#!/usr/bin/env bash
# Copy this package to the public mirror BuildPDFs-HQ/n8n-nodes-buildpdfs as ONE new commit.
# Only the tracked files go. The pdfgen history does not go (its messages are private).
# Run from the pdfgen root: integrations/n8n/scripts/mirror.sh "Release 0.1.1"
set -euo pipefail
MSG="${1:?give a commit message, e.g. \"Release 0.1.1\"}"
REPO="https://github.com/BuildPDFs-HQ/n8n-nodes-buildpdfs.git"
SRC="$(git rev-parse --show-toplevel)/integrations/n8n"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

git clone -q "$REPO" "$WORK/mirror"
# Replace everything except .git with the tracked files of the package.
find "$WORK/mirror" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
git -C "$SRC" ls-files -z . | (cd "$SRC" && xargs -0 -I{} rsync -R "{}" "$WORK/mirror/")

cd "$WORK/mirror"
git add -A
if git diff --cached --quiet; then echo "No change."; exit 0; fi
git commit -q -m "$MSG"
git push -q origin HEAD:main
echo "Pushed: $MSG"
