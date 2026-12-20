#!/usr/bin/env bash
# Compiles the code under test into a scratch folder (build.mjs: no type
# checking, a few seconds), puts the daemon and the property test beside it,
# and runs the test there. Building outside the repo keeps the compiled files
# out of formal.mjs's list of loaded files: the claim covers the sources
# instead (see "covers" in claim.json).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d "${TMPDIR:-/tmp}/case-passed-XXXXXX")
trap 'rm -rf "$out"' EXIT
cd "$CODE_ROOT"
env -u NODE_V8_COVERAGE node "$here/build.mjs" "$out" >&2
mkdir -p "$out/web/daemon" "$out/tests"
cp -R web/daemon/src "$out/web/daemon/src"
cp package.json "$out/"
cp tests/case-passed.property.mjs "$out/tests/"
ln -s "$CODE_ROOT/node_modules" "$out/node_modules"
node "$out/tests/case-passed.property.mjs"
