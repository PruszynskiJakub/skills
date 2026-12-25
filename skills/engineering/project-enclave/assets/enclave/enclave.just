# The project's enclave: a locked-down sbx sandbox to work in. See enclave/README.md.
# In the root justfile:  mod enclave 'enclave/enclave.just'   →   just enclave up

_py := "python3 " + quote(source_directory() / "enclave.py")

# what `up` would change; changes nothing
plan:
    {{ _py }} plan

# create or update the sandbox (--setup reruns the setup commands)
up *args:
    {{ _py }} up {{ args }}

# prove the fences (run the broker first for the full set)
check *args:
    {{ _py }} check {{ args }}

# a shell inside the sandbox, optionally in one repo's clone
shell repo="":
    {{ _py }} shell {{ repo }}

# herdr inside the sandbox, in the home repo's clone: start agents in its panes
herdr:
    {{ _py }} herdr

# the broker: the only holder of write tokens; keep it running in its own pane
broker:
    {{ _py }} broker

# approve or reject waiting PR/MR and comment requests
queue:
    {{ _py }} queue

# herdr workspace on the Mac: herdr in the sandbox, the broker, the approval queue
layout:
    {{ _py }} layout

# remove the sandbox, its secrets and rules (asks for --yes)
down *args:
    {{ _py }} down {{ args }}
