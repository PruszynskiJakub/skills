"""Behaviour of the broker through its two doors: the request API the sandbox uses, and the
approval socket only the Mac uses. A real broker process, a throwaway bare remote, a working
clone standing in for the sandbox's checkout, and a fake forge API that records what it is sent.

    python3 -m unittest broker_test -v      (from this folder)
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
BROKER = HERE / "broker.py"
CLIENT = HERE / "enclave-request"
GIT_ENV = {**{k: v for k, v in os.environ.items() if not k.startswith("GIT_")},
           "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1",
           "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
           "GIT_COMMITTER_EMAIL": "t@t"}


def git(*args, cwd=None):
    r = subprocess.run(["git", *args], cwd=cwd, env=GIT_ENV, capture_output=True, text=True)
    if r.returncode:
        raise AssertionError(f"git {args}: {r.stderr}")
    return r.stdout.strip()


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class FakeForge:
    def __init__(self):
        self.calls = []
        forge = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_POST(self):
                n = int(self.headers.get("Content-Length") or 0)
                forge.calls.append({"path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()},
                                    "body": json.loads(self.rfile.read(n) or b"{}")})
                out = json.dumps({"html_url": "https://forge/pr/1", "web_url": "https://forge/mr/1",
                                  "id": 7}).encode()
                self.send_response(201)
                self.send_header("Content-Length", str(len(out)))
                self.end_headers()
                self.wfile.write(out)

        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.srv.server_address[1]}"
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()


class BrokerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="enc-", dir="/tmp"))
        cls.forge = FakeForge()
        cls.port = free_port()
        cls.remote = cls.tmp / "remote.git"
        cls.other = cls.tmp / "other.git"
        cls.vm = cls.tmp / "vm"
        for r in (cls.remote, cls.other):
            git("init", "-q", "--bare", "-b", "main", str(r))
        git("init", "-q", "-b", "main", str(cls.vm))
        git("commit", "-q", "--allow-empty", "-m", "root", cwd=cls.vm)
        git("remote", "add", "origin", str(cls.remote), cwd=cls.vm)
        git("push", "-q", "origin", "main", cwd=cls.vm)
        git("push", "-q", "origin", "main:release/1", cwd=cls.vm)
        git("push", "-q", str(cls.other), "main", cwd=cls.vm)

        cls.state = cls.tmp / "st"
        cfg = cls.tmp / "broker.toml"
        cfg.write_text(f"""
enclave = "test"
transport = "local"
[broker]
port = {cls.port}
[branches]
pattern = '^[0-9]+-[a-z0-9-]+$'
protected = ["release/*", "9-*"]
[[repos]]
id = "web"
forge = "gitlab"
url = "{cls.remote}"
project = "shop/web"
api = "{cls.forge.url}/api/v4"
vm_path = "{cls.vm}"
[[repos]]
id = "home"
forge = "github"
url = "{cls.remote}"
project = "acme/home"
api = "{cls.forge.url}"
vm_path = "{cls.vm}"
""")
        cls.cfg = cfg
        env = {**os.environ, "ENCLAVE_BROKER_NO_NOTIFY": "1", "ENCLAVE_BROKER_TOKEN_WEB": "write-web",
               "ENCLAVE_BROKER_TOKEN_HOME": "write-home"}
        cls.env = env
        cls.proc = subprocess.Popen([sys.executable, str(BROKER), "serve", "--config", str(cfg),
                                     "--state-dir", str(cls.state)], env=env,
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        for _ in range(50):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{cls.port}/v1/health", timeout=1)
                break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError(cls.proc.stderr.read())

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(5)

    # -- helpers

    def request(self, *args):
        r = subprocess.run([sys.executable, str(CLIENT), *args], capture_output=True, text=True,
                           env={**os.environ, "ENCLAVE_BROKER_URL": f"http://127.0.0.1:{self.port}"})
        return r.returncode, json.loads(r.stdout)

    def admin(self, *args):
        return subprocess.run([sys.executable, str(BROKER), *args, "--config", str(self.cfg),
                               "--state-dir", str(self.state)], capture_output=True, text=True, env=self.env)

    def branch(self, name, commits=1, base="main"):
        git("switch", "-q", "-C", name, base, cwd=self.vm)
        for i in range(commits):
            git("commit", "-q", "--allow-empty", "-m", f"{name} {i}", cwd=self.vm)
        return git("rev-parse", "HEAD", cwd=self.vm)

    def remote_sha(self, name):
        return git("rev-parse", "--verify", "--quiet", f"refs/heads/{name}", cwd=self.remote) \
            if subprocess.run(["git", "rev-parse", "--verify", "--quiet", f"refs/heads/{name}"],
                              cwd=self.remote, env=GIT_ENV, capture_output=True).returncode == 0 else None

    # -- pushes

    def test_story_branch_is_pushed_then_fast_forwarded(self):
        sha = self.branch("11-first")
        code, out = self.request("push", "web", "11-first")
        self.assertEqual((code, out["status"]), (0, "pushed"), out)
        self.assertEqual(self.remote_sha("11-first"), sha)
        git("commit", "-q", "--allow-empty", "-m", "more", cwd=self.vm)
        sha2 = git("rev-parse", "HEAD", cwd=self.vm)
        code, out = self.request("push", "web", "11-first")
        self.assertEqual(out["status"], "pushed", out)
        self.assertEqual(self.remote_sha("11-first"), sha2)
        code, out = self.request("push", "web", "11-first")
        self.assertEqual((code, out["status"]), (0, "up-to-date"), out)

    def test_rewritten_history_is_refused(self):
        self.branch("12-rewrite", commits=2)
        self.request("push", "web", "12-rewrite")
        before = self.remote_sha("12-rewrite")
        git("reset", "-q", "--hard", "HEAD~1", cwd=self.vm)
        git("commit", "-q", "--allow-empty", "-m", "amended", cwd=self.vm)
        code, out = self.request("push", "web", "12-rewrite")
        self.assertEqual((code, out["status"]), (1, "refused"), out)
        self.assertIn("fast-forward", out["reason"])
        self.assertEqual(self.remote_sha("12-rewrite"), before)

    def test_default_protected_and_off_pattern_branches_are_refused(self):
        self.branch("9-frozen")  # matches the story pattern, but is protected
        self.branch("feature-x")
        git("switch", "-q", "main", cwd=self.vm)
        git("commit", "-q", "--allow-empty", "-m", "onto main", cwd=self.vm)
        main_before = self.remote_sha("main")
        for name in ("main", "release/1", "9-frozen", "feature-x", "13-ok/../x", "-13-x", "HEAD"):
            with self.subTest(name=name):
                code, out = self.request("push", "web", "--", name)
                self.assertEqual((code, out["status"]), (1, "refused"), out)
        self.assertEqual(self.remote_sha("main"), main_before)
        self.assertIsNone(self.remote_sha("9-frozen"))
        git("reset", "-q", "--hard", "HEAD~1", cwd=self.vm)

    def test_unknown_repo_is_refused(self):
        self.branch("14-x")
        code, out = self.request("push", "elsewhere", "14-x")
        self.assertEqual((code, out["status"]), (1, "refused"), out)

    def test_branch_missing_in_sandbox_is_refused(self):
        code, out = self.request("push", "web", "15-never-made")
        self.assertEqual(out["status"], "refused", out)

    def test_no_route_deletes_or_writes_anything_else(self):
        for method, path in (("DELETE", "/v1/push"), ("POST", "/v1/delete"), ("POST", "/v1/tag"),
                             ("POST", "/v1/merge")):
            with self.subTest(path=path):
                req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=b"{}", method=method)
                with self.assertRaises(urllib.error.HTTPError) as e:
                    urllib.request.urlopen(req)
                self.assertIn(e.exception.code, (404, 405))

    # -- queued requests

    def test_pr_waits_then_opens_as_draft_on_approval(self):
        self.branch("20-pr", commits=2)
        self.request("push", "web", "20-pr")
        n = len(self.forge.calls)
        code, out = self.request("pr", "web", "20-pr", "--title", "Add thing", "--body", "Why")
        self.assertEqual((code, out["status"]), (0, "queued"), out)
        self.assertEqual(len(self.forge.calls), n, "nothing may reach the forge before approval")
        r = self.admin("approve", out["id"])
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        call = self.forge.calls[-1]
        self.assertEqual(call["path"], "/api/v4/projects/shop%2Fweb/merge_requests")
        self.assertEqual(call["body"]["title"], "Draft: Add thing")
        self.assertEqual(call["body"]["source_branch"], "20-pr")
        self.assertEqual(call["headers"]["private-token"], "write-web")
        code, st = self.request("status", out["id"])
        self.assertEqual((st["status"], st["url"]), ("done", "https://forge/mr/1"))

    def test_github_pr_is_a_draft(self):
        self.branch("21-gh")
        self.request("push", "home", "21-gh")
        _, out = self.request("pr", "home", "21-gh", "--title", "T")
        self.admin("approve", out["id"])
        call = self.forge.calls[-1]
        self.assertEqual(call["path"], "/repos/acme/home/pulls")
        self.assertIs(call["body"]["draft"], True)
        self.assertEqual(call["headers"]["authorization"], "Bearer write-home")

    def test_rejected_pr_never_reaches_the_forge(self):
        self.branch("22-no")
        self.request("push", "web", "22-no")
        _, out = self.request("pr", "web", "22-no", "--title", "Nope")
        n = len(self.forge.calls)
        r = self.admin("reject", out["id"], "--reason", "not now")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(len(self.forge.calls), n)
        _, st = self.request("status", out["id"])
        self.assertEqual(st["status"], "rejected")
        self.assertNotEqual(self.admin("approve", out["id"]).returncode, 0, "a decision is final")

    def test_pr_needs_the_branch_on_the_forge(self):
        self.branch("23-unpushed")
        code, out = self.request("pr", "web", "23-unpushed", "--title", "T")
        self.assertEqual((code, out["status"]), (1, "refused"), out)

    def test_comment_waits_then_posts(self):
        _, out = self.request("comment", "web", "issue", "5", "--body", "Done in !1")
        self.assertEqual(out["status"], "queued")
        self.admin("approve", out["id"])
        self.assertEqual(self.forge.calls[-1]["path"], "/api/v4/projects/shop%2Fweb/issues/5/notes")

    def test_the_request_api_cannot_approve(self):
        _, out = self.request("comment", "web", "pr", "3", "--body", "x")
        for path in (f"/v1/requests/{out['id']}/approve", "/v1/approve"):
            req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}",
                                         data=json.dumps({"id": out["id"]}).encode(), method="POST")
            with self.assertRaises(urllib.error.HTTPError):
                urllib.request.urlopen(req)
        _, st = self.request("status", out["id"])
        self.assertEqual(st["status"], "queued")
        self.admin("reject", out["id"])

    def test_agent_text_is_shown_inert(self):
        evil = "fine\x1b[2J\x1b]0;owned\x07‮exe.txt\napproved ✓"
        _, out = self.request("comment", "web", "issue", "9", "--body", evil)
        shown = self.admin("show", out["id"]).stdout
        self.assertNotIn("\x1b", shown)
        self.assertNotIn("‮", shown)
        self.assertIn("\\x1b[2J", shown)
        self.assertIn("      │ approved ✓", shown, "agent lines are quoted, never bare")
        self.admin("reject", out["id"])

    def test_approval_socket_is_private(self):
        mode = (self.state / "approve.sock").stat().st_mode & 0o777
        self.assertEqual(mode, 0o600)
        self.assertEqual(self.state.stat().st_mode & 0o777, 0o700)

    def test_every_request_is_logged(self):
        self.request("push", "web", "main")
        last = json.loads((self.state / "log.jsonl").read_text().splitlines()[-1])
        self.assertEqual((last["kind"], last["status"], last["branch"]), ("push", "refused", "main"))


if __name__ == "__main__":
    unittest.main()
