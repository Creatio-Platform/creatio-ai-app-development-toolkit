#!/usr/bin/env bash
# Downloads the pinned clio-knowledge bundle, holds it to its SHA-256, and writes its manifest.json into <dir>; prints
# the manifest's path. The PR checks and the release workflow both check the portable skills' article ids against
# this one bundle, so its tag and checksum live only here: move them together. Only the manifest is read, as data.
#
# Usage: bash scripts/fetch-knowledge-manifest.sh <dir>
set -euo pipefail

TAG="1.15.341"
SHA256="3752097efa50aa9ff599ccc36077e7fbf88f7b32dd0c85f74c44d61081deacc7"
URL="https://github.com/Advance-Technologies-Foundation/clio-knowledge/releases/download/${TAG}/clio-knowledge-bundle.zip"

DIR="${1:?usage: fetch-knowledge-manifest.sh <dir>}"
mkdir -p "$DIR"
BUNDLE="$DIR/clio-knowledge-bundle.zip"
MANIFEST="$DIR/clio-knowledge-manifest.json"

curl -fsSL --proto "=https" --proto-redir "=https" --retry 3 -o "$BUNDLE" "$URL"
if command -v sha256sum >/dev/null 2>&1; then
  echo "$SHA256  $BUNDLE" | sha256sum -c - >&2
else
  echo "$SHA256  $BUNDLE" | shasum -a 256 -c - >&2
fi
unzip -p "$BUNDLE" manifest.json > "$MANIFEST"
echo "$MANIFEST"
