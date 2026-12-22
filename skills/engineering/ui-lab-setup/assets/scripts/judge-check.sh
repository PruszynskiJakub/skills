#!/usr/bin/env bash
# Prove the judge can work before a lab run spends minutes on the stack: sbx is signed in, the template exists, its
# Chromium starts, and Claude inside the sandbox answers. Prints one line per check and how to fix a failure.
#
#   judge-check.sh [template]      # default ui-lab-judge:1 (or LAB_JUDGE_TEMPLATE)
set -uo pipefail
template=${1:-${LAB_JUDGE_TEMPLATE:-ui-lab-judge:1}}
name=ui-lab-judge-check
fails=0
ok()  { printf '  \033[32m✓\033[0m %s\n' "$1"; }
bad() { printf '  \033[31m✗\033[0m %s -> %s\n' "$1" "$2"; fails=$((fails+1)); }
empty=$(mktemp -d); empty=$(cd "$empty" && pwd -P)
trap 'sbx rm --force $name >/dev/null 2>&1; rm -rf "$empty"' EXIT

. "$(cd "$(dirname "$0")" && pwd)/judge-docker.sh"
if [ "$(judge_runtime)" = docker ]; then
  # Inside an sbx sandbox: the judge is a container behind the egress filter.
  trap 'judge_docker_down $name; rm -rf "$empty"' EXIT
  if docker image inspect "$template" >/dev/null 2>&1; then ok "judge image $template"
  else bad "judge image $template" "run judge-image.sh"; exit 1; fi
  judge_docker_up "$name" "$template" || { bad "egress filter starts" "see the error above"; exit 1; }
  ok "egress filter starts"
  chmod a+rwx "$empty"
  if judge_docker_run "$name" "$template" "$empty" -- python3 -c 'from playwright.sync_api import sync_playwright as p
with p() as pw:
    b = pw.chromium.launch(); pg = b.new_page(); pg.set_content("<p>browser-ok</p>"); print(pg.inner_text("p")); b.close()' 2>/dev/null | grep -q browser-ok
  then ok "Chromium runs in the judge"
  else bad "Chromium runs in the judge" "rebuild with judge-image.sh"; fi
  if judge_docker_run "$name" "$template" "$empty" -- sh -c 'timeout 120 claude -p "Reply with exactly: JUDGE-OK"' 2>/dev/null | grep -q JUDGE-OK
  then ok "Claude answers in the judge, through the filter"
  else bad "Claude answers in the judge" "sbx login of this sandbox, or the filter's log: docker logs $name-filter"; fi
  # Canary: the sandbox's proxy injects the project's read tokens; the judge must not reach it or anything else.
  leak=$(judge_docker_run "$name" "$template" "$empty" -- python3 -c '
import os, socket, urllib.request
out = []
for url in ("https://github.com/", "https://registry.npmjs.org/"):
    try: urllib.request.urlopen(url, timeout=8); out.append(url)
    except Exception: pass
for host, port in (("gateway.docker.internal", 3128), ("1.1.1.1", 443)):
    try: socket.create_connection((host, port), timeout=5).close(); out.append(f"{host}:{port}")
    except Exception: pass
print(" ".join(out))' 2>/dev/null)
  if [ -z "$leak" ]; then ok "the judge reaches nothing but the lab and Claude"
  else bad "the judge reaches nothing but the lab and Claude" "it reached: $leak"; fi
  [ "$fails" -eq 0 ] && echo "judge-check: OK" || { echo "judge-check: $fails problem(s)"; exit 1; }
  exit 0
fi

command -v sbx >/dev/null || { bad "sbx installed" "brew install docker/tap/sbx"; exit 1; }
# Capture first: `grep -q` stops reading early, and under pipefail sbx's broken pipe would fail the check.
diag=$(sbx diagnose 2>/dev/null || true)
if grep -q "Authentication.*authenticated" <<<"$diag"; then ok "sbx signed in"
else bad "sbx signed in" "sbx diagnose shows how to sign in"; exit 1; fi
if grep -q "${template%%:*} *${template#*:}" <<<"$(sbx template ls 2>/dev/null)"; then ok "template $template"
else bad "template $template" "run judge-image.sh"; exit 1; fi

sbx rm --force "$name" >/dev/null 2>&1
if ! sbx create --name "$name" -t "$template" --pull never --skills off --static-mcp none --no-progress claude "$empty" >/dev/null 2>&1; then
  bad "sandbox starts from the template" "sbx diagnose; or rebuild with judge-image.sh"; exit 1
fi
ok "sandbox starts from the template"

if sbx exec "$name" python3 -c 'from playwright.sync_api import sync_playwright as p
with p() as pw:
    b = pw.chromium.launch(); pg = b.new_page(); pg.set_content("<p>browser-ok</p>"); print(pg.inner_text("p")); b.close()' 2>/dev/null | grep -q browser-ok
then ok "Chromium runs in the sandbox"
else bad "Chromium runs in the sandbox" "rebuild with judge-image.sh"; fi

if sbx exec -w "$empty" "$name" sh -c 'timeout 120 claude -p "Reply with exactly: JUDGE-OK"' 2>/dev/null | grep -q JUDGE-OK
then ok "Claude answers in the sandbox"
else bad "Claude answers in the sandbox" "sbx diagnose (sign-in, network policy for the model API), then retry"; fi

[ "$fails" -eq 0 ] && echo "judge-check: OK" || { echo "judge-check: $fails problem(s)"; exit 1; }
