# A note on the hours

The reader is whoever pays for or approves the entry. They were not in the room, so the note says what the time produced, in their words.

1. **Find the entry.** Show the day with the provider. No entry → say so; a note never creates hours.
2. **Collect the day:** `python3 <skill folder>/scripts/day.py [--date YYYY-MM-DD]` lists, per project folder, the user's commits and the prompts they typed. It reads the prompts through the `session-miner` skill. If it says that skill is missing, name the folders with `--folder` to get their commits, and ask what else the day held. Add stories closed that day if the project names a tracker.
3. **Match folders to entries.** `## Time tracking` may hold a `Folders:` list (`~/Projects/acme -> productive: Acme - Ledger`). A folder not listed there: ask which entry it belongs to, or whether to leave it out, and offer to add the line. Never put it in a note on a guess: one client would read about another.
4. **Write one line per entry.** Name the outcome, and the story number where there is one, since that is what later ties hours to deliverables. Prompts tell you the topic; "finished", "fixed" or "released" needs a commit or a closed story, otherwise write "worked on". Never copy a prompt, a path, a person's remark or anything private.
5. **Dry run** with the provider's note command, which keeps the hours and the old note. Show all entries together, so one yes covers them.

Meetings and calls leave no trace here. If the work found looks thin for the hours logged, ask what else to mention; never change the hours.

**Nobody there to answer (a scheduled run):** never use `--confirm`. Finish with the proposed notes, the folders you left out, and what to reply to save them. If a system closes the day at midnight, say so first.
