#!/usr/bin/env bash
# Judge a running lab: a Claude agent in a Docker sandbox (sbx) uses the app in headless Chromium against an
# expectations file; verify.py then checks its quotes on the host and writes report.md.
#
#   judge.sh --expectations FILE --port PORT --out DIR [--path /app/] [--hint "log in as demo / demo"]
#            [--allow-port PORT]... [--model sonnet] [--template ui-lab-judge:1] [--name ui-lab-judge]
#
# --allow-port opens one more host port to the sandbox, for every other origin the browser itself calls (an auth
# server such as Supabase, an API on its own port). Anything the app baked in must then name it as
# host.docker.internal:<port>, the address the sandbox's browser can reach.
#
# The sandbox is the blindfold: it mounts one fresh folder (the judge's prompt, its browser helper, the expectations),
# no skills, no MCP servers, and its network reaches only PORT on the host. Exits 0 only when every check passes.
#
# Inside an sbx sandbox (a project enclave) there is no sbx: the judge then runs as a Docker container behind an
# egress filter (judge-docker.sh), and the lab's apps must listen on 0.0.0.0. LAB_JUDGE_RUNTIME=sbx|docker forces one.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
. "$here/judge-docker.sh"
runtime=$(judge_runtime)
judge_src=$(cd "$here/../judge" && pwd)
expectations="" port="" out="" path="/" hint="" extra_ports=() model=${LAB_JUDGE_MODEL:-sonnet}
template=${LAB_JUDGE_TEMPLATE:-ui-lab-judge:1} name=ui-lab-judge
while [ $# -gt 0 ]; do
  case $1 in
    --expectations) expectations=$2 ;; --port) port=$2 ;; --out) out=$2 ;; --path) path=$2 ;;
    --hint) hint=$2 ;; --allow-port) extra_ports+=("$2") ;; --model) model=$2 ;; --template) template=$2 ;; --name) name=$2 ;;
    *) echo "judge.sh: unknown argument $1" >&2; exit 2 ;;
  esac
  shift 2
done
[ -f "$expectations" ] && [ -n "$port" ] && [ -n "$out" ] || { sed -n 5,6p "$0" >&2; exit 2; }   # the usage lines above
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$port${path}" || true)
[ "$code" != 000 ] || { echo "judge.sh: nothing answers on 127.0.0.1:$port$path (is the lab up?)" >&2; exit 1; }
case $runtime in
  sbx) grep -q "${template%%:*} *${template#*:}" <<<"$(sbx template ls 2>/dev/null)" \
         || { echo "judge.sh: no sandbox template $template (run judge-image.sh)" >&2; exit 1; } ;;
  docker) docker image inspect "$template" >/dev/null 2>&1 \
         || { echo "judge.sh: no judge image $template (run judge-image.sh)" >&2; exit 1; } ;;
  *) echo "judge.sh: neither sbx (on a Mac) nor docker inside an sbx sandbox is available" >&2; exit 1 ;;
esac

# A fresh folder on a real path (sbx mounts /private/tmp, not the /tmp link), outside any checkout.
ws=$(mktemp -d "${TMPDIR:-/tmp}/ui-lab-judge.XXXXXX"); ws=$(cd "$ws" && pwd -P)
mkdir -p "$ws/screens"
cp "$judge_src/PROMPT.md" "$judge_src/lab.py" "$ws/"
cp "$expectations" "$ws/expectations.md"

prompt="Read PROMPT.md in this folder and follow it exactly: judge expectations.md against the application at \
\$LAB_URL${hint:+ ($hint)}, then write results.json."
lab_url="http://host.docker.internal:$port$path"

if [ "$runtime" = sbx ]; then
  cleanup() { sbx rm --force "$name" >/dev/null 2>&1 || true; }
  trap cleanup EXIT
  cleanup
  echo "==> judge sandbox $name (template $template, model $model)"
  sbx create --name "$name" -t "$template" --pull never --skills off --static-mcp none --no-progress claude "$ws" >/dev/null
  # sbx's proxy sees the sandbox's host.docker.internal:<port> as localhost:<port>: the rule must name localhost.
  for p in "$port" ${extra_ports[@]+"${extra_ports[@]}"}; do
    sbx policy allow network --sandbox "$name" "localhost:$p" >/dev/null
  done
  echo "==> judging $(grep -c '^## ' "$ws/expectations.md") headings (log: $ws/judge.log)"
  sbx exec -e LAB_URL="$lab_url" -w "$ws" "$name" \
    claude -p "$prompt" --model "$model" >"$ws/judge.log" 2>&1 || echo "the judge exited with an error (see judge.log)"
else
  trap 'judge_docker_down "$name"' EXIT
  echo "==> judge container $name (image $template, model $model) behind an egress filter"
  judge_docker_up "$name" "$template" "$port" ${extra_ports[@]+"${extra_ports[@]}"}
  for p in "$port" ${extra_ports[@]+"${extra_ports[@]}"}; do
    judge_docker_reaches "$p" || { echo "judge.sh: the judge cannot reach port $p: inside a sandbox the lab's apps must listen on 0.0.0.0, not 127.0.0.1" >&2; exit 1; }
  done
  chmod -R a+rwX "$ws"
  echo "==> judging $(grep -c '^## ' "$ws/expectations.md") headings (log: $ws/judge.log)"
  judge_docker_run "$name" "$template" "$ws" -e LAB_URL="$lab_url" -- \
    claude -p "$prompt" --model "$model" --permission-mode bypassPermissions >"$ws/judge.log" 2>&1 \
    || echo "the judge exited with an error (see judge.log)"
fi

status=0
python3 "$here/verify.py" "$ws" || status=$?
mkdir -p "$out"
cp -R "$ws/report.md" "$ws/results.json" "$ws/judge.log" "$ws/screens" "$out/" 2>/dev/null || true
rm -rf "$ws"
echo "report: $out/report.md"
exit $status
