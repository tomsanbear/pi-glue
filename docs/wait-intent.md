# Why the monitor bridge still needs `glue_wait`

**Decision: retain the tool.** A watch says what can wake Pi. It does not say whether the goal has other work. The missing information is the decision to wait **now**, and which events can satisfy that dependency. Once declared, the hold and release are already event-driven. No extra provider request or polling loop is needed to coordinate them.

## What the public interfaces actually say

| Surface | Observable fact | What it cannot establish |
| --- | --- | --- |
| Pi 1.10.0 `tool_execution_end`, `agent_before_settle`, `agent_settled` | Tools executed, pending messages, run outcome, continuation proposal and whether Pi can continue or aborted | Whether another useful goal action is available. `continue: false` does not veto another extension's future work. |
| Processes 0.14.0 `processes:request:list`, `processes:notification`, `processes:ended` | Running IDs, exit attention, watch pattern/stream/mode, repeat and fired state, match index and process exit | Whether the goal depends on a watch. `turn` requests native attention, not a scheduler hold. A `context` watch can also be the dependency. |
| Goal-X 0.36.2 host RPC `snapshot`, `settings` | Focus, goal status and tasks, scheduler summary, strict and idle policies | A machine-readable dependency on process IDs and watch revisions. The dashboard does not push a new dependency decision. |
| Goal-X `pi-goal:busy` | A producer can hold automatic continuation using its own count; zero releases only its contribution | How to choose that count. A live service can remain healthy for hours after readiness. |
| Goal-X `update_goal` and `pi-goal:wake` | A declared wait yields a token for an event-driven wake | A *new* wait under default settings. The real scheduler rejects it before creating a token. Neither a fabricated token nor switching on strict mode is an acceptable substitute. |

Public references: [Pi extension lifecycle](https://pi.dev/docs/latest/extensions), [Processes events](https://github.com/aliou/pi-processes/blob/main/docs/events.md), [Goal-X dashboard RPC](https://github.com/tmonk/pi-goal-x/blob/main/docs/host-rpc.md) and [scheduling](https://github.com/tmonk/pi-goal-x/blob/main/docs/advanced-usage.md). The pinned implementations and tests, not the current upstream branches, establish the results below.

## Counterexample: a quiet monitor and two possible futures

Run `npm run pack:local`, then `node --test --test-name-pattern='wait intent' test/smoke.mjs`. The test starts three temporary offline Pi sessions, each with the packed discovery and monitor extensions, real upstream plugins and a scripted provider. The common objective is to monitor a synthetic build and finish independent work. All three start the same long-lived local process with one `turn` watch, a `context` watch and a repeating `context` watch. No stimulus is sent. The startup response and the next three automatic responses are identical. The observer has no access to the provider's planned next action.

The test asserts equality of the **decision-relevant projection**, not byte equality of timestamps, session IDs, paths or accounting. At all four settlement boundaries the same goal is focused and running with no task tree or idle backoff, the same watch definitions are armed, no match or queued message exists, and Pi reports the same continuation flags and completed outcome. The only tool so far was `process` at startup. Then:

| Fourth automatic opportunity after startup | Observed outcome |
| --- | --- |
| Still blocked, no declaration | A fourth tool-free reply triggers Goal-X's four-turn pause. |
| Passive monitor, independent work | A real `write` produces `independent.txt` with the asserted contents before the agent declares a wait. |
| Blocked, explicit dependency | `glue_wait` arms watch 0 without that write. The goal can be paused and the hold cancelled without stopping the monitor. |

This is a deterministic ambiguity test, not an estimate of how often a model will act this way. In `test/contracts/upstream.test.mjs`, the real scheduler and a captured dispatch sink test each inferred `pi-goal:busy` policy at startup and after 1, 2 or 3 idle checkpoints. Each blocks the next dispatch until release. In the productive trace that dispatch is necessary to reach the file write; in the blocked trace allowing all four reaches the pause. Waiting for the fourth reply is too late: Goal-X applies the idle breaker before consulting the busy hold. Reasoning from prose, adding dummy calls or weakening the breaker does not fix missing intent.

Reproduce the policies with `node --experimental-strip-types --test --test-name-pattern='default Goal-X|zero-tool policies|monitor control' test/contracts/upstream.test.mjs`. Test-only imports exercise the locked scheduler implementation. The packaged integration uses public APIs. The complete `npm run verify` also covers unrelated matches, repeated rearming, concurrent Subagents holds, duplicate exits, manual pause, cancellation, shutdown, focus replacement, the 60-minute fallback and real native versus scheduler-controlled delivery.

## Replacement contract to request upstream (not implemented)

Let the existing Goal-X continuation mechanism accept an optional **one-execution event dependency** in normal mode, without requiring every other execution to declare ready/wait. The policy owner must explicitly opt in for this execution; the producer could also be a trusted workflow with structured dependency information. No declaration means normal scheduling. Do not overload watch attention, reserve special command strings, or silently alter either tool's input schema.

1. Before settlement, bind an opaque one-shot token to the current session, focused goal and generation. Include an any-of set of producer, process ID and stable watch identity/revision, plus terminal conditions. A watch index alone can change meaning after edits. Only accept dependencies confirmed by the owning producer.
2. Subscribe before acknowledging. Recheck the selected definitions and retain a racing match/exit until admission finishes. Never strand a goal if admission fails. Consume only one matching signal, ignore stale or unrelated events and invalidate the token when its watch is replaced. Require a fresh declaration to re-arm.
3. Let Goal-X own dispatch, pause, budget, cancellation and fallback. Coordinate with native delivery so an already-started turn consumes the wake instead of scheduling another. Preserve independent fleet holds. Clear the dependency on cancellation, focus or session change, or shutdown. Do not resume a paused goal.
4. Retire `glue_wait` only after capability negotiation and packed tests show that normal-mode dependencies, passive work, missing providers, event races, permission limits and cleanup work without a new tool. Test both load orders and assert no second dispatcher. The current tool still requires the agent to choose to wait; it cannot prevent a pause if the agent never declares the dependency.
