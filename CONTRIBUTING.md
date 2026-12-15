# Working on pi-glue

Use [Ticketsplease](ticketsplease.toml) for planning, dependencies, ownership, status and verification notes. GitHub Issues are for bug reports, not a second project board. For an accepted report, link its URL in a ticket and link the verified fix back to the reporter. Keep private session data out of issues and fixtures.

## Local verification

Use Node 22.19+ (tested on 24.15.0), npm and Ticketsplease 0.18.0. From the repository root:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run verify
tkt doctor
tkt rollup --tag v0.1
```

`npm run check` runs TypeScript, Biome, unit and real scheduler/RPC contract tests, then ticket lint. `npm run pack:local` bundles each extension with only the shared code it uses, inspects each archive and writes four installable directories, `.tgz` files and `SHA256SUMS` under `artifacts/`. `npm run smoke` tests the archives from that build; `npm run verify` runs all three stages in order. `npm run format` applies Biome fixes.

Smoke tests use temporary homes, an offline npm install and Pi RPC with a scripted faux provider. Only test-owned goals and a temporary marker-driven monitor are created. They do not delegate any work or send paid model requests. The isolated contract tests import fixture implementations to exercise real scheduler and RPC behaviour; shipped extensions use only public APIs. The build rejects imports from sibling packages or bundled external implementations.

## Work tracking

`tkt rollup --tag backlog` shows the four post-0.1 deliverables. See the [child drain evaluation](docs/child-drain.md), [guided installation](README.md#guided-local-installation), [additional bridge decisions](docs/integration-candidates.md) and [release design](docs/release-automation.md). Use `tkt rollup --tag follow-up` for new work, not the status of the original tickets. `tkt tracks` describes dependency-ready work and scope conflicts. Claim a ticket before implementation, use a `tkt/<id>` branch and run `tkt guard tkt/<id>` against `main` before merging. Add verification evidence to the ticket. A scope escape needs a corrected declaration and another guard check, not a bypass.

For compatibility changes, provide a minimal failing case, supported public contracts, scoped version gates, a case that must stay inactive, and a reason to retire the workaround. Keep [COMPATIBILITY.md](COMPATIBILITY.md) explicit about which combinations actually ran. Do not commit archives, generated bundles or personal Pi state. Verification never publishes. For an approved manual release, publish the verified archives of changed bridges before discovery, then compare the public downloads and `latest` tags with the tested release. Do not republish unchanged packages.
