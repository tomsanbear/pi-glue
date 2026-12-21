# pi-glue

Pi extensions for Goal-X coordination and CLIProxyAPI routing. Install only the bridges you need. The optional `pi-glue` package reports their status.

| Package name | Directory under `artifacts/` | When you need it |
| --- | --- | --- |
| `pi-glue` | `pi-glue` | `/glue` shows loaded versions, unmet prerequisites and live bridge status. Optional. |
| `@pi-glue/goal-subagents` | `goal-subagents` | Hold automatic goal continuations while the current parent has active fleet entries. |
| `@pi-glue/goal-processes` | `goal-processes` | Let the agent explicitly wait for the next monitor event instead of spending idle goal turns. |
| `@pi-glue/cliproxy-affinity` | `cliproxy-affinity` | Send session and parent IDs to a configured local CLIProxyAPI server. |

## Install from npm

```sh
pi install npm:pi-glue
pi install npm:@pi-glue/goal-subagents
pi install npm:@pi-glue/goal-processes
pi install npm:@pi-glue/cliproxy-affinity
```

Run the commands for your chosen packages. The Goal-X bridges require their [upstream plugins](COMPATIBILITY.md). For affinity, [configure your trusted local proxy endpoints and child extension path](packages/cliproxy-affinity/README.md). The bridge forwards session and parent identity without changing prompt caching or choosing accounts. Restart Pi and use `/glue` to check activation.

Each archive includes one bundled extension, its manifest, README, MIT license and the package changelog when available. The bridges operate independently. Discovery offers optional, offline installation. No package includes upstream plugins or downloads code. See [compatibility](COMPATIBILITY.md) before enabling a bridge.

## Local installation

Use a package directory, **not the repository root or an individual JS file**. To try one without saving settings, run `pi -e /absolute/path/to/artifacts/goal-processes`. To persist just that bridge, use `pi install /absolute/path/to/artifacts/goal-processes` and open a fresh session. Substitute another row's directory to install it too. Pi references the directory in place: keep it available, and use `pi remove` with the same path to unregister it. Rebuilding replaces the development artifacts.

For a stable local installation, verify the archives with `shasum -a 256 -c SHA256SUMS` inside `artifacts/`. Extract each chosen `.tgz` into a **different** empty directory and install the resulting `package/` directory by absolute path. Pi supplies the host peers. The upstream plugins must already be installed and loaded separately.

### Guided local installation

With discovery loaded, `/glue` is still read-only. Use `/glue install` in a parent session to add eligible bridges. Choose one or all eligible bridges, enter the absolute path to the `artifacts/` directory containing their package folders, then review the version, source, destination and user settings path. With Subagents 0.90.0 or 0.91.0 loaded, installing affinity also appends its entry to `subagents.defaultSubagentOnlyExtensions` in that same confirmed settings change. Remove that entry before uninstalling affinity. Extracted archives work too: put each archive’s `package/` contents in the corresponding folder. Only use discovery builds you trust.

Nothing is written before confirmation. Glue checks the listed files against digests embedded in the discovery build, copies the chosen files under Pi's agent directory, and appends their absolute paths to user `settings.json` for all projects. No npm requests, upstream installs, changes to tool selection, migrations or automatic reloads. Restart Pi and use `/glue` to check live status. Configured packages aren't offered again. An explicit allowlist must permit `glue_wait` for the monitor integration to work.

Cancellation leaves settings unchanged. A changed selection, failed verification or copy error stops the batch; Glue removes copies made by that attempt. It never replaces an existing destination. If a crash leaves an unreferenced directory, inspect it before retrying. To uninstall, unregister the exact path shown at confirmation with `pi remove`, then remove that local copy if no longer needed. Use manual installation for legacy bridge migration or alternative versions.

### Migrating the original bridge

While `pi-goal-subagents-bridge` is loaded, the new fleet integration abstains. Check `/glue-subagents`, disable the legacy package through Pi's package configuration and restart Pi between jobs. Check for `active: RPC v1`. Re-enable the legacy package and restart to roll back. No goal records need migrating. If the monitoring bridge is the only new behaviour you need, keep the standalone bridge and install just `goal-processes`.

## Monitor example

A watch can wake Pi, but it does not tell Goal-X when to stop scheduling work. [Why Glue still needs an explicit wait](docs/wait-intent.md) compares identical monitor activity with different next steps.

Give Pi a request like:

> While this goal is active, monitor build output for “ready” and “failed”. Finish independent work first. When you need the next event, use glue_wait. Check the result, handle it and re-arm if the goal still depends on another event.

The agent starts monitors with `process`, then uses `glue_wait` as its **only final tool call**. For example, substitute real IDs in the following tool arguments:

```json
{"targets":[{"id":"proc_events","watch":0},{"id":"proc_health"}]}
```

This waits for watch 0 on the first process **or** any eligible watch on the second. A selected process exiting also releases the hold. Use 1–20 targets; `watch` is a zero-based index into the configured `logMatches`. `turn` and `context` watches qualify; ignored and spent one-shot watches do not. The monitor stays running after a match. Each wait consumes one event; a repeating watch can be selected again subject to the producer's cooldown. A changed or missing selected watch releases the hold rather than silently switching its meaning.

A peer message or unrelated notification can wake the agent without consuming the wait. If the goal still needs an event, repeat the same `targets` or supply the complete new set. Glue validates the replacement before switching, without briefly releasing the goal. An invalid target does not discard a valid wait. A selected event during registration still takes priority.

The agent can call `glue_wait` with `{"action":"status"}` to inspect the hold or `{"action":"cancel"}` to release it. Neither operation ends the turn or stops a monitor. Omit `targets` for both.

`/glue-cancel` releases only the monitor hold. If you want the goal to stay paused, use `/goal-pause` **first**. Incoming user messages, aborted turns, tree changes and session shutdown clear the wait. A passive monitor never holds a goal. See [timing and limitations](COMPATIBILITY.md#timing-and-limits) for native notifications and goal focus changes.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for local release verification and the [Ticketsplease backlog](tickets/) for planned work. GitHub Issues are for bug reports only.
