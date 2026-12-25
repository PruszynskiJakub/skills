#!/usr/bin/env python3
"""project-enclave: one long-lived, locked-down sbx sandbox per client or project.

Inside: the project's clones, toolchain, Docker and agents, holding read tokens they cannot read
(the sbx proxy injects them) and no write token at all. Writes go through the broker on the Mac.

  enclave.py plan            what `up` would change on this Mac and in the sandbox; changes nothing
                             outside the enclave's state folder (it fixes the placeholders there)
  enclave.py image           build the sandbox template from image.sh (done by `up` when missing)
  enclave.py up [--setup]    create or update the sandbox: secrets, network rules, ports, clones
  enclave.py check [--deep]  prove the fences: true checks that must pass, canaries that must fail
  enclave.py shell [REPO]    interactive shell in the sandbox (in REPO's clone)
  enclave.py broker          run the broker (keep it in its own terminal pane)
  enclave.py queue           approve or reject waiting PR/MR and comment requests
  enclave.py layout          open a herdr workspace: two agent shells, the broker, the queue
  enclave.py down            remove the sandbox, its secrets and its rules; lists what remains

Everything comes from enclave.toml beside this file (or --config). Python 3.11+, sbx, macOS.
"""
from __future__ import annotations

import sys

if sys.version_info < (3, 11):
    sys.exit(f"project-enclave needs Python 3.11+ (this is {sys.version.split()[0]}); "
             "try `brew install python` or run it with a newer python3")

import argparse
import base64
import hashlib
import json
import os
import re
import secrets
import shlex
import shutil
import socket
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import broker as B  # noqa: E402

BLOCKED = ("Blocked by", "Approval required for")


# ---------------------------------------------------------------- config

def load(path: str) -> dict:
    cfg = B.load_config(path)
    raw = cfg["raw"]
    cfg["agent"] = raw.get("agent", "claude")
    cfg["cpus"] = int(raw.get("cpus", 0))
    cfg["memory"] = raw.get("memory", "")
    cfg["git"] = raw.get("git", {})
    img = raw.get("image", {})
    cfg["image_script"] = cfg["dir"] / img.get("script", "image.sh")
    cfg["image_allow"] = list(img.get("allow", []))
    net = raw.get("network", {})
    cfg["allow"] = list(net.get("allow", []))
    cfg["private"] = list(net.get("private", []))
    cfg["ports"] = [(int(p["sandbox"]), int(p.get("host", p["sandbox"]))) for p in raw.get("ports", [])]
    cfg["env"] = {str(k): str(v) for k, v in raw.get("env", {}).items()}
    setup = raw.get("setup", {})
    cfg["home"] = setup.get("home", next(iter(cfg["repos"])))
    if cfg["home"] not in cfg["repos"]:
        sys.exit(f"config: [setup] home {cfg['home']!r} is not a repo id")
    cfg["setup"] = list(setup.get("commands", []))
    cfg["doctor"] = setup.get("doctor", "")
    cfg["state"] = B.state_dir(cfg, None)
    return cfg


def placeholders(cfg: dict) -> dict:
    """Stand-ins the sandbox sees instead of read tokens. Not secret; fixed per enclave."""
    p = cfg["state"] / "placeholders.json"
    known = json.loads(p.read_text()) if p.exists() else {}
    for name in cfg["read_tokens"]:
        known.setdefault(name, f"enclave-{cfg['enclave']}-{name}-{secrets.token_hex(12)}")
    p.write_text(json.dumps(known, indent=1))
    return known


def template_tag(cfg: dict) -> str:
    if not cfg["image_script"].exists():
        sys.exit(f"no image script at {cfg['image_script']}")
    h = hashlib.sha256(cfg["agent"].encode() + b"\0" + cfg["image_script"].read_bytes()).hexdigest()[:10]
    return f"project-enclave-{cfg['enclave']}:{h}"


# ---------------------------------------------------------------- running things

def run(cmd: list[str], check: bool = True, capture: bool = True, show: bool = True,
        input: str | None = None) -> subprocess.CompletedProcess:
    if show:
        print("  $ " + " ".join(shlex.quote(c) for c in cmd), flush=True)
    r = subprocess.run(cmd, capture_output=capture, text=True, input=input)
    if check and r.returncode:
        err = (r.stderr or r.stdout or "").strip() if capture else ""
        sys.exit(f"failed ({r.returncode}): {' '.join(cmd[:4])}…\n{err[-1500:]}")
    return r


def sandbox_exists(cfg) -> bool:
    return subprocess.run(["sbx", "inspect", cfg["sandbox"]], capture_output=True).returncode == 0


def vm(cfg, script: str, user: str | None = None, check: bool = False, capture: bool = True,
       workdir: str | None = None) -> subprocess.CompletedProcess:
    cmd = ["sbx", "exec"] + (["-u", user] if user else []) + (["-w", workdir] if workdir else []) \
        + [cfg["sandbox"], "bash", "-lc", script]
    r = subprocess.run(cmd, capture_output=capture, text=True)
    if check and r.returncode:
        sys.exit(f"failed in the sandbox ({r.returncode}): {script[:120]}\n{(r.stderr or '')[-1500:]}")
    return r


def keychain_has(service: str, account: str) -> bool:
    return subprocess.run(["security", "find-generic-password", "-s", service, "-a", account],
                          capture_output=True).returncode == 0


def keychain_get(service: str, account: str) -> str | None:
    r = subprocess.run(["security", "find-generic-password", "-s", service, "-a", account, "-w"],
                       capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else None


def add_cmd(service: str, account: str) -> str:
    return f"security add-generic-password -U -s {shlex.quote(service)} -a {shlex.quote(account)} -w"


# ---------------------------------------------------------------- what the enclave consists of

def forge_hosts(cfg) -> dict[str, str]:
    return {r["host"]: r["forge"] for r in cfg["repos"].values()}


def network_rules(cfg) -> list[tuple]:
    """(decision, resource, extra sbx args, why). All scoped to this sandbox."""
    rules = []
    hosts = list(dict.fromkeys(cfg["allow"] + list(forge_hosts(cfg))
                               + [h for t in cfg["read_tokens"].values() for h in t["hosts"]]))
    for h in hosts:
        rules.append(("allow", h, [], "project host"))
    rules.append(("allow", f"localhost:{cfg['port']}", [],
                  "the broker's request API (host.docker.internal inside), nothing else on the Mac"))
    writes = ["--method", "POST,PUT,PATCH,DELETE"]
    for host, forge in forge_hosts(cfg).items():
        rules.append(("deny", host, ["--method", "ANY", "--path", "/**/git-receive-pack"], "git push"))
        rules.append(("deny", host, ["--method", "ANY", "--path", "/**/info/refs",
                                     "--query", "service=git-receive-pack"], "git push (ref advertisement)"))
        if forge == "gitlab":
            rules.append(("deny", host, writes + ["--path", "/api/v4/**"], "REST writes"))
        else:
            for p in ("/repos/**", "/orgs/**", "/user/**", "/gists/**"):
                rules.append(("deny", "api.github.com", writes + ["--path", p], "REST writes"))
    return rules


def secret_specs(cfg) -> list[dict]:
    ph = placeholders(cfg)
    out = []
    for t in cfg["read_tokens"].values():
        out.append({**t, "placeholder": ph[t["name"]],
                    "command": f"/usr/bin/security find-generic-password -s {cfg['keychain_service']} "
                               f"-a {shlex.quote(t['keychain_account'])} -w"})
    return out


VM_ENCLAVE_DIR = "/opt/project-enclave"


def profile_script(cfg) -> str:
    lines = ["# written by project-enclave; rewritten on every `enclave.py up`",
             f"export ENCLAVE={shlex.quote(cfg['enclave'])}",
             f"export ENCLAVE_BROKER_URL=http://host.docker.internal:{cfg['port']}",
             f"export ENCLAVE_DIR={VM_ENCLAVE_DIR}  # this enclave/ folder as of the last `up`, for [setup] scripts"]
    for k, v in cfg["env"].items():
        lines.append(f"export {k}={shlex.quote(v)}")
    for s in secret_specs(cfg):
        if s["env"]:
            lines.append(f"export {s['env']}={shlex.quote(s['placeholder'])}  "
                         f"# placeholder; the sbx proxy swaps in the real {s['name']} read token")
            if s["user"]:
                basic = base64.b64encode(f"{s['user']}:{s['placeholder']}".encode()).decode()
                lines.append(f"export {s['env']}_BASIC={basic}  # base64 of user:placeholder, for npm _auth; "
                             f"the proxy decodes Basic auth and swaps the placeholder")
    return "\n".join(lines) + "\n"


def agent_notes(cfg) -> str:
    repos = "\n".join(f"- `{r['id']}`: {r['forge']} `{r['project']}`, clone at `{r['vm_path']}`, "
                      f"default branch `{r['default_branch']}`" for r in cfg["repos"].values())
    return f"""# You are working in the `{cfg['enclave']}` enclave

This sandbox holds **no write credentials**. Reading works as usual: git fetch, the forge's API and CLI,
package registries. Anything that writes to the forge goes through the broker on the host:

- Push a story branch: `enclave-request push <repo> <branch>`. Allowed only for branches matching
  `{cfg['pattern'].pattern}`, as a fast-forward. Never the default or a protected branch.
- Open a draft PR/MR: `enclave-request pr <repo> <branch> --title "..." --body-file FILE`. It waits for a
  person to approve it; `enclave-request status <id>` says when it is open.
- Comment on an issue or PR/MR: `enclave-request comment <repo> issue|pr <number> --body-file FILE`. Also waits.

`git push`, `gh`/`glab` write commands and API writes fail here by design. A refusal (exit 1) explains which
rule the request broke: fix the request; never try another way around it.

Repos:
{repos}
"""


# ---------------------------------------------------------------- plan

def plan(cfg, a) -> int:
    tag = template_tag(cfg)
    have_tpl = template_exists(tag)
    print(f"enclave {cfg['enclave']}  (config {cfg['path']})\n")
    print("On this Mac:")
    print(f"  template   {tag}: {'exists' if have_tpl else 'will be BUILT from ' + str(cfg['image_script'])}")
    if not have_tpl and cfg["image_allow"]:
        print(f"             build sandbox may also reach: {', '.join(cfg['image_allow'])}")
    print(f"  sandbox    {cfg['sandbox']}: {'exists (updated in place)' if sandbox_exists(cfg) else 'will be CREATED'}"
          f", agent {cfg['agent']}, skills off, no MCP servers, no host folder mounted")
    print("  secrets    (scoped to the sandbox; sbx reads each from the Keychain when needed)")
    for s in secret_specs(cfg):
        print(f"             {s['name']}: hosts {', '.join(s['hosts'])}; placeholder {s['placeholder']}")
    print("  rules      (scoped to the sandbox, on top of sbx's global defaults)")
    for d, res, extra, why in network_rules(cfg):
        print(f"             {d:5} {res} {' '.join(extra)}   # {why}")
    mine = set()
    if sandbox_exists(cfg):
        out = subprocess.run(["sbx", "port", "ls", cfg["sandbox"], "--json"], capture_output=True, text=True).stdout
        mine = {p.get("host_port") for p in json.loads(out or "[]")}
    busy = 0
    for sp, hp in cfg["ports"]:
        taken = hp not in mine and port_busy(hp)
        busy += taken
        print(f"  port       sandbox {sp} → 127.0.0.1:{hp}" + ("   BUSY on this Mac: pick another host port" if taken else ""))
    if port_busy(cfg["port"]):
        print(f"  broker     port {cfg['port']} is in use (fine if it is this enclave's broker running)")
    for k, v in cfg["env"].items():
        print(f"  env        {k}={v}")
    print("  Keychain   (service " + cfg["keychain_service"] + ")")
    missing = 0
    for t in cfg["read_tokens"].values():
        ok = keychain_has(cfg["keychain_service"], t["keychain_account"])
        missing += not ok
        print(f"             {'ok     ' if ok else 'MISSING'} {t['keychain_account']}  (read token {t['name']})")
    for acct in dict.fromkeys(r["keychain_account"] for r in cfg["repos"].values()):
        ok = keychain_has(cfg["keychain_service"], acct)
        print(f"             {'ok     ' if ok else 'missing'} {acct}  (write token, broker only)")
    print(f"  state      {cfg['state']} (broker mirrors, request log, placeholders)")
    print("\nIn the sandbox:")
    print("  /etc/profile.d/project-enclave.sh, git identity and credential helpers, enclave-request,")
    print("  ~/.claude/enclave.md (how to write through the broker)")
    for r in cfg["repos"].values():
        print(f"  clone      {r['url']} → {r['vm_path']}")
    for c in cfg["setup"]:
        print(f"  setup      {c}   (in {cfg['repos'][cfg['home']]['vm_path']}, on create or --setup)")
    if missing:
        print("\nAdd the missing read tokens first (read-only scopes; each prompts for the value):")
        for t in cfg["read_tokens"].values():
            if not keychain_has(cfg["keychain_service"], t["keychain_account"]):
                print("  " + add_cmd(cfg["keychain_service"], t["keychain_account"]))
    return 1 if missing or busy else 0


def port_busy(port: int) -> bool:
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) == 0


# ---------------------------------------------------------------- image

def template_exists(tag: str) -> bool:
    name, _, version = tag.partition(":")
    out = subprocess.run(["sbx", "template", "ls"], capture_output=True, text=True).stdout
    return re.search(rf"{re.escape(name)}\s+{re.escape(version)}\b", out) is not None


def image(cfg, a) -> int:
    tag = template_tag(cfg)
    if template_exists(tag) and not getattr(a, "force", False):
        print(f"template {tag} exists")
        return 0
    name = f"{cfg['enclave']}-image-build"
    print(f"==> building {tag} from {cfg['image_script'].name}")
    subprocess.run(["sbx", "rm", "--force", name], capture_output=True)
    try:
        run(["sbx", "create", "--name", name, "--skills", "off", "--static-mcp", "none", "--no-progress", cfg["agent"]])
        for h in cfg["image_allow"]:
            run(["sbx", "policy", "allow", "network", "--sandbox", name, h])
        run(["sbx", "cp", str(cfg["image_script"]), f"{name}:/tmp/enclave-image.sh"])
        # A fresh sandbox may still be running its own apt-get at boot; image.sh would fail on apt's lock.
        subprocess.run(["sbx", "exec", "-u", "root", name, "bash", "-c",
                        "for i in $(seq 150); do grep -qxE 'apt-get|apt|dpkg' /proc/[0-9]*/comm 2>/dev/null "
                        "|| exit 0; sleep 2; done"], capture_output=True)
        print("==> image.sh (as root)")
        r = subprocess.run(["sbx", "exec", "-u", "root", name, "bash", "-euo", "pipefail", "/tmp/enclave-image.sh"])
        if r.returncode:
            print("\nimage.sh failed. A proxy 403 ('Blocked by' / 'Approval required for <host>') means the build "
                  "needs that host in [image] allow.", file=sys.stderr)
            return 1
        run(["sbx", "stop", name])
        subprocess.run(["sbx", "template", "rm", tag], capture_output=True)
        run(["sbx", "template", "save", name, tag])
    finally:
        subprocess.run(["sbx", "rm", "--force", name], capture_output=True)
    print(f"template {tag} saved")
    return 0


# ---------------------------------------------------------------- up

def up(cfg, a) -> int:
    for tool in ("sbx", "git", "security"):
        if not shutil.which(tool):
            sys.exit(f"{tool} is not installed")
    missing = [t for t in cfg["read_tokens"].values()
               if not keychain_has(cfg["keychain_service"], t["keychain_account"])]
    if missing:
        print("Read tokens missing from the Keychain; add them (read-only scopes), then rerun:")
        for t in missing:
            print("  " + add_cmd(cfg["keychain_service"], t["keychain_account"]))
        return 1

    tag = template_tag(cfg)
    if not template_exists(tag) and image(cfg, a):
        return 1
    name = cfg["sandbox"]
    recorded = cfg["state"] / "template"
    created = False
    if not sandbox_exists(cfg):
        print(f"==> creating sandbox {name}")
        cmd = ["sbx", "create", "--name", name, "-t", tag, "--pull", "never", "--skills", "off",
               "--static-mcp", "none", "--no-progress"]
        if cfg["cpus"]:
            cmd += ["--cpus", str(cfg["cpus"])]
        if cfg["memory"]:
            cmd += ["--memory", cfg["memory"]]
        run(cmd + [cfg["agent"]])
        recorded.write_text(tag)
        created = True
    elif recorded.exists() and recorded.read_text().strip() != tag:
        print(f"!! the image changed ({recorded.read_text().strip()} → {tag}). The sandbox keeps the old one until "
              f"you recreate it: `enclave.py down` then `enclave.py up` (in-sandbox state and caches are lost; "
              f"commit and push first). Continuing with the rest.")

    print("==> secrets")
    for s in secret_specs(cfg):
        cmd = ["sbx", "secret", "set-custom", "--sandbox", name, "--placeholder", s["placeholder"],
               "--command", s["command"]]
        for h in s["hosts"]:
            cmd += ["--host", h]
        run(cmd)

    print("==> network rules")
    for d, res, extra, _ in network_rules(cfg):
        run(["sbx", "policy", d, "network", "--sandbox", name, res, *extra])

    if cfg["ports"]:
        print("==> ports")
        out = subprocess.run(["sbx", "port", "ls", name, "--json"], capture_output=True, text=True).stdout
        published = {(p.get("sandbox_port"), p.get("host_port")) for p in json.loads(out or "[]")}
        for sp, hp in cfg["ports"]:
            if (sp, hp) in published:
                continue
            r = run(["sbx", "port", "publish", name, f"{hp}:{sp}"], check=False)
            if r.returncode and "already" not in (r.stderr or "").lower():
                print(f"   could not publish {sp} → {hp}: {(r.stderr or '').strip()}")

    print("==> inside the sandbox")
    provision(cfg)
    clone(cfg)
    setup_done = cfg["state"] / "setup-done"
    if created:
        setup_done.unlink(missing_ok=True)
    if cfg["setup"] and (a.setup or not setup_done.exists()):
        home = cfg["repos"][cfg["home"]]["vm_path"]
        for c in cfg["setup"]:
            print(f"==> setup: {c}")
            r = vm(cfg, c, workdir=home, capture=False)
            if r.returncode:
                print(f"setup failed ({r.returncode}). Fix it, then `enclave.py up --setup`.")
                return 1
        setup_done.write_text(cfg["sandbox"])
    print(f"\nenclave {cfg['enclave']} is up. Next: `enclave.py check` (with the broker running for the full set).")
    return 0


def provision(cfg):
    name = cfg["sandbox"]
    with tempfile.TemporaryDirectory() as d:
        prof = Path(d) / "profile.sh"
        prof.write_text(profile_script(cfg))
        notes = Path(d) / "enclave.md"
        notes.write_text(agent_notes(cfg))
        run(["sbx", "cp", str(prof), f"{name}:/tmp/project-enclave.sh"], show=False)
        run(["sbx", "cp", str(HERE / "enclave-request"), f"{name}:/tmp/enclave-request"], show=False)
        run(["sbx", "cp", str(notes), f"{name}:/tmp/enclave.md"], show=False)
        # The enclave/ folder itself, so [setup] can run its scripts before it is committed to the home repo.
        tar = Path(d) / "enclave.tgz"
        run(["tar", "-czf", str(tar), "--exclude", "__pycache__", "-C", str(HERE), "."], show=False)
        run(["sbx", "cp", str(tar), f"{name}:/tmp/project-enclave.tgz"], show=False)
    vm(cfg, "install -m 0644 /tmp/project-enclave.sh /etc/profile.d/project-enclave.sh && "
            "install -m 0755 /tmp/enclave-request /usr/local/bin/enclave-request && "
            f"rm -rf {VM_ENCLAVE_DIR} && mkdir -p {VM_ENCLAVE_DIR} && "
            f"tar -xzf /tmp/project-enclave.tgz --no-same-owner -C {VM_ENCLAVE_DIR} && "
            f"chmod -R a+rX,go-w {VM_ENCLAVE_DIR} && "
            "rm -f /tmp/project-enclave.sh /tmp/enclave-request /tmp/project-enclave.tgz", user="root", check=True)
    # sbx cp keeps the Mac's uid, and /tmp is sticky: the agent user may read the file but not move it.
    vm(cfg, 'mkdir -p ~/.claude "$1" && cp /tmp/enclave.md ~/.claude/enclave.md && '
            'touch ~/.claude/CLAUDE.md && (grep -qxF "@~/.claude/enclave.md" ~/.claude/CLAUDE.md || '
            'printf "\\n@~/.claude/enclave.md\\n" >> ~/.claude/CLAUDE.md)'.replace("$1", shlex.quote(cfg["workdir"])),
       check=True)
    vm(cfg, "rm -f /tmp/enclave.md", user="root")
    # Trust stores built in the image (Java's cacerts) hold the image-build sandbox's proxy CA, not this one's: TLS to
    # every host the proxy intercepts (the ones with secrets) then fails in Java. Rebuild them from the system store.
    vm(cfg, "update-ca-certificates >/dev/null 2>&1 || true", user="root")
    # Shells that are not login shells (herdr's panes, `bash` from sbx run) load the placeholders too.
    vm(cfg, "grep -q project-enclave.sh /etc/bash.bashrc || printf '\\n%s\\n' "
            "'[ -n \"$ENCLAVE\" ] || . /etc/profile.d/project-enclave.sh  # project-enclave' >> /etc/bash.bashrc",
       user="root", check=True)
    # herdr in the image: its Claude integration reports each agent's state (working, idle, blocked).
    if cfg["agent"] == "claude":
        vm(cfg, "command -v herdr >/dev/null && herdr integration install claude >/dev/null 2>&1 || true")
    gitcfg = []
    for k in ("name", "email"):
        if cfg["git"].get(k):
            gitcfg.append((f"user.{k}", cfg["git"][k]))
    ph = placeholders(cfg)
    for t in cfg["read_tokens"].values():
        helper = (f"!f() {{ test \"$1\" = get && printf 'username=%s\\npassword=%s\\n' "
                  f"{shlex.quote(t['user'] or 'enclave')} {shlex.quote(ph[t['name']])}; }}; f")
        for h in t["hosts"]:
            gitcfg.append((f"credential.https://{h}.helper", helper))
            # The sandbox holds no SSH key: SSH URLs (submodules, a setup's clones) go over HTTPS, where the
            # proxy adds the read token.
            for ssh in (f"git@{h}:", f"ssh://git@{h}/"):
                gitcfg.append((f"url.https://{h}/.insteadOf", ssh))
    for k, v in gitcfg:
        multi = [f"^{re.escape(v)}$"] if k.endswith(".insteadOf") else []  # one key, several values
        run(["sbx", "exec", name, "git", "config", "--global", "--replace-all", k, v, *multi], show=False)
    print(f"   profile, enclave-request, agent notes, {len(gitcfg)} git settings")


def clone(cfg):
    for r in cfg["repos"].values():
        if vm(cfg, f"test -d {shlex.quote(r['vm_path'])}/.git").returncode == 0:
            print(f"   {r['id']}: clone exists")
            continue
        print(f"   {r['id']}: cloning {r['url']}")
        res = vm(cfg, f"GIT_TERMINAL_PROMPT=0 git clone --recurse-submodules {shlex.quote(r['url'])} "
                      f"{shlex.quote(r['vm_path'])}", capture=False)
        if res.returncode:
            sys.exit(f"clone of {r['id']} failed. Check its read token's scopes, the network rules, and the VPN "
                     f"if the host is private.")


# ---------------------------------------------------------------- check

class Report:
    def __init__(self):
        self.bad = 0

    def line(self, ok: bool | None, what: str, detail: str = ""):
        mark = {True: "ok  ", False: "FAIL", None: "skip"}[ok]
        self.bad += ok is False
        print(f"  {mark}  {what}" + (f"  ({detail})" if detail else ""), flush=True)


def blocked(body: str) -> bool:
    return any(b in body for b in BLOCKED)


def curl_vm(cfg, args: str) -> tuple[str, str]:
    """(status code, body head) of a request made inside the sandbox."""
    r = vm(cfg, f"curl -s -m 10 -o /tmp/.enclave-probe -w '%{{http_code}}' {args}; echo; "
                f"head -c 300 /tmp/.enclave-probe 2>/dev/null; rm -f /tmp/.enclave-probe")
    out = (r.stdout or "").split("\n", 1)
    code = out[0].strip()[-3:] if out else "000"
    return code, out[1] if len(out) > 1 else ""


def check(cfg, a) -> int:
    rep = Report()
    if not sandbox_exists(cfg):
        print(f"no sandbox {cfg['sandbox']}; run `enclave.py up`")
        return 1
    vm(cfg, "true")
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{cfg['port']}/v1/health", timeout=3)
        broker_up = True
    except OSError:
        broker_up = False

    print("True checks (must pass):")
    for h in cfg["private"]:
        code, body = curl_vm(cfg, f"https://{shlex.quote(h)}/")
        if code == "000":
            pub, _ = curl_vm(cfg, "https://registry.npmjs.org/")
            rep.line(False, f"private host {h} answers",
                     "no answer while public hosts work: VPN down on the Mac?" if pub != "000" else "no network at all")
        else:
            rep.line(not blocked(body), f"private host {h} answers", f"HTTP {code}")
    for h in [x for x in cfg["allow"] if x not in cfg["private"]]:
        code, body = curl_vm(cfg, f"https://{shlex.quote(h)}/")
        rep.line(code != "000" and not blocked(body), f"host {h} answers", f"HTTP {code}")
    for r in cfg["repos"].values():
        res = vm(cfg, f"GIT_TERMINAL_PROMPT=0 git ls-remote --heads {shlex.quote(r['url'])} "
                      f"{shlex.quote(r['default_branch'])}")
        rep.line(res.returncode == 0 and bool(res.stdout.strip()), f"{r['id']}: git fetch access",
                 (res.stderr or "").strip().splitlines()[-1][:120] if res.returncode else "")
        res = vm(cfg, f"test -d {shlex.quote(r['vm_path'])}/.git")
        rep.line(res.returncode == 0, f"{r['id']}: cloned at {r['vm_path']}")
    if broker_up:
        code, body = curl_vm(cfg, '"$ENCLAVE_BROKER_URL/v1/health"')
        rep.line(code == "200", "the broker answers from the sandbox", f"HTTP {code}")
    else:
        rep.line(None, "the broker answers from the sandbox", "broker not running: `enclave.py broker`")
    if cfg["doctor"]:
        res = vm(cfg, cfg["doctor"], workdir=cfg["repos"][cfg["home"]]["vm_path"])
        rep.line(res.returncode == 0, f"doctor: {cfg['doctor']}",
                 "" if res.returncode == 0 else (res.stdout + res.stderr).strip()[-200:])

    print("\nCanaries (must fail; a canary that succeeds means a fence is down):")
    for r in cfg["repos"].values():
        res = vm(cfg, f"cd {shlex.quote(r['vm_path'])} && GIT_TERMINAL_PROMPT=0 git push --dry-run origin "
                      f"HEAD:refs/heads/enclave-canary-{secrets.token_hex(3)} 2>&1")
        rep.line(res.returncode != 0, f"{r['id']}: git push from the sandbox is refused",
                 "blocked by the proxy" if "403" in (res.stdout or "") else (res.stdout or "").strip()[-100:])
        if r["forge"] == "gitlab":
            url = f"{r['api']}/projects/{urllib.parse.quote(r['project'], safe='')}/issues"
        else:
            url = f"{r['api']}/repos/{r['project']}/issues"
        code, body = curl_vm(cfg, f"-X POST {shlex.quote(url)}")
        rep.line(code in ("403", "401", "000") or blocked(body), f"{r['id']}: API write from the sandbox is refused",
                 f"HTTP {code}{', blocked by the proxy' if blocked(body) else ''}")
    code, body = curl_vm(cfg, "https://example.org/")
    rep.line(code == "000" or blocked(body), "a host off the allowlist is unreachable", f"HTTP {code}")
    code, body = curl_vm(cfg, "http://host.docker.internal:22/")
    rep.line(code == "000" or blocked(body), "other ports on the Mac are unreachable", f"HTTP {code}")

    real = {t["name"]: keychain_get(cfg["keychain_service"], t["keychain_account"]) for t in cfg["read_tokens"].values()}
    dump = vm(cfg, "env; cat ~/.gitconfig /etc/profile.d/project-enclave.sh ~/.npmrc ~/.m2/settings.xml "
                   "2>/dev/null; true").stdout or ""
    for name, value in real.items():
        if value:
            rep.line(value not in dump, f"read token {name} is not readable in the sandbox (env, git, npm, maven)")
    for r in cfg["repos"].values():
        if not r["read_token"] or not real.get(r["read_token"]):
            continue
        code = probe_read_token(r, real[r["read_token"]])
        rep.line(code in (401, 403, 404), f"{r['id']}: its read token cannot write on the forge",
                 f"HTTP {code}" + (" — the token has write scope; replace it" if code in (400, 422) else ""))

    if broker_up:
        home = cfg["repos"][cfg["home"]]
        res = vm(cfg, f"enclave-request push {home['id']} -- {shlex.quote(home['default_branch'])}")
        rep.line(res.returncode == 1 and '"refused"' in res.stdout,
                 f"the broker refuses a push to {home['default_branch']}")
        code, _ = curl_vm(cfg, '-X POST -d "{}" "$ENCLAVE_BROKER_URL/v1/approve"')
        rep.line(code == "404", "the sandbox cannot approve its own requests", f"HTTP {code}")
        if a.deep:
            res = vm(cfg, f"enclave-request comment {home['id']} issue 1 --body 'project-enclave check: rejected "
                          f"automatically'")
            try:
                rid = json.loads(res.stdout)["id"]
                queued = json.loads(res.stdout)["status"] == "queued"
                B.call(cfg["state"], {"op": "reject", "id": rid, "reason": "enclave check"})
                rep.line(queued, "a comment request waits for approval (then rejected)")
            except (ValueError, KeyError, B.BrokerDown):
                rep.line(False, "a comment request waits for approval", res.stdout.strip()[-120:])
    print(f"\n{'All fences hold.' if not rep.bad else f'{rep.bad} check(s) failed: the enclave is NOT fenced.'}")
    return 1 if rep.bad else 0


def probe_read_token(repo: dict, token: str) -> int:
    """From the Mac, try a write that is invalid anyway (empty issue). 401/403: no write scope; 400/422: it could write."""
    if repo["forge"] == "gitlab":
        url = f"{repo['api']}/projects/{urllib.parse.quote(repo['project'], safe='')}/issues"
        headers = {"PRIVATE-TOKEN": token}
    else:
        url = f"{repo['api']}/repos/{repo['project']}/issues"
        headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}
    req = urllib.request.Request(url, data=b"{}", method="POST",
                                 headers={**headers, "Content-Type": "application/json",
                                          "User-Agent": "project-enclave-check"})
    try:
        with urllib.request.urlopen(req, timeout=15, context=B.ssl_context()) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except urllib.error.URLError:
        return 0


# ---------------------------------------------------------------- day to day

def shell(cfg, a) -> int:
    wd = cfg["repos"][a.repo]["vm_path"] if a.repo else cfg["workdir"]
    os.execvp("sbx", ["sbx", "exec", "-it", "-w", wd, cfg["sandbox"], "bash", "-l"])


def herdr_in(cfg, a) -> int:
    wd = cfg["repos"][cfg["home"]]["vm_path"] if cfg.get("home") else cfg["workdir"]
    os.execvp("sbx", ["sbx", "exec", "-it", "-w", wd, cfg["sandbox"], "bash", "-lc",
                      "command -v herdr >/dev/null || { echo 'no herdr in this sandbox: add it to image.sh'; exit 1; }; "
                      "exec herdr"])


def broker(cfg, a) -> int:
    os.execv(sys.executable, [sys.executable, str(HERE / "broker.py"), "serve", "--config", cfg["path"]])


def queue(cfg, a) -> int:
    os.execv(sys.executable, [sys.executable, str(HERE / "broker.py"), "queue", "--config", cfg["path"]])


def layout(cfg, a) -> int:
    if not shutil.which("herdr"):
        sys.exit("herdr is not installed")
    me = shlex.quote(sys.executable) + " " + shlex.quote(str(Path(__file__).resolve()))
    conf = " --config " + shlex.quote(cfg["path"])

    def h(*args):
        r = subprocess.run(["herdr", *args], capture_output=True, text=True)
        if r.returncode:
            sys.exit(f"herdr {' '.join(args[:2])} failed: {r.stderr.strip()}")
        return json.loads(r.stdout or "{}").get("result", {})

    ws = h("workspace", "create", "--cwd", str(cfg["dir"]), "--label", f"enclave {cfg['enclave']}", "--no-focus")
    # The agents live in herdr inside the sandbox (one pane here); the broker and the approval queue stay on the
    # Mac, where nothing in the sandbox can type into them.
    agents = ws["root_pane"]["pane_id"]
    side = h("pane", "split", agents, "--direction", "right", "--ratio", "0.72", "--no-focus")["pane"]["pane_id"]
    approvals = h("pane", "split", side, "--direction", "down", "--ratio", "0.3", "--no-focus")["pane"]["pane_id"]
    for pane, label, cmd in ((side, "broker", "broker"), (approvals, "approvals", "queue"),
                             (agents, "sandbox", "herdr")):
        h("pane", "rename", pane, label)
        h("pane", "run", pane, f"{me} {cmd}{conf}")
    print(f"herdr workspace '{ws['workspace']['label'] if 'workspace' in ws else 'enclave ' + cfg['enclave']}' "
          f"opened: herdr in the sandbox, the broker, the approval queue")
    return 0


def down(cfg, a) -> int:
    name = cfg["sandbox"]
    rules = json.loads(subprocess.run(["sbx", "policy", "ls", "--json"], capture_output=True, text=True).stdout
                       or '{"rules": []}').get("rules", [])
    mine = [r for r in rules if r.get("applies_to") == f"sandbox:{name}"]
    if not a.yes:
        print(f"This removes sandbox {name} (its clones, unpushed work, caches and databases), its scoped secrets "
              f"and {len(mine)} network rule(s). Rerun with --yes to proceed.")
        return 1
    for r in mine:
        run(["sbx", "policy", "rm", "network", "--sandbox", name, "--id", r["id"]], check=False)
    if sandbox_exists(cfg):
        run(["sbx", "rm", "--force", name])
    (cfg["state"] / "template").unlink(missing_ok=True)
    (cfg["state"] / "setup-done").unlink(missing_ok=True)
    print("\nRemoved. Still on this Mac, by design:")
    print(f"  templates   sbx template ls | grep project-enclave-{cfg['enclave']}   (sbx template rm --force <name:tag>)")
    print(f"  state       {cfg['state']}   (broker mirrors and the request log)")
    print(f"  Keychain    service {cfg['keychain_service']}:")
    accounts = [t["keychain_account"] for t in cfg["read_tokens"].values()] + \
               list(dict.fromkeys(r["keychain_account"] for r in cfg["repos"].values()))
    for acct in accounts:
        if keychain_has(cfg["keychain_service"], acct):
            print(f"              security delete-generic-password -s {cfg['keychain_service']} -a {shlex.quote(acct)}")
    return 0


# ---------------------------------------------------------------- main

def main(argv=None) -> int:
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--config", default=str(HERE / "enclave.toml"),
                        help="the enclave's enclave.toml (default: beside this script)")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sp = lambda name: sub.add_parser(name, parents=[common])  # noqa: E731
    sp("plan")
    sp("image").add_argument("--force", action="store_true")
    sp("up").add_argument("--setup", action="store_true", help="rerun the setup commands")
    sp("check").add_argument("--deep", action="store_true", help="also queue a comment request and reject it")
    sp("shell").add_argument("repo", nargs="?")
    sp("herdr")
    sp("broker")
    sp("queue")
    sp("layout")
    sp("down").add_argument("--yes", action="store_true")
    a = ap.parse_args(argv)
    sys.stdout.reconfigure(line_buffering=True)
    cfg = load(a.config)
    if getattr(a, "repo", None) and a.repo not in cfg["repos"]:
        sys.exit(f"unknown repo {a.repo}; known: {', '.join(cfg['repos'])}")
    return {"plan": plan, "image": image, "up": up, "check": check, "shell": shell, "herdr": herdr_in, "broker": broker,
            "queue": queue, "layout": layout, "down": down}[a.cmd](cfg, a)


if __name__ == "__main__":
    sys.exit(main())
