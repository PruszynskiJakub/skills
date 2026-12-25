#!/usr/bin/env bash
# The enclave's toolchain. Runs once as root in a throwaway sandbox started from sbx's agent image;
# the result is saved as the enclave's template. Changing this file changes the template's tag, and
# `enclave.py up` then says the sandbox needs recreating.
#
# sbx's image is Debian with git, gh, curl, Python 3 and Docker. Hosts it may reach are sbx's global
# defaults (Debian, npm, PyPI, Maven Central, GitHub, GitLab.com, NodeSource, Docker Hub, …) plus
# [image] allow (just.systems, Adoptium and java.net are not defaults).
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

apt-get update -qq
apt-get install -y -qq --no-install-recommends ca-certificates curl unzip jq >/dev/null

# --- task runner
curl -fsSL https://just.systems/install.sh | bash -s -- --to /usr/local/bin

# --- herdr, for agents in panes inside the sandbox (`enclave.py herdr`); pin the Mac's version
HERDR=0.9.5; curl -fsSL -o /usr/local/bin/herdr "https://github.com/herdrdev/herdr/releases/download/v${HERDR}/herdr-linux-$(uname -m)" && chmod 0755 /usr/local/bin/herdr

# --- forge CLIs (gh is already there)
# glab: https://gitlab.com/gitlab-org/cli/-/releases
# GLAB=1.51.0; curl -fsSL -o /tmp/glab.deb "https://gitlab.com/gitlab-org/cli/-/releases/v${GLAB}/downloads/glab_${GLAB}_linux_$(dpkg --print-architecture).deb" && apt-get install -y -qq /tmp/glab.deb

# --- runtimes the project's repos need (examples)
# Node + pnpm:   curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y -qq nodejs && npm i -g pnpm@9
# Java + Maven:  apt-get install -y -qq openjdk-21-jdk-headless maven

# --- the agent: sbx's claude image already has it; check
command -v claude >/dev/null || echo "note: no claude binary in this image"

apt-get clean && rm -rf /var/lib/apt/lists/*
