---
name: project-enclave
description: Sets up, updates, checks or removes a locked-down sbx sandbox for one client or project, where agents can read everything but push, open PRs and comment only through an approval broker on the Mac. Not for a UI test lab; use ui-lab-setup.
---

# Project enclave

Agents running on the Mac as the user hold every token, every client's checkout and every connector. An enclave moves one client's or project's work into its own long-lived sbx VM that holds **no write credential**: read tokens are injected by the sbx proxy and can't be read inside, and every write goes through a broker on the Mac that pushes story branches after checking them and queues PRs/MRs and comments for the user's approval.

The machinery is built and tested: `assets/enclave/` holds the driver (`enclave.py`), the broker (`broker.py`), the in-sandbox client (`enclave-request`), a `just` module, a teammate README and example `enclave.toml` / `image.sh`. Your job is the per-project part: the facts, the config, the image, and proving the fences.

Invoking this skill authorises writing an `enclave/` folder (and a `mod` line in the root justfile) in the project's home repo, building one sbx template, and creating or updating the enclave's sandbox with its sandbox-scoped secrets, network rules and ports. It does not authorise committing or pushing the home repo, `down` (it destroys unpushed work in the sandbox), recreating a sandbox, or changing sbx's global policy or global secrets: ask for each.

## 1. Check the Mac

`sbx` signed in (`sbx diagnose`), Python 3.11+ as `python3` (macOS's own is 3.9), `git`; `just` and `herdr` optional. Anything missing: list it with how to install, and stop.

## 2. Read the home repo before asking anything

The home repo is the one the user works from for this client (often it holds setup scripts, agent instructions, maybe submodules). Read: `justfile`/Makefile/package scripts (setup and doctor commands), `AGENTS.md`/`CLAUDE.md`, `.gitmodules`, `git remote -v` of it and of the repos it sets up, compose files and app configs (ports, databases), build files (`pom.xml`, `package.json`, `.npmrc`, `settings.xml`, `.tool-versions`) for toolchains, versions and artifact hosts, and `git branch -r` plus recent merges for the story-branch pattern and protected branches.

A credential committed in the repo (a token, an `_auth=` line, a password in a template): tell the user it needs rotating, and never carry it into the enclave.

From that, settle every field of `assets/enclave/enclave.example.toml`. Ask only what the repo can't tell, in one message, each with your guess: usually the enclave id, the git identity, which hosts are behind a VPN, and a free broker port (one per enclave, e.g. 479xx). An existing `enclave/enclave.toml` means an update: change it in place, keep its id, port and placeholders.

## 3. Write `enclave/` in the home repo

- Copy from `assets/enclave/`: `enclave.py`, `broker.py`, `enclave-request`, `enclave.just`, `README.md`. Not `broker_test.py`.
- `enclave.toml` from the example, every value from step 2. Each forge host and each artifact host gets a `[[read_tokens]]` entry with the Basic-auth `user` the tool sends (`oauth2` for GitLab, `x-access-token` for GitHub, the registry user for Nexus/Artifactory) and the `env` name the tools read.
- `image.sh` from the example: install exactly what the repo's setup/doctor needs (runtimes at the versions found, forge CLIs, task runner). A host the build needs beyond sbx's defaults goes in `[image] allow`.
- Tool configs that need a read token reference its env var, never a value: Maven `settings.xml` `${env.NEXUS_PASSWORD}`; npm and pnpm `_auth=${NEXUS_PASSWORD_BASIC}` (the driver exports `<ENV>_BASIC`, the base64 of user and placeholder, for every token with `user` and `env`). If neither the repo's setup nor its docs write them, add `[setup]` commands that do.
- If the home repo's setup clones the other repos, set their `path` to where setup puts them and make its clone lines skip an existing folder; otherwise each repo exists twice and only one copy is the broker's.
- Non-secret settings the tools need go in `[env]` (glab needs `GITLAB_HOST` for a self-hosted GitLab). Published app ports: a host port busy on the Mac gets another (`plan` flags it), and dev servers must listen on `0.0.0.0` inside.
- `mod enclave 'enclave/enclave.just'` in the root justfile if the repo uses `just`.

## 4. Preview, tokens, create

Run `python3 enclave/enclave.py plan` and show the user what it will change. It lists the Keychain items it expects: the user creates the tokens (read-only scopes for read tokens) and stores them with the printed `security add-generic-password` commands, typing them with `!` in this session or in their own terminal. Never ask for a token in chat.

On their yes, `python3 enclave/enclave.py up`. A build failure with "Blocked by" or "Approval required for <host>" means a missing `[image] allow` host. After the first create, the user scopes the agent's login to this sandbox: `sbx secret set anthropic --sandbox <id>` (a global sbx login is shared with every sandbox).

## 5. Prove the fences

Start the broker (`python3 enclave/enclave.py broker` in its own pane, or `layout`), then `python3 enclave/enclave.py check --deep`. True checks must pass and every canary must fail as intended. When a line fails, report it as a hole: fix the cause (a missing rule, a token with write scope, the VPN down) and rerun; never weaken a check or call the enclave fenced while one fails. A real push and a real draft PR through the broker, approved by the user in the queue, is the final proof on a new forge.

## 6. Hand over

The day-to-day commands (`herdr`: herdr inside the sandbox, where agents run in its panes; `layout`: that plus the broker and the approval queue in herdr on the Mac; `shell`, `queue`, `check`). Every bash in the sandbox loads the placeholders; a process sbx starts without a shell (the agent `sbx run` launches) does not, so agents start from a shell or herdr, what still needs the user (commit `enclave/`, the write tokens for the broker), and the limits below. A UI lab inside the enclave is `ui-lab-setup`'s job; its judge runs there as a filtered Docker container.

## Limits to say plainly

- sbx's global policy allows ~200 hosts for every sandbox (registries, GitHub, GitLab.com, AI APIs). The enclave adds the project's hosts and denies forge writes per sandbox; deny beats allow, but nothing narrows the global list without changing every sandbox. Code can leave through any allowed host: the guarantee is about credentials.
- GitHub GraphQL is not narrowed (reads use it); the read-only token is the fence there.

## Traps found the hard way

- **Custom secrets' `--env` never reaches the sandbox**, not even after a restart. The driver picks a fixed placeholder per token and writes it into `/etc/profile.d/project-enclave.sh` and git credential helpers; placeholders aren't secret.
- **The proxy substitutes placeholders in headers only** (Bearer, Basic after base64-decoding, any header, `user:pw@` URLs), never in bodies or query strings. But a host that echoes request headers hands the real token back: never list such a host on a read token.
- **Path rules need `--method ANY`** (`--path` alone is refused). Git push is two requests: `/**/git-receive-pack` and `/**/info/refs?service=git-receive-pack`; the driver denies both.
- **The proxy's two refusals:** "Blocked by local rule…" (a deny) and "Approval required for <host>" (not on the list); both are 403. Match the text, not the size.
- **`sbx cp` keeps the Mac's uid**, and `/tmp` is sticky: the agent user can read a copied file but not move it.
- **python.org's Python has no CA certificates**; the broker falls back to `/etc/ssl/cert.pem` and the System keychain (corporate CAs live there).
- **Maven bypasses the sbx proxy.** Its HTTP client ignores the `JAVA_TOOL_OPTIONS` proxy and connects directly; sbx lets that out but swaps no placeholder on it, so the server gets the placeholder, answers 401, and may lock the account. Name the proxy in `settings.xml`: a `<proxies>` entry for each of `https` and `http`, host `gateway.docker.internal`, port `3128`, nonProxyHosts `localhost|127.*|[::1]|gateway.docker.internal`. `mvn -X -Dorg.slf4j.simpleLogger.log.org.apache.http=debug` shows the route: `{tls}->http://gateway.docker.internal:3128->https://…` is right. curl succeeding proves nothing here: curl uses the proxy.
- **Java distrusts the proxy after image build.** The image's Java `cacerts` holds the proxy CA of the sandbox that built the image; each sandbox has its own. Hosts the proxy intercepts (the ones with secrets) then fail with `PKIX path validation failed: signature check failed`, while public hosts work, so Maven quietly falls back to Central. `enclave.py up` runs `update-ca-certificates` to rebuild it; a trust store the image builds elsewhere needs the same.
- **Maven asks anonymously first** and sends the login only after a 401. A Nexus that refuses anonymous reads counts each of those 401s as a failed login and locks the account ("429 Too many authentication attempts"), though the login itself is right. Send it up front: in each `settings.xml` server, `<configuration><httpHeaders><property><name>Authorization</name><value>Basic ${env.<ENV>_BASIC}</value></property></httpHeaders></configuration>`. Test a new artifact host with one `curl -u` before any build, and stop a build at its first 401 or 429: every attempt while locked extends the lock.
- **The VPN** is the Mac's: with it up the sandbox reaches private hosts through the proxy; with it down `check` says "VPN down?".
- **`sbx env`/`sbxenv.yaml` can't declare custom secrets, network rules or an empty MCP set**, which is why the driver calls `sbx` directly.
