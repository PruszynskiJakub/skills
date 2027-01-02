# Complaints

Problems met while using these skills, waiting for a fix. An entry describes the problem, never the person
or the data it happened with. `Source` is the ID of the conversation it comes from, readable only by its owner.

A fix deletes the entries it resolves, so whatever is listed here is still open.

## report: Productive cannot request leave

- Source: local-3ddd83b797b31cc685dec48f9f65eb270770c34503bb5523042fd533b6a883c0
- Seen: 1×, skills at c9e1583
- Wanted: File a leave request in Productive after reviewing the category and a dry run.
- Happened: The request was for days off in Productive. The Productive provider documentation lists whoami, budgets, services, tasks, time, log, note, edit, and delete commands, but no command to list leave categories or request leave. No leave request could be prepared or filed using the documented commands.
- Expected: Provide a command to list leave categories and a dry-run command to show the request; file it only after the user approves. Check contract type before choosing a category because categories may vary.
- Gap: skills/productivity/report/providers/productive/PROVIDER.md: the Commands table lists only time-entry and lookup operations and gives no leave-category or leave-request command. skills/productivity/report/references/hours.md: the Provider contract does not require leave-category lookup or leave requests, despite SKILL.md routing days-off requests to hours.md.
- Reproduce: Ask to file a leave request in Productive; consult the provider's command table and find no leave-category lookup or leave-request command.

## new: Proactive recall before advice or delegation

- Source: local-221498646d72ea3a625a01e869cee96c8b955a66f79d8a65789c6a002de831ed
- Seen: 1×, skills at 226c8e4
- Wanted: Give advice or delegate a task while accounting for prior records that could materially change the answer, without doing unnecessary retrieval for unrelated requests.
- Happened: When asked for advice, the agent can start from the immediate prompt and omit earlier constraints or decisions. A standalone recall proposal was exercised with fresh CLI tests: when its instructions were supplied, relevant records were read on three advice prompts and no records were read for a translation; a second run with an optional descriptor and path showed the same selective pattern. Native automatic skill loading was not confirmed.
- Expected: Before advising or delegating, check whether prior context could change the answer; retrieve relevant records and linked evidence, consider counterevidence and freshness, respect privacy, and skip retrieval when the task is independent of prior context. Do not claim automatic loading unless verified.
- Gap: No existing skill in the checked skills collection covers proactive retrieval of prior context before advice or delegation, including relevance-gated retrieval and safeguards for freshness, privacy, and evidence. The supplied proposal describes this missing capability, but its CLI tests do not establish native automatic skill loading.
- Reproduce: Supply recall instructions to a fresh CLI agent and ask three advice questions whose answers depend on prior records, then ask for a translation. The supplied test observations report record retrieval for advice and none for translation; do not infer native skill loading from this.
