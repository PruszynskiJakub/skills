#!/usr/bin/env python3
"""project-enclave broker: the only process that holds an enclave's write credentials.

One instance per enclave (a client or project), on the Mac. Agents in the enclave's sandbox send it typed requests
over HTTP (the one host port the sandbox may reach); people approve over a local Unix socket
the sandbox cannot reach.

  push     story branch to one of the enclave's repos. Checked, then pushed without asking.
  pr       draft PR / MR. Queued until approved.
  comment  on an issue or PR / MR. Queued until approved.

Commits leave the sandbox as a git bundle the broker copies out and imports into its own
host-side mirror (no hooks, no config from the sandbox), and are checked there before pushing.

Usage:
  broker.py serve   --config broker.toml          run the broker
  broker.py queue   --config broker.toml          interactive approval queue (herdr pane)
  broker.py list    --config broker.toml [--all]
  broker.py show    --config broker.toml ID
  broker.py approve --config broker.toml ID
  broker.py reject  --config broker.toml ID [--reason TEXT]
  broker.py check   --config broker.toml          config, tokens and forge access, nothing written

The config is the enclave's enclave.toml (the broker reads enclave, [broker], [branches], [[repos]]).
Write tokens come from the macOS Keychain: service `project-enclave.<enclave>`, account
`<forge host>/write` unless the repo sets `write_token_account`. ENCLAVE_BROKER_TOKEN_<REPO_ID>
overrides that (tests). State lives in ~/.local/state/project-enclave/<enclave> unless
--state-dir or ENCLAVE_BROKER_STATE says otherwise.
"""
from __future__ import annotations

import sys

if sys.version_info < (3, 11):
    sys.exit(f"project-enclave needs Python 3.11+ (this is {sys.version.split()[0]}); "
             "try `brew install python` or run it with a newer python3")

import argparse
import base64
import fnmatch
import json
import os
import re
import secrets
import select
import shutil
import signal
import socket
import socketserver
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import tomllib
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_REQUEST = 256 * 1024
MAX_TEXT = 64 * 1024
MAX_TITLE = 255
SHA = re.compile(r"^[0-9a-f]{40}(?:[0-9a-f]{24})?$")
REPO_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")


class Refused(Exception):
    """The request breaks a rule. Nothing was written."""


class Failed(Exception):
    """Something on the way broke (sandbox, git, forge)."""


# ---------------------------------------------------------------- config

def load_config(path: str) -> dict:
    with open(path, "rb") as f:
        c = tomllib.load(f)

    def need(d, key, where):
        if key not in d or d[key] in ("", None):
            sys.exit(f"config {path}: {where} needs `{key}`")
        return d[key]

    enclave = need(c, "enclave", "top level")
    if not REPO_ID.match(enclave):
        sys.exit(f"config {path}: enclave must match {REPO_ID.pattern}")
    service = f"project-enclave.{enclave}"
    cfg = {
        "path": str(Path(path).resolve()),
        "dir": Path(path).resolve().parent,
        "raw": c,
        "enclave": enclave,
        "keychain_service": service,
        "sandbox": c.get("sandbox", enclave),
        "transport": c.get("transport", "sbx"),
        "port": int(need(need(c, "broker", "top level"), "port", "[broker]")),
        "workdir": c.get("workdir", "/home/agent/workspace").rstrip("/"),
    }
    if cfg["transport"] not in ("sbx", "local"):
        sys.exit(f"config {path}: transport is sbx or local")

    b = need(c, "branches", "top level")
    try:
        cfg["pattern"] = re.compile(need(b, "pattern", "[branches]"))
    except re.error as e:
        sys.exit(f"config {path}: [branches] pattern: {e}")
    cfg["protected"] = list(b.get("protected", []))

    cfg["read_tokens"] = {}
    for t in c.get("read_tokens", []):
        name = need(t, "name", "[[read_tokens]]")
        hosts = need(t, "hosts", f"read token {name}")
        cfg["read_tokens"][name] = {
            "name": name,
            "hosts": list(hosts),
            "user": t.get("user", ""),
            "env": t.get("env", ""),
            "keychain_account": t.get("keychain_account", f"{hosts[0]}/read"),
        }

    cfg["repos"] = {}
    for r in need(c, "repos", "top level"):
        rid = need(r, "id", "[[repos]]")
        if not REPO_ID.match(rid):
            sys.exit(f"config {path}: repo id {rid!r} must match {REPO_ID.pattern}")
        forge = need(r, "forge", f"repo {rid}")
        if forge not in ("github", "gitlab"):
            sys.exit(f"config {path}: repo {rid}: forge is github or gitlab")
        url = need(r, "url", f"repo {rid}")
        host = urllib.parse.urlsplit(url).hostname or ""
        api = r.get("api") or ("https://api.github.com" if forge == "github"
                               else f"https://{host}/api/v4")
        read = r.get("read_token", "")
        if read and read not in cfg["read_tokens"]:
            sys.exit(f"config {path}: repo {rid}: no [[read_tokens]] named {read!r}")
        vm_path = r.get("vm_path") or f"{cfg['workdir']}/{r.get('path', rid)}"
        cfg["repos"][rid] = {
            "id": rid,
            "forge": forge,
            "url": url,
            "host": host,
            "project": need(r, "project", f"repo {rid}"),
            "api": api.rstrip("/"),
            "default_branch": r.get("default_branch", "main"),
            "vm_path": vm_path,
            "read_token": read,
            "keychain_service": service,
            "keychain_account": r.get("write_token_account", f"{host}/write"),
        }
    return cfg


def state_dir(cfg: dict, override: str | None) -> Path:
    d = Path(override or os.environ.get("ENCLAVE_BROKER_STATE")
             or Path.home() / ".local/state/project-enclave" / cfg["enclave"])
    d.mkdir(parents=True, exist_ok=True)
    os.chmod(d, 0o700)
    return d


def token_for(repo: dict) -> str:
    env = "ENCLAVE_BROKER_TOKEN_" + re.sub(r"\W", "_", repo["id"]).upper()
    if os.environ.get(env):
        return os.environ[env]
    r = subprocess.run(["security", "find-generic-password", "-s", repo["keychain_service"],
                        "-a", repo["keychain_account"], "-w"], capture_output=True, text=True)
    if r.returncode or not r.stdout.strip():
        raise Failed(f"no Keychain item (service {repo['keychain_service']}, account "
                     f"{repo['keychain_account']}) for repo {repo['id']}")
    return r.stdout.strip()


# ---------------------------------------------------------------- git on the host

def git_env(extra: list[tuple[str, str]] = ()) -> dict:
    """Ignore the user's git config entirely: no helpers, no hooks, no rewrites."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1", GIT_TERMINAL_PROMPT="0",
               GIT_ASKPASS="", SSH_ASKPASS="")
    pairs = [("credential.helper", ""), ("core.hooksPath", os.devnull),
             ("protocol.ext.allow", "never"), *extra]
    env["GIT_CONFIG_COUNT"] = str(len(pairs))
    for i, (k, v) in enumerate(pairs):
        env[f"GIT_CONFIG_KEY_{i}"] = k
        env[f"GIT_CONFIG_VALUE_{i}"] = v
    return env


def auth_pairs(repo: dict) -> list[tuple[str, str]]:
    parts = urllib.parse.urlsplit(repo["url"])
    if parts.scheme not in ("https", "http"):
        return []  # a local path or file:// remote (tests) needs no auth
    user = "x-access-token" if repo["forge"] == "github" else "oauth2"
    basic = base64.b64encode(f"{user}:{token_for(repo)}".encode()).decode()
    return [(f"http.{parts.scheme}://{parts.netloc}/.extraHeader", f"Authorization: Basic {basic}")]


def git(args: list[str], cwd: Path | None = None, env: dict | None = None,
        check: bool = True) -> subprocess.CompletedProcess:
    r = subprocess.run(["git", *args], cwd=cwd, env=env or git_env(), capture_output=True, text=True)
    if check and r.returncode:
        raise Failed(f"git {args[0]} failed: {scrub(r.stderr.strip())[:600]}")
    return r


def scrub(text: str) -> str:
    return re.sub(r"(Authorization: \w+ )\S+", r"\1***", text)


def rev(mirror: Path, ref: str) -> str | None:
    r = git(["rev-parse", "--verify", "--quiet", ref + "^{commit}"], cwd=mirror, check=False)
    return r.stdout.strip() or None


# ---------------------------------------------------------------- the sandbox side

class SbxTransport:
    """Reach the enclave's sandbox with sbx. Arguments go through as argv, never a shell."""

    def __init__(self, sandbox: str):
        self.sandbox = sandbox

    def _run(self, args: list[str]) -> subprocess.CompletedProcess:
        return subprocess.run(["sbx", "exec", self.sandbox, *args], capture_output=True, text=True)

    def ensure_up(self):
        r = self._run(["true"])
        if r.returncode:
            raise Failed(f"sandbox {self.sandbox} is not reachable: {r.stderr.strip()[:300]}")

    def git(self, repo: dict, args: list[str]) -> subprocess.CompletedProcess:
        return self._run(["git", "-C", repo["vm_path"], *args])

    def vm_file(self, rid: str, host_dir: Path) -> str:
        return f"/tmp/cs-broker-{rid}.bundle"

    def copy_out(self, vm_file: str, host_file: Path):
        r = subprocess.run(["sbx", "cp", f"{self.sandbox}:{vm_file}", str(host_file)],
                           capture_output=True, text=True)
        self._run(["rm", "-f", vm_file])
        if r.returncode:
            raise Failed(f"sbx cp failed: {r.stderr.strip()[:300]}")


class LocalTransport:
    """The 'sandbox' is a directory on this machine. For tests only."""

    def ensure_up(self):
        pass

    def git(self, repo: dict, args: list[str]) -> subprocess.CompletedProcess:
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        return subprocess.run(["git", "-C", repo["vm_path"], *args], capture_output=True, text=True,
                              env=env)

    def vm_file(self, rid: str, host_dir: Path) -> str:
        return str(host_dir / f"{rid}.vm.bundle")

    def copy_out(self, vm_file: str, host_file: Path):
        shutil.move(vm_file, host_file)


def last_sha(out: str) -> str | None:
    for line in reversed(out.splitlines()):
        if SHA.match(line.strip()):
            return line.strip()
    return None


# ---------------------------------------------------------------- the broker

class Broker:
    def __init__(self, cfg: dict, state: Path):
        self.cfg = cfg
        self.state = state
        self.transport = SbxTransport(cfg["sandbox"]) if cfg["transport"] == "sbx" else LocalTransport()
        (state / "requests").mkdir(exist_ok=True)
        (state / "mirrors").mkdir(exist_ok=True)
        (state / "tmp").mkdir(exist_ok=True)
        self.lock = threading.Lock()
        self.repo_locks = {rid: threading.Lock() for rid in cfg["repos"]}

    # -- records

    def new_id(self) -> str:
        return datetime.now().strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(2)

    def save(self, rec: dict):
        p = self.state / "requests" / f"{rec['id']}.json"
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(rec, indent=1))
        tmp.replace(p)

    def load(self, rid: str) -> dict | None:
        if not re.match(r"^[0-9]{8}-[0-9]{6}-[0-9a-f]{4}$", rid or ""):
            return None
        p = self.state / "requests" / f"{rid}.json"
        return json.loads(p.read_text()) if p.exists() else None

    def all(self) -> list[dict]:
        return [json.loads(p.read_text()) for p in sorted((self.state / "requests").glob("*.json"))]

    def log(self, rec: dict):
        entry = {"time": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        entry.update({k: rec[k] for k in ("id", "kind", "status", "repo", "branch", "target",
                                          "number", "sha", "url", "reason") if rec.get(k)})
        with self.lock, open(self.state / "log.jsonl", "a") as f:
            f.write(json.dumps(entry) + "\n")

    def record(self, kind: str, **fields) -> dict:
        rec = {"id": self.new_id(), "kind": kind,
               "created": datetime.now(timezone.utc).isoformat(timespec="seconds"), **fields}
        return rec

    # -- rules

    def repo(self, rid) -> dict:
        if not isinstance(rid, str) or rid not in self.cfg["repos"]:
            raise Refused(f"unknown repo {rid!r}; known: {', '.join(self.cfg['repos'])}")
        return self.cfg["repos"][rid]

    def story_branch(self, name, repo: dict) -> str:
        if not isinstance(name, str) or not name or name.startswith("-"):
            raise Refused("branch must be a non-empty name")
        if git(["check-ref-format", f"refs/heads/{name}"], check=False).returncode:
            raise Refused(f"{name!r} is not a valid branch name")
        if name == repo["default_branch"] or any(fnmatch.fnmatchcase(name, p) for p in self.cfg["protected"]):
            raise Refused(f"{name} is the default or a protected branch")
        if not self.cfg["pattern"].fullmatch(name):
            raise Refused(f"{name} does not match the story-branch pattern {self.cfg['pattern'].pattern}")
        return name

    @staticmethod
    def text(value, field: str, limit: int, required: bool = True) -> str:
        if value is None and not required:
            return ""
        if not isinstance(value, str) or (required and not value.strip()):
            raise Refused(f"{field} must be non-empty text")
        if len(value) > limit:
            raise Refused(f"{field} is longer than {limit} characters")
        return value

    # -- mirror

    def mirror(self, repo: dict) -> Path:
        m = self.state / "mirrors" / f"{repo['id']}.git"
        if not (m / "HEAD").exists():
            git(["init", "-q", "--bare", "--template=", str(m)])
        git(["config", "remote.origin.url", repo["url"]], cwd=m)
        git(["fetch", "-q", "--prune", "origin", "+refs/heads/*:refs/remotes/origin/*"],
            cwd=m, env=git_env(auth_pairs(repo)))
        return m

    # -- push

    def push(self, req: dict) -> dict:
        repo = self.repo(req.get("repo"))
        branch = self.story_branch(req.get("branch"), repo)
        rec = self.record("push", repo=repo["id"], branch=branch)
        with self.repo_locks[repo["id"]]:
            m = self.mirror(repo)
            remote_tip = rev(m, f"refs/remotes/origin/{branch}")
            default_tip = rev(m, f"refs/remotes/origin/{repo['default_branch']}")
            new = self.import_branch(repo, branch, m, rec["id"], [s for s in (remote_tip, default_tip) if s])
            if new == remote_tip:
                return {**rec, "status": "up-to-date", "sha": new}
            if remote_tip and git(["merge-base", "--is-ancestor", remote_tip, new], cwd=m,
                                  check=False).returncode:
                raise Refused(f"{branch} is not a fast-forward of the remote branch; history on the "
                              "forge is never rewritten from the sandbox")
            r = git(["push", "--porcelain", "--no-follow-tags", "origin", f"{new}:refs/heads/{branch}"],
                    cwd=m, env=git_env(auth_pairs(repo)), check=False)
            git(["update-ref", "-d", f"refs/incoming/{rec['id']}"], cwd=m, check=False)
            if r.returncode:
                raise Failed(f"push rejected by the forge: {scrub((r.stderr or r.stdout).strip())[:600]}")
        return {**rec, "status": "pushed", "sha": new}

    def import_branch(self, repo, branch, m: Path, rid: str, excludes: list[str]) -> str:
        """Copy the branch out of the sandbox as a bundle and fetch it into the mirror."""
        t = self.transport
        t.ensure_up()
        ref = f"refs/heads/{branch}"
        r = t.git(repo, ["rev-parse", "--verify", "--quiet", ref + "^{commit}"])
        vm_tip = last_sha(r.stdout) if r.returncode == 0 else None
        if not vm_tip:
            raise Refused(f"branch {branch} not found in {repo['vm_path']} in the sandbox")
        if vm_tip in excludes:
            return vm_tip  # nothing new: the mirror already has it
        have = [s for s in excludes if t.git(repo, ["cat-file", "-e", s + "^{commit}"]).returncode == 0]
        with tempfile.TemporaryDirectory(dir=self.state / "tmp") as d:
            vm_file = t.vm_file(rid, Path(d))
            r = t.git(repo, ["bundle", "create", "-q", vm_file, ref, *[f"^{s}" for s in have]])
            if r.returncode:
                if "empty bundle" in r.stderr:
                    raise Refused(f"{branch} in the sandbox has nothing the remote lacks")
                raise Failed(f"git bundle create failed in the sandbox: {r.stderr.strip()[:300]}")
            bundle = Path(d) / f"{rid}.bundle"
            t.copy_out(vm_file, bundle)
            heads = [l.split(" ", 1)[1] for l in git(["bundle", "list-heads", str(bundle)], cwd=m)
                     .stdout.splitlines() if " " in l]
            if heads != [ref]:
                raise Refused(f"the bundle must carry exactly {ref}, it carries {heads}")
            git(["bundle", "verify", "-q", str(bundle)], cwd=m)
            git(["-c", "fetch.fsckObjects=true", "fetch", "-q", "--no-tags", str(bundle),
                 f"{ref}:refs/incoming/{rid}"], cwd=m)
        new = rev(m, f"refs/incoming/{rid}")
        if not new:
            raise Failed("the bundle imported no commit")
        return new

    # -- queued requests

    def submit_pr(self, req: dict) -> dict:
        repo = self.repo(req.get("repo"))
        branch = self.story_branch(req.get("branch"), repo)
        target = req.get("target") or repo["default_branch"]
        if not isinstance(target, str) or git(["check-ref-format", f"refs/heads/{target}"],
                                               check=False).returncode:
            raise Refused(f"{target!r} is not a valid target branch")
        title = self.text(req.get("title"), "title", MAX_TITLE)
        body = self.text(req.get("body"), "body", MAX_TEXT, required=False)
        with self.repo_locks[repo["id"]]:
            m = self.mirror(repo)
            head = rev(m, f"refs/remotes/origin/{branch}")
            base = rev(m, f"refs/remotes/origin/{target}")
        if not head:
            raise Refused(f"{branch} is not on the forge; request a push first")
        if not base:
            raise Refused(f"target branch {target} is not on the forge")
        commits = git(["log", "--format=%h %s", "--max-count=50", f"{base}..{head}"], cwd=m).stdout
        if not commits.strip():
            raise Refused(f"{branch} has no commits that {target} lacks")
        count = git(["rev-list", "--count", f"{base}..{head}"], cwd=m).stdout.strip()
        stat = git(["diff", "--shortstat", f"{base}...{head}"], cwd=m).stdout.strip()
        rec = self.record("pr", repo=repo["id"], branch=branch, target=target, sha=head,
                          title=title, body=body, commits=commits.splitlines(),
                          commit_count=int(count or 0), diffstat=stat, status="queued")
        return self.enqueue(rec)

    def submit_comment(self, req: dict) -> dict:
        repo = self.repo(req.get("repo"))
        on = req.get("on")
        if on not in ("issue", "pr"):
            raise Refused("`on` is issue or pr")
        number = req.get("number")
        if not isinstance(number, int) or isinstance(number, bool) or number <= 0:
            raise Refused("number must be a positive integer")
        body = self.text(req.get("body"), "body", MAX_TEXT)
        rec = self.record("comment", repo=repo["id"], on=on, number=number, body=body, status="queued")
        return self.enqueue(rec)

    def enqueue(self, rec: dict) -> dict:
        self.save(rec)
        self.log(rec)
        notify(self.cfg["enclave"], f"{rec['kind'].upper()} request waiting ({rec['repo']})")
        return rec

    def decide(self, rid: str, approve: bool, reason: str = "") -> dict:
        with self.lock:
            rec = self.load(rid)
            if not rec:
                raise Refused(f"no request {rid}")
            if rec.get("status") != "queued":
                raise Refused(f"request {rid} is {rec.get('status')}, not queued")
            rec["status"] = "approving" if approve else "rejected"
            rec["decided"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
            if reason:
                rec["reason"] = reason
            self.save(rec)
        if approve:
            try:
                rec["url"] = self.publish(rec)
                rec["status"] = "done"
            except (Failed, Refused) as e:
                rec["status"], rec["reason"] = "failed", str(e)
            self.save(rec)
        self.log(rec)
        return rec

    def publish(self, rec: dict) -> str:
        repo = self.repo(rec["repo"])
        if repo["forge"] == "github":
            p = f"/repos/{repo['project']}"
            if rec["kind"] == "pr":
                out = self.api(repo, "POST", f"{p}/pulls", {"title": rec["title"], "body": rec["body"],
                               "head": rec["branch"], "base": rec["target"], "draft": True})
            else:
                out = self.api(repo, "POST", f"{p}/issues/{rec['number']}/comments", {"body": rec["body"]})
            return out.get("html_url", "")
        p = f"/projects/{urllib.parse.quote(repo['project'], safe='')}"
        if rec["kind"] == "pr":
            title = rec["title"] if rec["title"].startswith("Draft:") else "Draft: " + rec["title"]
            out = self.api(repo, "POST", f"{p}/merge_requests", {"source_branch": rec["branch"],
                           "target_branch": rec["target"], "title": title, "description": rec["body"]})
            return out.get("web_url", "")
        kind = "issues" if rec["on"] == "issue" else "merge_requests"
        out = self.api(repo, "POST", f"{p}/{kind}/{rec['number']}/notes", {"body": rec["body"]})
        web = re.sub(r"\.git$", "", repo["url"])
        return f"{web}/-/{kind}/{rec['number']}#note_{out.get('id', '')}"

    def api(self, repo: dict, method: str, path: str, payload: dict | None = None) -> dict:
        headers = {"Content-Type": "application/json", "User-Agent": "project-enclave-broker"}
        if repo["forge"] == "github":
            headers.update({"Authorization": f"Bearer {token_for(repo)}",
                            "Accept": "application/vnd.github+json"})
        else:
            headers.update({"PRIVATE-TOKEN": token_for(repo), "Accept": "application/json"})
        data = json.dumps(payload).encode() if payload is not None else None
        req = urllib.request.Request(repo["api"] + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30, context=ssl_context()) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            raise Failed(f"{repo['forge']} answered {e.code}: {e.read()[:300].decode(errors='replace')}")
        except urllib.error.URLError as e:
            raise Failed(f"{repo['forge']} not reachable: {e.reason}")


_SSL: ssl.SSLContext | None = None


def ssl_context() -> ssl.SSLContext:
    """python.org builds ship without CA certificates; fall back to the ones macOS trusts
    (including CAs an admin installed in the System keychain, as corporate forges often need)."""
    global _SSL
    if _SSL is None:
        ctx = ssl.create_default_context()
        if not ctx.cert_store_stats().get("x509_ca"):
            if os.path.exists("/etc/ssl/cert.pem"):
                ctx.load_verify_locations(cafile="/etc/ssl/cert.pem")
            pem = subprocess.run(["security", "find-certificate", "-a", "-p",
                                  "/System/Library/Keychains/SystemRootCertificates.keychain",
                                  "/Library/Keychains/System.keychain"], capture_output=True, text=True).stdout
            if "BEGIN CERTIFICATE" in pem:
                ctx.load_verify_locations(cadata=pem)
        _SSL = ctx
    return _SSL


def notify(enclave: str, message: str):
    if os.environ.get("ENCLAVE_BROKER_NO_NOTIFY") or sys.platform != "darwin":
        return
    # Text travels as argv, never inside the AppleScript source; and it is ours, not the agent's.
    subprocess.Popen(["osascript", "-e", "on run argv", "-e",
                      "display notification (item 1 of argv) with title (item 2 of argv) sound name \"Glass\"",
                      "-e", "end run", message, f"project-enclave: {enclave}"],
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


# ---------------------------------------------------------------- request API (the sandbox's side)

PUBLIC = ("id", "kind", "status", "repo", "branch", "target", "on", "number", "sha", "url", "reason")


def public(rec: dict) -> dict:
    return {k: rec[k] for k in PUBLIC if rec.get(k) not in (None, "")}


def request_handler(broker: Broker):
    class H(BaseHTTPRequestHandler):
        server_version = "project-enclave-broker"

        def log_message(self, fmt, *args):
            pass

        def reply(self, code: int, obj: dict):
            data = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == "/v1/health":
                return self.reply(200, {"enclave": broker.cfg["enclave"], "repos": list(broker.cfg["repos"])})
            m = re.fullmatch(r"/v1/requests/([0-9a-f-]+)", self.path)
            rec = broker.load(m.group(1)) if m else None
            return self.reply(200, public(rec)) if rec else self.reply(404, {"error": "not found"})

        def do_POST(self):
            routes = {"/v1/push": broker.push, "/v1/pr": broker.submit_pr, "/v1/comment": broker.submit_comment}
            fn = routes.get(self.path)
            if not fn:
                return self.reply(404, {"error": "not found"})
            n = int(self.headers.get("Content-Length") or 0)
            if n > MAX_REQUEST:
                return self.reply(413, {"error": "request too large"})
            try:
                req = json.loads(self.rfile.read(n) or b"null")
                if not isinstance(req, dict):
                    raise ValueError
            except ValueError:
                return self.reply(400, {"error": "body must be a JSON object"})
            kind = self.path.rsplit("/", 1)[1]
            try:
                rec = fn(req)
                if kind == "push":
                    broker.save(rec)
                    broker.log(rec)
                return self.reply(200, public(rec))
            except (Refused, Failed) as e:
                status = "refused" if isinstance(e, Refused) else "failed"
                rec = broker.record(kind, status=status, reason=str(e),
                                    **{k: req[k] for k in ("repo", "branch") if isinstance(req.get(k), str)})
                broker.save(rec)
                broker.log(rec)
                return self.reply(422 if status == "refused" else 502, public(rec))

        do_PUT = do_PATCH = do_DELETE = lambda self: self.reply(405, {"error": "method not allowed"})

    return H


# ---------------------------------------------------------------- approval API (the Mac's side only)

def socket_path(state: Path) -> Path:
    p = state / "approve.sock"
    if len(str(p)) > 100:
        sys.exit(f"socket path too long for macOS ({len(str(p))} chars): {p}; use a shorter --state-dir")
    return p


def approval_server(broker: Broker) -> socketserver.ThreadingUnixStreamServer:
    class H(socketserver.StreamRequestHandler):
        def handle(self):
            try:
                msg = json.loads(self.rfile.readline(MAX_REQUEST))
                op = msg.get("op")
                if op == "list":
                    out = {"requests": [r for r in broker.all()
                                        if msg.get("all") or r.get("status") == "queued"]}
                elif op == "show":
                    out = {"request": broker.load(msg.get("id", ""))}
                elif op in ("approve", "reject"):
                    out = {"request": broker.decide(msg.get("id", ""), op == "approve", msg.get("reason", ""))}
                else:
                    out = {"error": f"unknown op {op!r}"}
            except (Refused, Failed, ValueError, AttributeError) as e:
                out = {"error": str(e)}
            self.wfile.write((json.dumps(out) + "\n").encode())

    p = socket_path(broker.state)
    if p.exists():
        p.unlink()
    old = os.umask(0o177)
    try:
        srv = socketserver.ThreadingUnixStreamServer(str(p), H)
    finally:
        os.umask(old)
    os.chmod(p, 0o600)
    return srv


class BrokerDown(Exception):
    pass


def call(state: Path, msg: dict) -> dict:
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        s.connect(str(socket_path(state)))
    except OSError:
        s.close()
        raise BrokerDown(f"the broker is not running (no answer on {socket_path(state)})")
    with s:
        s.sendall((json.dumps(msg) + "\n").encode())
        buf = b""
        while not buf.endswith(b"\n"):
            chunk = s.recv(65536)
            if not chunk:
                break
            buf += chunk
    out = json.loads(buf)
    if "error" in out:
        sys.exit(out["error"])
    return out


# ---------------------------------------------------------------- showing agent text safely

def inert(text: str) -> str:
    """Control characters (ANSI escapes, bidi overrides, bells) shown as escapes, never obeyed."""
    out = []
    for ch in text:
        if ch in "\n\t" or unicodedata.category(ch)[0] != "C":
            out.append(ch)
        else:
            out.append(f"\\x{ord(ch):02x}" if ord(ch) < 0x100 else f"\\u{ord(ch):04x}")
    return "".join(out)


def quoted(text: str, max_lines: int | None = None) -> str:
    lines = inert(text).splitlines() or [""]
    more = ""
    if max_lines and len(lines) > max_lines:
        more = f"\n      ({len(lines) - max_lines} more lines: show the request to read all)"
        lines = lines[:max_lines]
    return "\n".join("      │ " + l for l in lines) + more


def render(rec: dict, max_lines: int | None = None) -> str:
    head = f"{rec['id']}  {rec['kind'].upper():8} {rec.get('status', '')}"
    if rec["kind"] == "pr":
        lines = [head, f"   repo {rec['repo']}   {rec['branch']} → {rec['target']}   at {rec['sha'][:12]}",
                 f"   {rec.get('commit_count', len(rec['commits']))} commits, {rec.get('diffstat') or 'no diff'}",
                 "   commits (agent-written):", quoted("\n".join(rec["commits"]), max_lines),
                 "   title (agent-written):", quoted(rec["title"]),
                 "   body (agent-written):", quoted(rec["body"], max_lines)]
    elif rec["kind"] == "comment":
        lines = [head, f"   repo {rec['repo']}   on {rec['on']} #{rec['number']}",
                 "   body (agent-written):", quoted(rec["body"], max_lines)]
    else:
        lines = [head, f"   repo {rec.get('repo', '?')}   branch {inert(rec.get('branch', '?'))}"]
    for k in ("url", "reason"):
        if rec.get(k):
            lines.append(f"   {k}: {inert(rec[k])}")
    return "\n".join(lines)


def wait_for_broker(state: Path):
    said = False
    while True:
        try:
            return call(state, {"op": "list"})["requests"]
        except BrokerDown:
            if not said:
                print("waiting for the broker (start it with `enclave.py broker`)…", flush=True)
                said = True
            time.sleep(1)


def interactive_queue(state: Path, enclave: str):
    shown = None
    while True:
        queued = wait_for_broker(state)
        key = [r["id"] for r in queued]
        if key != shown:
            shown = key
            sys.stdout.write("\033[2J\033[H")
            print(f"project-enclave approvals: {enclave}   ({len(queued)} waiting)\n")
            for i, r in enumerate(queued, 1):
                print(f"[{i}] " + render(r, max_lines=30) + "\n")
            print("a N approve · r N reject [reason] · s N show all · Enter refresh · q quit")
            print("> ", end="", flush=True)
        ready, _, _ = select.select([sys.stdin], [], [], 2)
        if not ready:
            continue
        line = sys.stdin.readline()
        if not line or line.strip() == "q":
            return
        parts = line.split(maxsplit=2)
        shown = None
        if len(parts) >= 2 and parts[0] in ("a", "r", "s") and parts[1].isdigit() \
                and 1 <= int(parts[1]) <= len(queued):
            rid = queued[int(parts[1]) - 1]["id"]
            if parts[0] == "s":
                print(render(call(state, {"op": "show", "id": rid})["request"]))
                input("\nEnter to go back ")
                continue
            msg = {"op": "approve" if parts[0] == "a" else "reject", "id": rid}
            if parts[0] == "r" and len(parts) == 3:
                msg["reason"] = parts[2].strip()
            out = call(state, msg)["request"]
            print(render(out))
            input("\nEnter to go back ")


# ---------------------------------------------------------------- check

def check(cfg: dict, broker: Broker) -> int:
    bad = 0
    for repo in cfg["repos"].values():
        try:
            token_for(repo)
            print(f"ok    {repo['id']}: write token found")
            r = git(["ls-remote", "--heads", repo["url"], repo["default_branch"]],
                    env=git_env(auth_pairs(repo)), check=False)
            if r.returncode:
                raise Failed(f"git ls-remote failed: {scrub(r.stderr.strip())[:300]}")
            print(f"ok    {repo['id']}: git reaches {repo['url']}")
            p = (f"/repos/{repo['project']}" if repo["forge"] == "github"
                 else f"/projects/{urllib.parse.quote(repo['project'], safe='')}")
            broker.api(repo, "GET", p)
            print(f"ok    {repo['id']}: {repo['forge']} API sees {repo['project']}")
        except Failed as e:
            bad += 1
            print(f"FAIL  {repo['id']}: {e}")
    if cfg["transport"] == "sbx":
        try:
            broker.transport.ensure_up()
            print(f"ok    sandbox {cfg['sandbox']} answers")
        except Failed as e:
            bad += 1
            print(f"FAIL  {e}")
    return 1 if bad else 0


# ---------------------------------------------------------------- main

def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("command", choices=["serve", "queue", "list", "show", "approve", "reject", "check"])
    ap.add_argument("id", nargs="?")
    ap.add_argument("--config", required=True)
    ap.add_argument("--state-dir")
    ap.add_argument("--reason", default="")
    ap.add_argument("--all", action="store_true")
    a = ap.parse_args(argv)
    cfg = load_config(a.config)
    state = state_dir(cfg, a.state_dir)
    try:
        return run_command(a, cfg, state)
    except BrokerDown as e:
        sys.exit(str(e))


def run_command(a, cfg: dict, state: Path) -> int:

    if a.command == "serve":
        broker = Broker(cfg, state)
        approvals = approval_server(broker)
        threading.Thread(target=approvals.serve_forever, daemon=True).start()
        http = ThreadingHTTPServer(("127.0.0.1", cfg["port"]), request_handler(broker))
        print(f"broker for {cfg['enclave']}: requests on 127.0.0.1:{cfg['port']}, "
              f"approvals on {socket_path(state)}, log {state / 'log.jsonl'}", flush=True)
        signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
        try:
            http.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            socket_path(state).unlink(missing_ok=True)
        return 0
    if a.command == "check":
        return check(cfg, Broker(cfg, state))
    if a.command == "queue":
        while True:
            try:
                interactive_queue(state, cfg["enclave"])
                return 0
            except BrokerDown:
                continue  # the broker went away mid-decision; wait for it again
    if a.command == "list":
        for r in call(state, {"op": "list", "all": a.all})["requests"]:
            print(render(r, max_lines=10) + "\n")
        return 0
    if not a.id:
        sys.exit(f"{a.command} needs a request ID")
    if a.command == "show":
        rec = call(state, {"op": "show", "id": a.id})["request"]
        if not rec:
            sys.exit(f"no request {a.id}")
        print(render(rec))
        return 0
    rec = call(state, {"op": a.command, "id": a.id, "reason": a.reason})["request"]
    print(render(rec))
    return 0 if rec["status"] in ("done", "rejected") else 1


if __name__ == "__main__":
    sys.exit(main())
