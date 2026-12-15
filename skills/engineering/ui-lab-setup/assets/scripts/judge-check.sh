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
