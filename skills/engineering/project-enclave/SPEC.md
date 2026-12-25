# project-enclave: one locked-down sbx VM per client or project

Status: built (driver, broker, skill); first real enclave not yet created. Renamed from `client-sandbox` on
2026-12-22. Nothing in it is specific to one client.
See "Decisions made while building" at the end for where the build departs from the design below.

## Problem Statement

I work for several clients and on private projects at the same time, often in parallel terminals. They collide:
`gh` has one active account for the whole machine, so switching to the company account in one terminal switches it
under the private work running in another; git identity and SSH keys collide the same way. Every agent session also
runs as me, on my Mac: it can read every token, every client's checkout, my home folder, and every MCP connector I
have (mail, calendar, drive, time tracking). That makes me reluctant to let agents run unattended.

I want each client's work to live in its own environment, and agents in it to be free to reach the outside world
(fetch dependencies, read the forge, browse docs) but unable to do damage there. What actually protects me is that
**write credentials never enter a run**: whatever an agent does, it holds nothing that can push, merge, comment or
publish.

## Solution

A generic skill, `project-enclave`, that builds and maintains one long-lived Docker Sandboxes (`sbx`) VM per client,
plus a small broker on my Mac that is the only thing holding write credentials.

- **The VM** is the client's whole workspace: its own clones, warm build caches, Docker inside for the client's
  databases, the agent, and every tool the client's repos need. It is declared in an `sbxenv.yaml` the skill
  generates, so it can be recreated from scratch. I work inside it; nothing of my Mac is mounted into it.
- **Reads** use read-only tokens (forge API, git fetch, artifact repository) that the sbx proxy injects into
  outgoing requests, so even those are never readable inside the VM. Network is deny-by-default with a per-client
  allowlist.
- **Writes** go through the broker. Pushes to story branches it carries out on its own, after checking them;
  anything other people see (opening an MR or PR, a comment) waits for my approval. It notifies me on macOS and I
  approve in a pane of herdr running on my Mac, never from inside the VM.
- **herdr runs on my Mac.** Agent panes are shells into the VM; one pane is the broker's approval queue, out of
  the agents' reach.

The skill gathers each client's facts (by reading the client's home repo, then asking for what it cannot find),
writes the client's environment into that home repo so teammates can use it without the skill, creates the
sandbox, and proves the fences hold with smoke checks.

## User Stories

1. As a contractor with several clients, I want each client in its own VM, so that one client's work, tokens and data never meet another's.
2. As a contractor, I want my private GitHub account and a client's GitHub account to be usable at the same time in different terminals, so that switching one never breaks the other.
3. As a contractor, I want agents in a client VM to hold no write credentials at all, so that a confused or prompt-injected agent cannot push, merge, comment or publish anything on its own authority.
4. As a contractor, I want even the read-only tokens to be injected by the sbx proxy, so that an agent cannot read and carry them elsewhere.
5. As a contractor, I want agents to fetch dependencies, read the forge and browse documentation, so that sandboxing does not cripple their work.
6. As a contractor, I want the VM's network denied by default with a per-client allowlist, so that a new destination is a deliberate decision.
7. As a contractor, I want forge access narrowed by HTTP method and path where sbx allows it, so that read-only holds at the network layer as well as in the token's scopes.
8. As a contractor, I want the VM created without my skills store, my MCP servers and my global secrets, so that my mail, calendar, drive and other clients' connectors are not reachable from it.
9. As a contractor, I want the agent's model credential scoped to the client's sandbox, not saved globally, so that it is not shared with every other sandbox.
10. As a contractor, I want one long-lived VM per client with warm caches, so that builds and database start-up are fast day to day.
11. As a contractor, I want the VM declared in a file, so that I can throw it away and rebuild it identically.
12. As a contractor, I want the client's repos cloned inside the VM, not mounted from my Mac, so that nothing an agent writes (hooks, scripts, recipes) can later run on my Mac with my credentials.
13. As a contractor, I want the client's whole toolchain (build tools, runtimes, forge CLIs, task runner, agent) baked into the VM's image, so that `setup` and `doctor` pass inside it.
14. As a contractor, I want the client's databases to run inside the VM, so that the local stack works without touching my Mac's Docker.
15. As a contractor, I want the client's app ports published to my Mac, so that I can open the running app in my browser.
16. As a contractor, I want the VM to reach hosts behind the client's VPN when the VPN is connected on my Mac, so that private forges and artifact repositories work.
17. As a contractor, I want a clear failure when the VPN is down, so that I do not chase a broken build.
18. As an agent in the VM, I want to request a push of a story branch, so that my finished commits reach the client's forge.
19. As a contractor, I want the broker to push only branches that match the client's story-branch pattern, so that `main` and release branches are out of reach.
20. As a contractor, I want the broker to refuse force-pushes and branch deletions, so that pushed history is never rewritten from the VM.
21. As a contractor, I want the broker to push only to the client's own repos, so that the VM cannot publish anywhere else.
22. As a contractor, I want allowed pushes to go through without me, so that agents can work unattended up to the point of review.
23. As an agent in the VM, I want to request a draft MR or PR with a title and description, so that the change can be reviewed.
24. As a contractor, I want MR, PR and comment requests to wait for my approval, so that nothing others see is published without me.
25. As a contractor, I want a macOS notification when a request is waiting, so that I notice it even when I am not looking at herdr.
26. As a contractor, I want to approve or reject requests in a herdr pane on my Mac, so that approval fits how I already work.
27. As a contractor, I want the approval channel unreachable from inside the VM, so that an agent cannot approve its own request.
28. As a contractor, I want each waiting request to show what it would do (repo, branch, commits, diff stats, title and body), so that I approve knowingly.
29. As a contractor, I want the text an agent wrote shown to me as data, so that a request cannot instruct my tools.
30. As a contractor, I want every broker action logged per client, so that I can see what was pushed and opened on my behalf.
31. As a contractor, I want the broker's write tokens kept in the macOS Keychain, per client, so that they are not in files.
32. As a contractor, I want one broker instance per client, so that one client's write tokens never serve another's VM.
33. As a contractor, I want herdr on my Mac to open a client layout (agent panes into the VM, the approval pane), so that starting the day is one command.
34. As a contractor starting with a new client, I want the skill to read the client's home repo (setup scripts, doctor checks, agent instructions) before asking me anything, so that I only answer what the repo cannot.
35. As a contractor, I want the skill to write the client's environment into the client's home repo, so that teammates can create the same VM without my plugin.
36. As a teammate, I want to create and enter the client VM with the client repo's own recipes, so that I do not need to know sbx.
37. As a contractor, I want the skill to preview what it will change on my Mac (secrets, policies, Keychain items) before it changes it, so that nothing surprises me.
38. As a contractor, I want smoke checks that prove each fence (a write with the in-VM token fails, a push to `main` is refused, a forbidden host is denied, an MR waits), so that I trust the setup because I saw it fail closed.
39. As a contractor, I want the skill to rerun on an existing client to update tools, hosts or the broker's rules, so that the environment evolves without a rebuild by hand.
40. As a contractor, I want removing a client to delete its sandbox, its scoped secrets and its policies, and to list its Keychain items, so that nothing lingers.
41. As a contractor, I want the skill to say plainly what it could not make work (for example a credential the proxy cannot inject), and stop, so that it never fakes a fence.

## Implementation Decisions

**The skill**

- Lives in my `pruszynski-skills` plugin, engineering category; generic across clients.
- Flow: check prerequisites (`sbx` signed in, Docker, herdr, `just`) → read the client's home repo → ask only what
  is missing → write the client environment → preview with `sbx env plan` → create → smoke checks → hand over.
- Rerunnable: an existing client environment is updated in place, not overwritten.
- Writes into the client's home repo (committed, shared with the team): the `sbxenv.yaml`, the image kit (tools),
  the network allowlist, the broker's per-client configuration (rules only, never tokens), recipes in the repo's
  task runner, and a README. The broker program itself and the herdr launcher come from the plugin.

**Per-client facts the skill settles**

- Forges and hosts (e.g. GitHub for the home repo, a self-hosted GitLab for client repos), the repos to clone, the
  story-branch pattern, the default and protected branches.
- Read-only tokens per forge and their scopes; artifact repository hosts and their credentials.
- Private hosts that need the VPN; public hosts to allow (package registries, docs).
- Toolchains and versions; the task runner's setup and doctor commands; the local stack's ports to publish.
- The git author identity used for commits in the VM.

**The VM**

- One long-lived local sbx sandbox per client, created from the client's `sbxenv.yaml`, no host workspace mount:
  repos are cloned inside.
- Created with skills off and a static, empty MCP set, so none of my host skills or connectors enter. The client's
  own skills come from its repos.
- The model credential is a sandbox-scoped secret, not global. Forge and artifact read tokens are sandbox-scoped
  secrets injected by the sbx proxy (built-in service secrets, or custom secrets with a placeholder); none is
  readable inside.
- Network: sbx default-deny, plus the client's allowlist scoped to this sandbox. Forge hosts are narrowed to read
  methods and git fetch paths where the rules allow it.
- Image: sbx's base with the client's toolchain, forge CLIs, task runner and agent added, built as a kit.
- Ports the client's stack serves are published to the host.

**The broker**

- A small host daemon, one instance per client, holding that client's write tokens from the macOS Keychain. It is
  the only component that can write to a forge.
- Request API reachable from the VM (through the sbx proxy's host route on one allowed port), offering typed
  requests only: push a branch, open a draft MR/PR, comment on an issue. No generic passthrough.
- Approval API reachable only on the Mac (local socket), never over the port the VM can reach.
- Commits leave the VM as a git bundle the broker pulls from the sandbox, not as a push from inside it. The broker
  imports the bundle into its own host-side mirror (bundles carry no hooks or config) and checks it before pushing.
- Push rules, checked by the broker: branch matches the client's pattern; target repo is one of the client's;
  fast-forward only against the remote; never the default or a protected branch; no deletions; no tags.
  Passing pushes run automatically.
- MR/PR and comment requests are queued: macOS notification, then approve or reject in the herdr approval pane.
  Queued items show repo, branch, commits, diff stats, title and body; agent text is rendered inert.
- Every request and outcome is appended to a per-client log.

**Working day**

- herdr runs on the Mac. A per-client launcher opens agent panes as interactive shells into the sandbox and one
  approval pane running the broker's queue.

## Testing Decisions

- Test external behaviour only: what the sandbox can and cannot reach, what the broker accepts, refuses and
  queues. Never how they are built.
- Seams, highest first:
  - **The sandbox, from inside:** smoke checks run with `sbx exec` against the real VM. True checks (forge read,
    git fetch, dependency download, database starts, published port answers) and canaries that must fail
    (a write with the in-VM token, a host not on the allowlist, reading a real token value from the environment,
    reaching the broker's approval channel). A setup whose canaries pass is not fenced.
  - **The broker's request API:** a table of requests against a throwaway remote: allowed branch pushed;
    `main`, a protected branch, a force-push, a deletion, a tag, a foreign repo refused; an MR queued, approved,
    then opened as a draft; a rejected MR never opened.
- Prior art: `ui-lab-setup`'s doctor `--deep` and its smoke run with one true check and one canary that must fail;
  its traps list for sbx (proxy host matching, skills and MCP inherited by default, real-path mounts).

## Out of Scope

- Cloud sandboxes (`sbx --cloud`); local VMs only.
- Approving from a phone or chat (ntfy, Slack); macOS notification plus herdr only.
- A per-story VM; per-client VMs with stories as worktrees inside.
- Mounting host checkouts into the VM, or an IDE on the Mac editing VM files.
- Changing how the client's own workflow skills work, beyond pointing their writes at the broker.
- Merging anything: the broker opens drafts; merges stay with people on the forge.

## Further Notes

**Spike on 2026-12-22 (sbx v0.54.0, throwaway sandbox, no workspace):**

- Service secrets (GitHub, Anthropic) are injected by the sbx proxy and never exposed; `GH_TOKEN` inside is a
  placeholder. Custom secrets work by placeholder substitution in request headers on named hosts, scopable per
  sandbox.
- Network is default-deny with a local allowlist; rules can be per sandbox and narrowed by method and path.
  A host off the list gets a 403 from the proxy.
- `sbx policy approval` exists for blocked requests; considered as the broker and rejected, because the proxy sees
  URLs, not what a git push contains, so it cannot enforce branch names or refuse force-pushes.
- `sbx env` (experimental) creates a sandbox from `sbxenv.yaml` with sandbox-scoped secrets, and `rm` deletes them.
- Docker runs inside (29.x); 12 CPUs, 15 GiB, 20 GB disk by default. Oracle Free 23 slim pulled in 30 s and was
  ready 15 s later.
- The default image has `git`, `gh` and Docker; it lacks `glab`, `just`, Java/Maven, `pnpm`, herdr and `claude`.
- My Anthropic login was stored as a global secret, shared with every sandbox; it should be scoped per client.

**Second spike, same day (settled):**

- **Broker reachability: yes.** `host.docker.internal:<port>` is a 403 until `sbx policy allow network --sandbox
  <name> localhost:<port>`; then it answers, and other host ports (22, 5000) stay 403. Direct connections
  (`--noproxy '*'`) are intercepted too ("empty reply"), so the fence does not depend on proxy env vars.
- **Basic auth: yes.** With a custom secret, the proxy substitutes the placeholder inside `Basic` auth (it decodes,
  replaces and re-encodes), in `Bearer`, in any other header, and in `user:<placeholder>@host` URLs. No fallback
  needed for Maven and npm against Nexus.
- **Substitution is headers only:** a placeholder in a query string or a request body reaches the host unchanged,
  so an agent cannot get the real value back by posting it.
- **Trap: a host that echoes request headers leaks the secret back into the VM** (seen with a test echo server).
  Scope each custom secret to the exact hosts that need it, never to a host that reflects headers.
- **herdr panes: yes.** `sbx exec -it <name> bash` in a herdr pane gets a real TTY with the pane's size
  (`stty size` 32×140) and `TERM=xterm-256color`.
- **A custom secret's env var does not reach a running sandbox's existing shells.** Set secrets before creating
  the sandbox (`sbx env` does), or restart it.
- **sbx is not deny-by-default out of the box.** The global `local-policy` allows ~200 hosts for every sandbox,
  including `**.github.com`, `**.gitlab.com`, npm, PyPI and Maven Central, for all methods. Deny beats allow across
  scopes, so the client's narrowing must be sandbox-scoped **deny** rules (e.g. `git-receive-pack` paths, write
  methods on forge APIs), not allows. Trimming the global list would change every other sandbox (the ui-lab judge
  too), so the skill leaves it alone and says so.

- **VPN: yes.** With the client's VPN connected on the Mac, the VM resolves the private GitLab host to the same
  private address as the Mac and reaches it through the proxy, about 0.2 s a request. Nexus
  answers 200 (including `/service/rest/v1/status`) once a sandbox rule allows it, a proxy 403 before. GitLab's
  API answers 401 without a token, and `git ls-remote` reaches the server and gets the auth challenge, so git over
  HTTPS works end to end apart from the credential. The VPN-down failure was not reproduced; the smoke check
  should probe one private host with a short timeout and say "VPN down?" when it fails while a public host works.
- **Proxy 403 versus host 403:** the proxy's refusal is a plain-text 403 with a 104-byte body; checks that tell
  "blocked by policy" from "refused by the host" should look at that, not the status alone.

**Still open:**

- **Git over HTTPS with the GitHub service secret:** header substitution is proven, so `glab` and git against
  GitLab with a custom secret will work. Whether the built-in `github` service secret also authenticates
  `git fetch` of a private repo (not only `api.github.com`) needs a real read-only token to test.

## Decisions made while building (2026-12-22)

- **`enclave.toml` and a driver instead of `sbxenv.yaml`.** `sbx env` cannot declare custom secrets with
  placeholders, network rules, or an empty MCP set, so the enclave is one `enclave.toml` in the home repo and
  `enclave.py` (plan, image, up, check, shell, broker, queue, layout, down) applies it with plain `sbx`
  commands. The broker reads the same file. The skill copies the driver into the home repo, so teammates
  need Python 3.11 and sbx, not the plugin.
- **The image is an sbx template**, built by running the project's `image.sh` as root in a throwaway sandbox
  and `sbx template save` (as ui-lab-setup does), not a kit: the kit format is experimental and unpublished.
  The tag is a hash of `image.sh`, so a change is detected and `up` says the sandbox needs recreating.
- **Read tokens are custom secrets for every forge, GitHub included**, resolved by sbx on demand from the
  Keychain (`--command /usr/bin/security find-generic-password …`), with a fixed placeholder the driver
  chooses and writes into `/etc/profile.d` and git credential helpers (sbx's `--env` never reached the
  sandbox). This sidesteps the open question about the built-in `github` service secret.
- **Narrowing is per-sandbox deny rules**: `git-receive-pack` paths and REST write methods on each forge.
  GitHub GraphQL stays open (reads need it).
- **Keychain layout:** service `project-enclave.<enclave>`, accounts `<host>/read` and `<host>/write`.
- **The broker runs in a terminal pane**, not as a launchd service; `layout` opens it beside the queue.
- **Commits leave as a bundle copied with `sbx cp`**, because `sbx exec` can print its own status line
  into stdout.
- **Smoke checks** (`check`): private hosts (with "VPN down?"), allowed hosts, git fetch per repo, clones,
  the broker from inside, the project's doctor; canaries: git push, an API write, an off-list host, another
  host port, the real read token visible anywhere in env or tool configs, the read token able to write
  (probed from the Mac with an invalid write: 401/403 pass, 400/422 fail), a broker push to the default
  branch, the request API approving, and with `--deep` a comment that must queue.

Verified end to end on a throwaway enclave (public GitHub repo, dummy read token): plan, image, up, check
(all green), layout in herdr with a request queued from an agent pane and rejected in the approval pane,
and down (sandbox, 11 rules and the secret removed). Not yet run: a real push and a draft PR/MR against a
real forge with real tokens.

### herdr inside the sandbox (2026-12-22)

The user runs herdr inside the sandbox, with agents in its panes. The image installs herdr (the Mac's version), every
interactive bash loads the placeholders (herdr's panes are not login shells), and the driver installs herdr's Claude
integration. The approval queue stays on the Mac (`layout`: herdr in the sandbox, the broker, the queue), so the
agents, which can drive every pane of their own herdr, never reach it.

