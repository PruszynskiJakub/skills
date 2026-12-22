#!/usr/bin/env python3
"""The judge's only way out when it runs as a Docker container (inside an enclave or another sbx sandbox).

The judge container sits on an internal Docker network with no route anywhere; this proxy is on that network and
on the normal one. It lets through:
  - the lab's app: plain HTTP or CONNECT to host.docker.internal:<port> for each --lab-port, straight to the app;
  - Claude's API: CONNECT to the --allow host patterns, chained through the sandbox's own proxy (--upstream),
    which swaps the placeholder login for the real one.
Everything else gets a 403. That matters: the sandbox's proxy also injects the project's read tokens, so a judge
that could reach it directly could fetch the code it must never see.

    egress-filter.py --listen 0.0.0.0:3128 --upstream http://gateway.docker.internal:3128 \
                     --lab-port 5273 [--lab-port 3100] [--allow 'api.anthropic.com,*.anthropic.com']
"""
import argparse
import fnmatch
import select
import socket
import socketserver
import sys
import urllib.parse

DEFAULT_ALLOW = "api.anthropic.com,*.anthropic.com,claude.ai,*.claude.ai,claude.com,*.claude.com"
LAB_HOST = "host.docker.internal"


def args():
    ap = argparse.ArgumentParser()
    ap.add_argument("--listen", default="0.0.0.0:3128")
    ap.add_argument("--upstream", required=True)
    ap.add_argument("--lab-port", type=int, action="append", default=[])
    ap.add_argument("--allow", default=DEFAULT_ALLOW)
    return ap.parse_args()


A = args()
ALLOW = [p.strip() for p in A.allow.split(",") if p.strip()]
UP = urllib.parse.urlsplit(A.upstream)


def log(msg):
    print(msg, file=sys.stderr, flush=True)


class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        try:
            line = self.rfile.readline(65536).decode("latin-1")
            method, target, _ = line.split(" ", 2)
        except ValueError:
            return
        headers = []
        while True:
            h = self.rfile.readline(65536)
            if h in (b"\r\n", b"\n", b""):
                break
            headers.append(h)

        if method == "CONNECT":
            host, _, port = target.rpartition(":")
            port = int(port or 443)
            if host == LAB_HOST and port in A.lab_port:
                up = socket.create_connection((LAB_HOST, port), timeout=10)
            elif port == 443 and any(fnmatch.fnmatch(host, p) for p in ALLOW):
                up = self.via_upstream(host, port)
            else:
                return self.deny(target)
            if up is None:
                return self.deny(target, 502)
            self.wfile.write(b"HTTP/1.1 200 Connection established\r\n\r\n")
            return self.pipe(up)

        u = urllib.parse.urlsplit(target)  # plain HTTP: only the lab's app
        port = u.port or 80
        if u.hostname != LAB_HOST or port not in A.lab_port:
            return self.deny(f"{u.hostname}:{port}")
        up = socket.create_connection((LAB_HOST, port), timeout=10)
        path = u.path or "/"
        if u.query:
            path += "?" + u.query
        up.sendall(f"{method} {path} HTTP/1.1\r\n".encode("latin-1") + b"".join(
            h for h in headers if not h.lower().startswith((b"proxy-", b"connection:"))) + b"Connection: close\r\n\r\n")
        self.pipe(up)

    def via_upstream(self, host, port):
        s = socket.create_connection((UP.hostname, UP.port or 3128), timeout=10)
        s.sendall(f"CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n".encode())
        resp = b""
        while b"\r\n\r\n" not in resp:
            chunk = s.recv(4096)
            if not chunk:
                return None
            resp += chunk
        status = resp.split(b"\r\n", 1)[0]
        if b" 200 " not in status:
            log(f"upstream refused {host}:{port}: {status!r}")
            return None
        return s

    def deny(self, what, code=403):
        log(f"denied {what}")
        body = f"egress filter: {what} is not allowed for the judge\n".encode()
        self.wfile.write(f"HTTP/1.1 {code} Forbidden\r\nContent-Length: {len(body)}\r\nConnection: close\r\n\r\n"
                         .encode() + body)

    def pipe(self, up):
        a = self.connection
        try:
            while True:
                r, _, _ = select.select([a, up], [], [], 300)
                if not r:
                    return
                for s in r:
                    data = s.recv(65536)
                    if not data:
                        return
                    (up if s is a else a).sendall(data)
        except OSError:
            return
        finally:
            up.close()


class Server(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True


host, _, port = A.listen.rpartition(":")
log(f"egress filter on {A.listen}: lab ports {A.lab_port}, upstream {A.upstream} for {', '.join(ALLOW)}")
Server((host, int(port)), Handler).serve_forever()
