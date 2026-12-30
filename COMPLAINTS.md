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
