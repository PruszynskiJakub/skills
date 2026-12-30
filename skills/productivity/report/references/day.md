# The user's own day

The reader is the user, closing the day or picking up later. They were there, so don't retell it: show what they'd otherwise have to reconstruct. A page they read in two minutes; the notes keep the rest.

1. **Get the notes.** Have the `session-miner` skill write its notes on that day; it covers every session the user typed in, also ones started earlier. Notes already saved but the user has worked since: have it run again, it only reads what moved. Skill not installed: `python3 <skill folder>/scripts/day.py --folder <project>` gives the commits, and you say that conversations weren't read.
2. **Bring it up to now.** A note says how things stood when its session went quiet.
   - For each `open` note you will show, look at the thing itself: the merge request, the file, the deadline. For a past day, also search the sessions since then (`session-miner`'s `sessions.py find`): the nearest deadline may have been met already.
   - Look at what was merged that day in the projects the notes name. Agents finish work in runs nobody typed in, and no note covers those.
   - What you couldn't check, mark "not checked".
3. **Write it:**
   - **Pick up first:** at most three things still to do now, the nearest deadline first, then what could be lost.
   - Then by subject, not by folder: one folder often holds work on several things, and several sessions may be one story. Under each, leaving out what's empty. On a busy day the few subjects that matter most get room, and the rest one line each:
     - **Done:** `result` notes that matter tomorrow. With no proof, and none you found in step 2, it is "the session says", never plain done.
     - **Decided:** `decision` notes, with the reason. Commits don't show these.
     - **Open:** what is still open now, and who it waits for. Something settled since then goes under Done, with "since".
     - **Resume:** the session to go back to, with its ID.
   - **Last line:** the coverage line from the notes, word for word.
4. **Save it** next to the notes as `<date>.md`, and show it.

`friction` and `idea` notes stay in the notes, for a later review. Bring one up only if it will get in the way tomorrow. A quiet day gets a short summary.
