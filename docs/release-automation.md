# Release automation proposal

**Design only.** The [source repository](https://github.com/tomsanbear/pi-glue) is public. Manual npm releases are separate from this proposal. No automated publisher, scheduled job or workflow is configured. Setting those up requires separate authorization and verification of package ownership, reviewer identities and registry support.

## Evidence and prerequisites

The local baseline is Pi 1.10.0, Goal-X 0.36.2, Subagents 0.90.0, Processes 0.14.0 and Node 24.15.0. `npm run verify` already checks the lockfile's installed inputs, compiles, tests, packs and smoke-tests local archives. `scripts/pack.mjs` emits `artifacts/SHA256SUMS`. Historical archives can coexist there: both discovery 0.1.0 and 0.2.0 appeared locally. Never glob `*.tgz` for promotion. The release set must come from reviewed package manifests, not directory contents.

`npm stage --help` on local npm 11.12.1 returned “Unknown command”. **Stop** if the selected CLI, registry or package policy cannot stage an exact tarball for separate human approval. Verify an explicit CLI pin and staging-only trusted publishing in a disposable authorized environment before implementation. Do not substitute `npm publish`, a dist-tag, or an automatically approved workflow. A prerelease tag still distributes public code. See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) and the selected CLI's staging documentation when provisioning.

## Proposed promotion pipeline

1. **Prepare locally.** Record a Ticketsplease release ticket and review an explicit list of package names, independent versions, public access, intended tags and source commit. Require a protected release ref resolving to that reviewed commit. Confirm identity for each package, not just the unscoped discovery package. Treat first-publication bootstrap as separate approval, never as part of a normal release.
2. **Build once in an unprivileged job.** Clean checkout; pin actions by full SHA, Node and npm versions. Use `npm ci --ignore-scripts` with the committed lock. Run the repository checks and build all four packages once. The discovery catalog pins hashes of all three bridge payloads, so a bridge byte change also needs a reviewed discovery version when distributing that pairing. Do not change bytes under an existing version. Verify any unchanged upstream archive matches the expected digest before reusing it.
3. **Seal the release set.** Require exactly one archive per selected name/version and the expected files (`package.json`, `dist/index.js`, `README.md`, `LICENSE` and `CHANGELOG.md` where declared). Reject mismatched manifest identities, extra dependencies/scripts or undeclared files. Produce a machine-readable manifest containing commit, release ref, build/run ID, tool versions, lockfile hash, and per-package name, version, filename, byte count, SHA-256, SHA-512 SRI and tag. Include the three bridge file-hash sets used by discovery. Store archives and manifest as an immutable artifact with an independently recorded digest. The approved manifest digest is the promotion identity, not a mutable branch or artifact name.
4. **Verify the sealed bytes.** A separate no-write job downloads by artifact ID and verifies the outer digest, manifest and every archive. Run `npm run smoke` on these files, not `npm run verify` again (it repacks). Confirm single-package isolation, approved-only guided install, negative cases and combined monitor rearming. The guided fixture must use release directories extracted from the same sealed archives. Compare repository and packaged versions. Fail closed on missing evidence or partial success.
5. **Stage only.** Require a release-environment reviewer to approve the exact digest and package set. Grant short-lived staging identity only to this protected job, bound to the approved repository/workflow and environment. No publishing credentials in builds, PRs or drift checks. Re-verify all bytes and registry state before staging. Serialize by package/version. No checkout of arbitrary refs, install scripts, rebuild, repack or direct publication. Record staging receipts per package with digest, run and expiry. Status is **staged**, not released.
6. **Human approval at the registry.** A maintainer compares the proposed package names, versions, tag, access, provenance, SHA-512 and manifest digest to the sealed evidence. Reject on mismatch. Approve changed bridges first, then discovery after their availability has been verified. A human can decline or let a stage expire. Never auto-approve, infer approval from CI success or publish a partial set as a complete release.
7. **Verify externally, read-only.** Following approval, query each exact version and dist-tag, compare `dist.integrity`, fetch the public archive, verify its length, SHA-256 and SHA-512 against the approved manifest, and run offline archive smokes in a fresh sandbox. Retry registry visibility failures only within a bounded window. Record receipts and checks in Ticketsplease. Mark the set **released** only after every required package and tag verifies. GitHub Issues are not release tracking.

## Failure decisions

| Condition | Required response |
| --- | --- |
| Ref moved, archive changed, artifact expired or provenance missing | Reject promotion. New immutable candidate, full gates and new review; never repackage mid-promotion. |
| Existing version matches exactly | Record as already verified. Do not restage. A conflicting digest stops the entire set. |
| Partial staging, lost response or expired approval | Inspect receipts and registry first. Resume only missing stages from the same sealed bytes after approval. Do not retry an unknown publication blindly. |
| Broken version already public | Halt dependent releases. Document impact and prepare a new patch version. Any deprecation or tag correction requires a separate decision. |
| Unsupported staging or unavailable reviewer | Keep artifacts local or staged. No direct-publish fallback. |

## Upstream drift is a separate lane

Propose a weekly read-only run on the default branch and a manual rerun by immutable commit. Use a separate job, artifact namespace and cache key; no release credentials, write access, promotion triggers or access to user settings. Keep the locked baseline mandatory for releases. Drift never rewrites the lockfile, expands gates, opens GitHub planning issues or turns a failing pinned run green.

Resolve candidate stable versions in isolated disposable workspaces, starting from a fresh baseline each time. Test one dimension at a time (Pi and its bundled peers together, Goal-X, Subagents, Processes), then latest together. Record the exact resolved dependency graph and any engine restrictions. Disable install scripts. Use temporary Pi homes, fake providers, synthetic jobs and no model network. Include an older incompatible release and an excluded-tool case. Distinguish an expected refusal outside the supported window from verified behaviour. A loader change that breaks a test-only private import is a fixture finding until the public packed contract fails too.

Report versions, capability differences, test results, baseline comparison and archived logs stripped of private data. Classify as supported regression, missing/new contract, native replacement candidate, test infrastructure failure or unchanged. Maintainers triage to Ticketsplease with a reproducer. A verified native replacement requires a retirement test before enabling the affected version. A scheduled failure is advisory; a confirmed supported defect can block its affected release by an explicit maintainer decision.

## Before enabling anything

Prove offline that the pipeline rejects a swapped tarball and a stale manifest, refuses missing review, survives a partially staged set without double publication, and cannot use drift artifacts for promotion. Then require explicit operator authorization for workflow setup and a supervised staging rehearsal. No such rehearsal is claimed here.
