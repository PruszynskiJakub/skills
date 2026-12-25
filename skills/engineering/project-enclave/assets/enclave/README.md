# Enclave

A long-lived Docker Sandboxes (`sbx`) VM to work on this project in, with agents or by hand. Agents in it
can read everything they need (the forge, package registries, docs) but **cannot write anywhere**: the
sandbox holds no write token, and even its read tokens are injected by the sbx proxy, so they can't be
read or copied out. Pushes, PRs/MRs and comments go through a small broker on your Mac. It pushes story
branches after checking them, and queues anything other people will see until you approve it.

Needs: macOS, `sbx` (signed in), Python 3.11+, git; `just` and `herdr` are optional.

## First time

1. Create **read-only** tokens for each `[[read_tokens]]` entry in `enclave.toml` (GitLab `read_api` +
   `read_repository`; GitHub fine-grained with Contents and Metadata read-only; registries a read-only
   user). Store each in the Keychain (it prompts for the value):

       security add-generic-password -U -s project-enclave.<enclave> -a <account> -w

   `python3 enclave/enclave.py plan` lists exactly which accounts it expects and which are missing.
2. For the broker, add a write token per forge in the same way (account `<host>/write`): it can push,
   open PRs/MRs and comment, and never leaves your Mac.
3. `just enclave plan`, read it, then `just enclave up`. The first run builds the image from `image.sh`
   and clones the repos inside the sandbox.
4. The agent's model login: `sbx secret set anthropic --sandbox <enclave>` (scoped to this sandbox;
   a global sbx login is shared with every sandbox you have).
5. Start the broker (`just enclave broker`) and run `just enclave check`. Every line must say `ok`:
   the canaries prove a push, an API write, an off-list host and the real token are all out of reach.

## Every day

    just enclave herdr       # herdr inside the sandbox: start agents in its panes
    just enclave layout      # herdr on the Mac: herdr in the sandbox, the broker, the approval queue
    just enclave shell web   # or just a shell, in the `web` clone

Inside the sandbox, agents use `enclave-request push|pr|comment|status` (see `~/.claude/enclave.md` there).
A push of a story branch goes straight through; a PR/MR or comment pings you on macOS and waits in the queue.

## Changing it

Edit `enclave.toml` or `image.sh`, then `just enclave up` again: rules, secrets, ports and clones are
updated in place. A changed `image.sh` needs the sandbox recreated (`just enclave down --yes`, then `up`),
which loses everything not pushed. The broker's log is `~/.local/state/project-enclave/<enclave>/log.jsonl`.

## What it does not stop

- sbx's global defaults allow ~200 hosts for every sandbox (package registries, GitHub, AI APIs). The
  enclave adds the project's hosts and blocks forge writes on top; code can still leave through an
  allowed host. The guarantee is about credentials: nothing in the sandbox can write as you.
- GitHub's GraphQL endpoint is not narrowed (reads need it); the read-only token is the fence there.
- Hosts off the list show "Approval required" and can be approved from the Mac with `sbx policy approval`.
