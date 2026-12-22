# Sourced by judge.sh and judge-check.sh: the docker runtime, for a lab that itself runs inside an sbx sandbox (a
# project enclave), where sbx is not available. The judge runs as a container on an internal network whose only
# way out is egress-filter.py: the lab's ports, and Claude's API through the sandbox's proxy. The sandbox's proxy
# also injects the project's read tokens, so the judge must never reach it directly.

# Which runtime: LAB_JUDGE_RUNTIME, else sbx when installed, else docker when inside an sbx sandbox.
judge_runtime() {
  if [ -n "${LAB_JUDGE_RUNTIME:-}" ]; then echo "$LAB_JUDGE_RUNTIME"
  elif command -v sbx >/dev/null 2>&1; then echo sbx
  elif command -v docker >/dev/null 2>&1 && [ -n "${PROXY_CA_CERT_B64:-}" ]; then echo docker
  else echo none; fi
}

# The login the judge gets: the sandbox's placeholder token, which the proxy swaps for the real one. A real token
# (no "proxy" in it) is refused: it would then sit readable in the judge's container.
judge_token() {
  python3 - <<'PY'
import json, os, sys
try:
    t = json.load(open(os.path.expanduser("~/.claude/.credentials.json")))["claudeAiOauth"]["accessToken"]
except Exception as e:
    sys.exit(f"no Claude login in ~/.claude/.credentials.json ({e})")
if "proxy" not in t:
    sys.exit("~/.claude/.credentials.json holds a real token, not an sbx placeholder: the docker runtime only runs inside an sbx sandbox")
print(t)
PY
}

# judge_docker_up NAME IMAGE PORT... : the internal network, the filter on it, and the files the judge needs.
# Sets JUDGE_NET, JUDGE_FILTER, JUDGE_CA, JUDGE_TOKEN.
judge_docker_up() {
  local name=$1 image=$2; shift 2
  local here gw up_port lab_args=()
  here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
  JUDGE_NET="$name-net" JUDGE_FILTER="$name-filter"
  JUDGE_TOKEN=$(judge_token) || return 1
  # The proxy's name resolves to IPv6 first, which containers on the bridge cannot route.
  gw=$(getent ahostsv4 gateway.docker.internal | awk 'NR==1{print $1}')
  up_port=${HTTPS_PROXY##*:}; up_port=${up_port%%/*}
  [ -n "$gw" ] && [ -n "$up_port" ] || { echo "judge: cannot find the sandbox's proxy (HTTPS_PROXY=$HTTPS_PROXY)" >&2; return 1; }
  for p in "$@"; do lab_args+=(--lab-port "$p"); done
  judge_docker_down "$name"
  # After the cleanup above, which removes the previous run's file.
  JUDGE_CA=$(mktemp "${TMPDIR:-/tmp}/ui-lab-judge-ca.XXXXXX"); echo "$PROXY_CA_CERT_B64" | base64 -d >"$JUDGE_CA"; chmod 0644 "$JUDGE_CA"
  docker network create --internal "$JUDGE_NET" >/dev/null
  docker run -d --name "$JUDGE_FILTER" --add-host host.docker.internal:host-gateway \
    --add-host "gateway.docker.internal:$gw" -v "$here/egress-filter.py:/filter.py:ro" --entrypoint python3 "$image" \
    /filter.py --upstream "http://gateway.docker.internal:$up_port" "${lab_args[@]}" >/dev/null
  docker network connect "$JUDGE_NET" "$JUDGE_FILTER"
}

# judge_docker_run NAME IMAGE WORKDIR [docker run args...] -- COMMAND... : the judge container, filtered.
judge_docker_run() {
  local name=$1 image=$2 ws=$3; shift 3
  local extra=()
  while [ $# -gt 0 ] && [ "$1" != -- ]; do extra+=("$1"); shift; done
  shift
  local proxy="http://$JUDGE_FILTER:3128"
  docker run --rm --name "$name" --network "$JUDGE_NET" -u 1000:1000 -e HOME=/tmp \
    -e HTTPS_PROXY="$proxy" -e HTTP_PROXY="$proxy" -e NO_PROXY= -e LAB_PROXY="$proxy" \
    -e NODE_EXTRA_CA_CERTS=/ca.pem -e CLAUDE_CODE_OAUTH_TOKEN="$JUDGE_TOKEN" -e CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
    -v "$JUDGE_CA:/ca.pem:ro" -v "$ws:/judge" -w /judge ${extra[@]+"${extra[@]}"} "$image" "$@"
}

# Does the lab's app answer where the filter will look for it? A dev server bound to 127.0.0.1 does not.
judge_docker_reaches() {
  docker exec "$JUDGE_FILTER" python3 -c "import urllib.request,sys
try: urllib.request.urlopen('http://host.docker.internal:$1/', timeout=5)
except urllib.error.HTTPError: pass
except Exception as e: sys.exit(str(e))" >/dev/null 2>&1
}

judge_docker_down() {
  docker rm -f "$1" "$1-filter" >/dev/null 2>&1 || true
  docker network rm "$1-net" >/dev/null 2>&1 || true
  [ -n "${JUDGE_CA:-}" ] && [ -f "$JUDGE_CA" ] && rm -f "$JUDGE_CA"; JUDGE_CA=
  return 0
}
