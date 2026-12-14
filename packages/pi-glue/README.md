# pi-glue 0.2.0

Install discovery with `pi install npm:pi-glue` or use `pi install /absolute/path/to/package` for an extracted archive. Start a fresh Pi 1.10 session. Requires Node 22.19+. No bridge code or upstream plugins are included. `/glue` reports loaded versions, unmet prerequisites, conflicts and bridge status without changing settings.

## Install a bridge directly

With the corresponding upstream plugins already installed, choose `pi install npm:@pi-glue/goal-subagents` or `pi install npm:@pi-glue/goal-processes`. Both work without discovery. Install only the bridges you need. Restart Pi between jobs.

## Add a bridge offline

1. Load your upstream packages first. In a parent session open `/glue install` and choose one eligible bridge or both.
2. Enter the absolute path to the matching local release directory. It must contain `goal-subagents/` or `goal-processes/` for each selection, with the four files from the corresponding archive’s `package/` inside. The workspace's `artifacts/` already has this layout.
3. Review the exact versions and paths. Accept only if you trust the release. Cancel to make no changes. On approval, Glue verifies files against the hashes pinned in this build, creates private versioned copies under the agent directory and appends their paths to `packages` in user `settings.json` for all projects. It never fetches packages, overwrites existing copies or changes tool permissions.
4. Restart Pi. `/glue` should show the new status. Existing or pending installations aren't offered again. A loaded standalone bridge takes precedence; migration is manual.

If validation or copying fails, no partial batch is registered. Check for conflicting paths or changed settings and retry with matching artifacts. To uninstall, use `pi remove` with the destination shown in the preview, then delete the unused copy if desired.
