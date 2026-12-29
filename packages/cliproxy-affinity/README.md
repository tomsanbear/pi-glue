# @pi-glue/cliproxy-affinity 0.1.3

Keep Pi's session identity on requests to a local CLIProxyAPI server, even when Pi disables prompt caching for summaries. Pi forks and workers retain their own IDs. When a parent session file is available, the proxy can use its ID to find a compatible account. The proxy still decides which account to use. This does not guarantee a cache hit or pin an unavailable credential.

## Enable routing

Requires Pi 1.10.0 or 1.12.0 and Node 22.19+. The bridge works without Goal-X, discovery or Subagents. If using pi-subagents, use 0.90.0 or 0.91.0. Configure the proxy and its client key in Pi separately. This extension never configures credentials or changes provider URLs.

Add this field to your **user** `settings.json` in Pi's agent directory. Use your own trusted base URL, not the full `/responses` route. Project settings cannot add destinations.

```json
{
  "cliproxyAffinity": { "endpoints": ["http://127.0.0.1:8317/v1"] }
}
```

Only `openai-responses` models on `openai-codex` and `xai` with an exact listed base URL qualify. Use canonical HTTP or HTTPS URLs on `127.0.0.1`, `[::1]` or `localhost` with a path, no trailing slash, credentials, query or fragment. An empty or malformed list disables the entire bridge. Use direct model configurations, not virtual models, URL-rewriting transports or redirecting gateways: Pi's header event identifies the selected model, not a final network destination.

- **npm:** Run `pi install npm:@pi-glue/cliproxy-affinity`. For native pi-subagents, append the absolute path to `dist/index.js` under the installed package to `subagents.defaultSubagentOnlyExtensions` in user settings. With Pi’s default user installation this is `~/.pi/agent/npm/node_modules/@pi-glue/cliproxy-affinity/dist/index.js`; expand `~` to your home directory. This lets foreground workers load the bridge without loading every extension.
- **Guided offline:** With matching discovery loaded, run `/glue install` in a parent session. Select the bridge and enter the release directory. When compatible Subagents is loaded the preview also offers the child default as part of the installation. Confirm only if you want both changes.
- **Local archive:** Extract the local archive and run `pi install /absolute/path/to/package`. For native Subagents, append `/absolute/path/to/package/dist/index.js` to `subagents.defaultSubagentOnlyExtensions` in user settings once. Keep any existing entries. Foreground children do not discover ambient extensions. No per-agent edits are needed.

Start a fresh session. With discovery installed, `/glue` shows whether the current model matches and the child default is set. This is a configuration check, not a proxy health check. If migrating a standalone hook, back it up outside extension discovery and replace its child default before loading this package. Do not run both.

## Limits and removal

The bridge adds `session-id` and, for a linked child, `x-codex-parent-thread-id`. It reads up to 16 KiB of the regular parent JSONL file at session start, uses only the session header ID, and ignores missing or invalid parents. IDs must be 1–128 characters in Pi's session ID format (ASCII letters or digits, with internal dots, underscores or hyphens). Explicit conflicting routing headers take precedence. The bridge does not change prompts, tools or `prompt_cache_key`. Other providers and direct endpoints keep Pi's normal behavior.

Agent or project overrides can replace the child default. Isolated workers without the parent plugin in their loaded inventory check Pi's configured installations at startup. If the bridge is a child default, keep exactly one identifiable, supported Subagents installation. Missing, unreadable, ambiguous or unsupported versions disable routing. Remove a stale child default when uninstalling Subagents. Extension restrictions, `--no-extensions`, external runners and model calls outside the Pi session hook are not covered. Ephemeral parents without a session file cannot provide a link. Different models, expired bindings and failover can use different accounts.

Set `cliproxyAffinity.enabled` to `false` and reload to suspend routing. To uninstall, remove the bridge's child entry before `pi remove npm:@pi-glue/cliproxy-affinity` (or `pi remove /absolute/path/to/package` for a local install), then restart before deleting the files. Retire the bridge once the native headers pass the same parent, child, resume and uncached-summary tests without it.
