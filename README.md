# pi-glue

Local Pi extensions for coordinating Goal-X with background work. **0.1.0 is a local release.** Nothing in this repo has to be installed globally to build or test it.

| Install the directory under `artifacts/` | When you need it |
| --- | --- |
| `pi-glue` | `/glue` shows loaded versions, unmet prerequisites and live bridge status. Optional. |
| `goal-subagents` | Hold automatic goal continuations while the current parent has active fleet entries. |
| `goal-processes` | Let the agent explicitly wait for the next monitor event instead of spending idle goal turns. |

Each archive includes one bundled extension, its manifest, README and MIT license. The bridges operate independently. No installer, runtime downloads or additional upstream packages are included. See [compatibility](COMPATIBILITY.md) before enabling a bridge.

## Local installation

Use a package directory, **not the repository root or an individual JS file**. To try one without saving settings, run `pi -e /absolute/path/to/artifacts/goal-processes`. To persist just that bridge, use `pi install /absolute/path/to/artifacts/goal-processes` and open a fresh session. Substitute another row's directory to install it too. Pi references the directory in place: keep it available, and use `pi remove` with the same path to unregister it. Rebuilding replaces the development artifacts.

For a stable local installation, verify the archives with `shasum -a 256 -c SHA256SUMS` inside `artifacts/`. Extract each chosen `.tgz` into a **different** empty directory and install the resulting `package/` directory by absolute path. Pi supplies the host peers. The upstream plugins must already be installed and loaded separately.

### Migrating the original bridge

While `pi-goal-subagents-bridge` is loaded, the new fleet integration abstains. Check `/glue-subagents`, disable the legacy package through Pi's package configuration and restart Pi between jobs. Check for `active: RPC v1`. Re-enable the legacy package and restart to roll back. No goal records need migrating. If the monitoring bridge is the only new behaviour you need, keep the standalone bridge and install just `goal-processes`.

## Monitor example

Give Pi a request like:

> While this goal is active, monitor build output for “ready” and “failed”. Finish independent work first. When you need the next event, use glue_wait. Check the result, handle it and re-arm if the goal still depends on another event.

The agent starts monitors with `process`, then uses `glue_wait` as its **only final tool call**. For example, substitute real IDs in the following tool arguments:

```json
{"targets":[{"id":"proc_events","watch":0},{"id":"proc_health"}]}
```

This waits for watch 0 on the first process **or** any eligible watch on the second. A selected process exiting also releases the hold. Use 1–20 targets; `watch` is a zero-based index into the configured `logMatches`. `turn` and `context` watches qualify; ignored and spent one-shot watches do not. The monitor stays running after a match. Each wait consumes one event; a repeating watch can be selected again subject to the producer's cooldown. A changed or missing selected watch releases the hold rather than silently switching its meaning.

`/glue-cancel` releases only the monitor hold. If you want the goal to stay paused, use `/goal-pause` **first**. Incoming user messages, aborted turns, tree changes and session shutdown clear the wait. A passive monitor never holds a goal. See [timing and limitations](COMPATIBILITY.md#timing-and-limits) for native notifications and goal focus changes.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for local release verification and the [Ticketsplease backlog](tickets/) for planned work. GitHub Issues are for bug reports only.
