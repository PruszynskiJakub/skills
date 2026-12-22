#!/usr/bin/env bash
# Build the judge's sandbox template: sbx's Claude image plus Playwright for Python and a headless Chromium, saved as
# a local template so a lab run starts in seconds and installs nothing.
#
#   judge-image.sh [tag]      # default ui-lab-judge:1; bump the tag when the content changes
#
# sbx's Claude image has Python and pip but no Node, so Playwright's MCP server and `npx playwright` are out; the
# Python package's bundled driver needs libatomic1, which the image lacks.
#
# Inside an sbx sandbox (a project enclave), where there is no sbx, it builds a Docker image instead, from
# ../judge/Dockerfile plus the sandbox's own `claude` binary (see judge-docker.sh).
set -euo pipefail
tag=${1:-${LAB_JUDGE_TEMPLATE:-ui-lab-judge:1}}
here=$(cd "$(dirname "$0")" && pwd)
. "$here/judge-docker.sh"
if [ "$(judge_runtime)" = docker ]; then
  ctx=$(mktemp -d); trap 'rm -rf "$ctx"' EXIT
  cp "$here/../judge/Dockerfile" "$ctx/"
  cp "$(readlink -f "$(command -v claude)")" "$ctx/claude" || { echo "no claude binary in this sandbox" >&2; exit 1; }
  echo "==> docker image $tag: Python Playwright, headless Chromium, this sandbox's claude"
  docker build -q -t "$tag" "$ctx"
  exit 0
fi
name=ui-lab-judge-build
empty=$(mktemp -d)
trap 'sbx rm --force $name >/dev/null 2>&1 || true; rm -rf "$empty"' EXIT

sbx rm --force "$name" >/dev/null 2>&1 || true
echo "==> sandbox $name from sbx's Claude image"
sbx create --name "$name" --skills off --static-mcp none --no-progress claude "$empty" >/dev/null
echo "==> Playwright for Python, its system libraries, headless Chromium"
sbx exec -u root "$name" sh -c 'apt-get update -qq && apt-get install -y -qq libatomic1 >/dev/null'
sbx exec "$name" sh -c 'pip install --user --break-system-packages -q playwright'
sbx exec -u root "$name" sh -c '/home/agent/.local/bin/playwright install-deps chromium >/dev/null'
sbx exec "$name" sh -c 'python3 -m playwright install chromium-headless-shell >/dev/null && python3 -m playwright --version'
sbx stop "$name" >/dev/null
echo "==> saving $tag"
sbx template rm "$tag" >/dev/null 2>&1 || true
sbx template save "$name" "$tag"
