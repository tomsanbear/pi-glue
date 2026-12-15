# Compatibility and limits · discovery 0.3.0, bridges 0.1.0

## Verified versus eligible

The local release was exercised on macOS, Node 24.15.0, npm 11.12.1 and Pi 1.10.0. The workspace locks Pi and the upstream plugin versions for repeatable tests. Package manifests require Node 22.19 or later. The Goal-X bridges admit Pi 1.10.x; the affinity bridge requires Pi 1.10.0; other patch versions and Node versions are not certified by this run.

| Integration | Verified in packed Pi sessions | Other releases eligible for checks, not certified |
| --- | --- | --- |
| Goal-X + Subagents | pi-goal-x 0.36.2 + pi-subagents 0.90.0 | Goal-X 0.36.0–0.36.4; Subagents 0.83.0–0.90.0 on stable versions with RPC v1, fleet v1 and the five lifecycle capabilities |
| Goal-X + Processes | pi-goal-x 0.36.2 + @aliou/pi-processes 0.14.0 | Same Goal-X window; only Processes 0.14.0 is admitted |
| Combined | All three versions above, with the optional diagnostics package | No other combination verified |

`/glue` reports package provenance from Pi's loaded tools and commands, not everything on disk. A directory without verifiable package identity is not enough. Versions alone show eligibility, not an operational guarantee. Unknown versions, prereleases and unsupported combinations do not activate a bridge. Use `/glue-subagents` to retry the fleet handshake. A lost status releases an outstanding fleet hold and warns once. `/glue-cancel` reports the monitor bridge's status if there is no wait to cancel.

Goal-X's [busy hook](https://github.com/tmonk/pi-goal-x/pull/183) is unacknowledged. The 0.35.x releases inspected lack this hook; 0.36.0–0.36.4 have it. Glue cannot prove receipt by an arbitrary fork. [Subagents RPC](https://github.com/nicobailon/pi-subagents/blob/main/docs/extension-api.md) advertises capabilities; `jobsChanged` appeared in 0.83.0. The bridge also checks `asyncStarted`, `childStatus`, `asyncComplete`, `processTerminal`, current-session identity and the authoritative `fleet.totalActive`, not the bounded display list. The original `pi-goal-subagents-bridge` takes precedence. The two Glue bridges publish distinct source counts; a second copy of a bridge cannot claim the same session responsibility.

The monitor bridge checks the [Processes list protocol](https://github.com/aliou/pi-processes/blob/main/docs/events.md) and requires active `process`, `update_goal` and `glue_wait` tools. If Pi excludes the registered `glue_wait` tool, `/glue` and `/glue-cancel` report it as inactive. Only the user can opt in by including it in the tool selection. It only accepts a wait after [Goal-X host RPC](https://github.com/tmonk/pi-goal-x/blob/main/docs/host-rpc.md) confirms a running focused goal, normal continuation settings and matching session. It won't enable strict contracts or modify an allowlist. Strict goals should use their own scheduler protocol. Neither integration coordinates a Subagents child session. Processes supports macOS and Linux, not Windows.

## CLIProxyAPI affinity

The independent `@pi-glue/cliproxy-affinity` bridge uses Pi 1.10.0's public `session_start`, session manager and `before_provider_headers` hooks. It requires no other plugin. If pi-subagents is detected, only 0.90.0 qualifies. The guided installer uses the documented `subagents.defaultSubagentOnlyExtensions` setting for foreground and background children, not mandatory extension registration. Agent overrides and extension denials retain precedence. An isolated child may not see the parent plugin in its own inventory.

The negative control is a Responses child with a parent file: ordinary requests have no parent header, and `cacheRetention: "none"` omits both IDs. The bridge adds the child's `session-id` and available `x-codex-parent-thread-id` only on [explicitly matched local models](packages/cliproxy-affinity/README.md). A separate Pi session or model can have a different binding. Account selection, expiry, credential failures and cache contents belong to the gateway and upstream. No live accounts are required for the packed tests. Retire the workaround when native Pi and Subagents pass those controls with the expected routing headers and no bridge.

## Timing and limits

- The bridges report counts through `pi-goal:busy`. They never dispatch a model request, invoke a Goal-X mutation, replace a tool or suppress upstream messages. The last source returning to zero allows Goal-X to schedule subject to its pause, budget and other policies. Its 60-minute fallback can still dispatch a checkpoint. A new checkpoint supersedes the monitor wait. The fleet bridge conservatively holds for *all* current-session fleet work, including workflows.
- A [native `turn` notification](https://github.com/aliou/pi-processes/blob/main/docs/notifications.md) can start or steer a Pi run even with a paused goal or other outstanding holds. That is **not** a goal resume. Use `context` watches and context exit notifications when only the goal scheduler should decide when to continue. Context delivery alone does not wake Pi; releasing the final hold lets Goal-X do so. A suppressed notification can still release a hold from the public event; inspect the process output if details were rate-limited.
- Glue defers release through the current event-loop turn to let native delivery run first. It never sends a second completion message. Upstream delays, compaction and independent producers prevent a general exactly-once delivery guarantee. No output polling, idle-counter changes or timer resets are used to extend holds.
- One monitor wait per session. Waits are in-memory and are not restored on reload. A match racing admission rejects the wait rather than losing the event. If a selected process is no longer running or its selected watches change, the wait ends. Changing an unrelated process does not satisfy it.
- Goal-X exposes a session-wide hold and read-only snapshots, not a push notification for every slash-command change. Glue rechecks focus before settlement. If switching goals while idle, pause the old goal and run `/glue-cancel` before switching; otherwise the prior hold can delay the new goal until a match, a user turn, cancellation or the fallback. Pausing alone does not stop a native monitor.

## Retirement

Revalidate the negative control and protocol checks before widening a version gate. If a future release natively coordinates the same work, leave that combination outside the gate or add a verified native-capability exclusion. No native replacement is assumed for today's admitted combinations. Remove redundant packages explicitly. Only `/glue install` after approval adds local bridges. It never removes, upgrades or replaces an existing package.
