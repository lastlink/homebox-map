#!/usr/bin/env bash
# updateVersion.sh - stamp the version from version-*.txt (generateVersion) into package.json, which the app shows.
# Usage: ./scripts/version/updateVersion.sh (from anywhere). Changes package.json; without a version-*.txt it leaves it alone.
set -euo pipefail
REPO="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$REPO"
VERSION_FILE=$(ls version-*.txt 2>/dev/null | head -n1 || true)
if [[ -z "$VERSION_FILE" ]]; then
  echo "No version-*.txt; run scripts/version/generateVersion.sh first. package.json left as is." >&2
  exit 0
fi
VERSION=$(grep '^version=' "$VERSION_FILE" | head -n1 | cut -d'=' -f2-)
npm pkg set "version=$VERSION"
echo "Stamped package.json with $VERSION"
