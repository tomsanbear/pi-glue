# pi-glue 0.3.4

Install discovery with `pi install npm:pi-glue` or use `pi install /absolute/path/to/package` for an extracted archive. Start a fresh Pi 1.12.0 or 1.10.0 session. Requires Node 22.19+. No bridge code or upstream plugins are included. `/glue` reports loaded versions, unmet prerequisites, conflicts and bridge status without changing settings.

## Install a bridge directly

With the corresponding upstream plugins already installed, choose `pi install npm:@pi-glue/goal-subagents` or `pi install npm:@pi-glue/goal-processes`. For CLIProxyAPI use `pi install npm:@pi-glue/cliproxy-affinity` and [configure the endpoints and child default](https://github.com/tomsanbear/pi-glue/tree/main/packages/cliproxy-affinity). All bridges work without discovery. Install only the bridges you need. Restart Pi between jobs.

## Add a bridge offline

1. Load your upstream packages first. For the optional `@pi-glue/cliproxy-affinity` bridge, set `"cliproxyAffinity": {"endpoints": ["http://127.0.0.1:8317/v1"]}` in user settings, substituting your trusted loopback base URL. It requires Pi 1.10.0 or 1.12.0 and, when loaded, pi-subagents 0.90.0 or 0.91.0. In a parent session open `/glue install` and choose one or all eligible bridges.
2. Enter the absolute path to the matching local release directory. It must contain the selected folders (`goal-subagents/`, `goal-processes/` or `cliproxy-affinity/`), with the complete contents of the corresponding archive’s `package/` inside. The workspace's `artifacts/` already has this layout.
3. Review the exact versions and paths. Accept only if you trust the release. Cancel to make no changes. On approval, Glue verifies files against the hashes pinned in this build, creates private versioned copies under the agent directory and appends their paths to `packages` in user `settings.json` for all projects. When installing affinity with Subagents loaded, the confirmation includes appending the entry file to `subagents.defaultSubagentOnlyExtensions`. Agent overrides still apply. Glue never fetches packages, overwrites existing copies or changes tool permissions.
4. Restart Pi. `/glue` should show the new status. Existing or pending installations aren't offered again. A loaded standalone bridge takes precedence; migration is manual.

If validation or copying fails, no partial batch is registered. Check for conflicting paths or changed settings and retry with matching artifacts. To uninstall affinity, remove its child default first. For each package use `pi remove` with the destination shown in the preview, then delete the unused copy if desired.
