# Additional bridge decisions

**No additional runtime integration qualifies at this baseline.** Require a failure reproduced on an admitted pair, a public way to fix it without changing permissions, and a test that tells Glue when to stop intervening. Sources below are upstream documentation shipped with the pinned packages, not a survey of all Pi extensions. The local checks run on Pi 1.10.0 and Subagents 0.90.0 without remote services.

## Duplicate `bg_wait` registrations — use the upstream setting

- **Reported failure:** two extensions register the same tool name. Subagents documents startup failures and added `waitTool.name` in [0.85.0](https://github.com/nicobailon/pi-subagents/blob/main/CHANGELOG.md). A minimal historical reproducer is Subagents plus another extension registering `bg_wait`, both at defaults.
- **Public remedy:** configure a distinct name using [Subagents waitTool](https://github.com/nicobailon/pi-subagents/blob/main/docs/configuration.md#waittool) and explicitly list that name where a worker is permitted to use it. Never edit another plugin's settings automatically.
- **Verified:** after packing, `node --test --test-name-pattern 'candidate evaluation' test/smoke.mjs` compares two fresh offline Pi sessions in one temporary home. Changing the fixture setting to `fleet_wait` replaced only `bg_wait`; `glue_wait` and fleet RPC still worked. We tested the remedy, not an old host's startup failure.
- **Decision:** the native rename is the retirement condition and is already present. Do not intercept registrations, silently rename tools or backport to old versions. Reopen only for a reproducible collision despite distinct configured names.

## Saved-session background work disappears — native identity matching

- **Reported failure:** in a saved session, register a job using `getSessionId()` and wait via a session file identity. Older releases missed the job. The [0.83.0 changelog](https://github.com/nicobailon/pi-subagents/blob/main/CHANGELOG.md) records the fix for external providers such as surf-cli and pi-agent-wait.
- **Public contract:** [background-work providers](https://github.com/nicobailon/pi-subagents/blob/main/docs/extension-api.md#background-work-provider-api) supply stable IDs and owner session IDs. No need to duplicate items under both identity forms.
- **Verified:** `node --test test/contracts/child-drain.test.mjs` uses a file-path current session and a distinct owner ID. The real drain waited for the ID-owned job, not the parent or sibling. This is an isolated identity probe, not a test of either external extension.
- **Decision:** support for both identity forms satisfies the retirement criterion on the tested version. Do not add a proxy registry. Distinguish the separate [exit-result limitation](child-drain.md) tracked by `child-result-proof`.

## Inactive tool mistaken for replacement — upgrade, don't enable tools

- **Reported failure:** [Subagents #3296](https://github.com/nicobailon/pi-subagents/issues/3296), described in the installed 0.89.1 changelog: 0.89.0 with a strict child list and an intentionally inactive extension tool such as `web_enable` failed preflight. A different case is an extension replacing active tools entirely, which should still fail.
- **Public evidence:** Pi's `getAllTools()` and `getActiveTools()` distinguish registration from activation. The [child tool selection contract](https://github.com/nicobailon/pi-subagents/blob/main/docs/agents.md#tool-and-extension-selection) gives the role, not Glue, authority over access. No supported API identified for safely replacing preflight.
- **Decision:** upstream reports the false positive fixed in 0.89.1. Upgrade rather than widening permissions. The packed `restricted allowlist` and `child-marked` probes verify Glue abstains; they do not reproduce the original third-party combination. Require a current failing fixture and upstream-supported hook before reconsidering this case.

No new implementation tickets are warranted for these three cases. Reassess on new evidence rather than introducing permanent compatibility code for resolved failures.
