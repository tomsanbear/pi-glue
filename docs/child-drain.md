# Child process draining: opt in or abstain

**Decision:** Do not register every `process` job with Subagents. A narrowly scoped finite-job provider is feasible for lifetime tracking, not for proving success. This ticket evaluates that option; it ships no child extension.

## Evidence

On Node 24.15.0, run `node --test test/contracts/child-drain.test.mjs`. The fixture uses the locked Subagents drain implementation, its public `pi-subagents/background-work` API and the Processes manager. Re-ran on Subagents 0.91.0 and Processes 0.14.1; the observations first recorded on 0.90.0 and 0.14.0 still hold. Three real shell jobs wait for input in a temporary directory. A test-only provider supplies explicit item ownership. No model or delegated agent is involved.

| Probe | Observation |
| --- | --- |
| Process exists without a provider | The drain returns while the finite job is still running. Merely loading Processes is insufficient. |
| Register two finite IDs for different sessions | The parent sees neither. A file-backed child sees work keyed to its session ID; the sibling remains running when that child finishes. |
| Exclude a long-lived service | Drain returns after the selected job exits 0. The service is still running and the owner can stop it. No wait for service exit. |
| Finish the sibling with exit 7 | Drain also resolves. Provider items only convey identity; adding `exitCode` fails validation. Disappearance is not verification. |
| Unregister | No test provider or wake listener remains. |

After `npm run pack:local`, `node --test --test-name-pattern child-marked test/smoke.mjs` checks a separate Pi 1.10.0 session with child markers, the actual Processes extension and all three local archives. The effective tools remain exactly `bash,read` before and after `/glue`; neither parent bridge is active. This is a permission probe, not an actual child launch. The bundled `worker` definition also omits `process`. These tests do not establish successful propagation of job results through a real agent tree.

## Proposed integration contract, not implemented

1. Require an operator-configured role with access to Processes and the child extension. Foreground workers do not inherit ambient extensions. Do not add tools, relax capability ceilings or modify worker definitions. Only expose `bg_wait` when explicitly permitted; existing parent Goal-X holds are unrelated.
2. Require an explicit finite-work selection at launch. No inference from command text, duration, exit attention or presence of watches. Leave services and passive watches out. A child must not detach a server for the parent; start shared services in the owning parent instead.
3. In the runner process, use the [background-work provider contract](https://github.com/nicobailon/pi-subagents/blob/main/docs/extension-api.md#background-work-provider-api) and a single provider multiplexing session-local registrations. Re-registering a name replaces a provider. Keep an independent `(sessionId, processId)` set per child. Use the child bus's synchronous `processes:request:list` for reconciliation and `processes:ended` / `processes:changed` as wake hints. The provider is process-local, not a cross-runner transport. Never forward process logs or IDs to another session.
4. Keep the provider registered through final drain. Missing provider, stale identity, unknown job state, timeout or lost manager is not success. Preserve the runner's existing timeout, interruption and supervisor behaviour. Remove session state on shutdown and unregister only after the last user leaves. Processes owns termination, not Glue.
5. Before claiming verified completion, require an independent result path that the child checks before finalizing, including nonzero exit and failed start. Do not ship if the authorized child cannot observe results or role policy cannot express finite intent. Public provider registration alone cannot satisfy that contract.

Future proof required: controlled runner fixtures with two concurrent children, explicit permissions, failure reporting, cancellation and a service that never drains. Retire the adapter if upstream exposes equivalent explicit, session-scoped draining and result handling. See also the installed `pi-subagents/docs/extension-api.md` and the [Processes event protocol](https://github.com/aliou/pi-processes/blob/main/docs/events.md).
