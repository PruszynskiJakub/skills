# Mental models and analogies

A **mental model** is the structure the page teaches: the way to reason about the system. An **analogy** is a familiar thing borrowed to make that structure recognisable in a glance. Pick the model first; add an analogy only if it helps, and always say where it stops fitting.

## Mental models

Choose by the question the reader is really asking. Show the model's own elements, large, with the answer visibly happening.

| Model | The question it answers | What the page shows |
|---|---|---|
| State machine | What states can this be in, and what moves it between them? | States as nodes, legal moves as arrows, the current state lit |
| Pipeline / flow | Where does the thing go, and what happens at each stage? | A path with something travelling along it |
| Bottleneck / throughput | Which part limits the whole? | Width or size per stage, the narrow one highlighted |
| Feedback loop | What does the output change about the next input? | A closed loop, reinforcing vs. damping marked |
| Layers of abstraction | What does each level hide from the one above? | Stacked layers, hidden detail revealed on click |
| Contract / boundary | What does each side promise the other? | Two sides and what crosses between them |
| Dependency graph | What must exist before this can? | A graph, one node's blast radius highlighted |
| Source of truth vs. copy | Who owns this data, who just holds a copy? | Owner and copies, staleness shown as drift |
| Trade-off / cost curve | What is given up to get this? | Two axes, the choice placed on the curve |
| Happy path vs. failure paths | What happens when it doesn't work? | The main route and the branches that leave it |
| Before / after | What is different, and what stayed the same? | Two views, only the changes highlighted |
| Time and ordering | Who acts first, what waits for what? | A timeline or sequence, so races become visible |

Fit by behaviour: the model must fail the way the system fails. If nothing in the picture can show the key behaviour (a retry running out, a copy going stale), the model is the wrong one.

## Analogies

An optional second layer. Each row also says where it breaks; put that line on the page.

| Subject | Analogy | Breaks where |
|---|---|---|
| Queue, job pipeline | Conveyor belt, checkout line | Real queues can be reordered; belts don't lose items on restart |
| Retry with a limit | A game character's lives | A retry may succeed because the world changed |
| Dead-letter list | Lost-property office | Nobody checks it unless something is built to |
| Cache | Sticky note vs. walking to the archive | The note goes stale and nothing tells you |
| Auth, permissions | Keycard and floors | Real doors don't re-check on every request |
| Rate limit | Jar of tokens that refills | Refill is steady; traffic comes in bursts |
| Pub/sub, events | Radio station vs. phone call | A listener can miss a broadcast with no replay |
| Load balancer | Host seating guests | The host rarely knows how long a table takes |
| Transaction | Bank transfer: both sides move or neither | Distributed systems can't always guarantee it |
| Lock | One key on a hook | A crashed holder can keep it forever |
| Git branches | Parallel timelines that merge | History is a graph and merges conflict |
| Migration | Swapping an engine while driving | Both versions must run for a while |
| Race condition | Two people editing one document offline | Nobody sees the conflict happen |
| Backpressure | A full sink backing up the tap | Software can drop or buffer instead of blocking |
