---
id: goal-x-0-39
title: Admit current Goal-X, Subagents and Processes
status: done
priority: p1
dependencies: []
related: []
scopes: [core, discovery, affinity, contracts, docs, workspace, release]
shared_scopes: [project/tickets]
paths: []
tags: [follow-up]
---
## Outcome

Admit the installed upstreams after the public contracts still hold: Goal-X 0.36.0–0.39.2 (verified 0.39.2), Subagents through 0.91.0, Processes 0.14.0–0.14.1. Keep uninspected releases inactive. Publish the changed bridges and discovery, then install them.

## Contracts checked

- Goal-X `pi-goal:busy` and host RPC v1 `snapshot`/`settings` are unchanged from 0.36.2 through 0.39.2. Quiet hours and budget pauses are additional holds, not a replacement.
- Subagents RPC v1 still advertises fleet v1 and the five lifecycle events at 0.91.0. The tool split is not used.
- Processes 0.14.1 only changes process-group stop. The list and notification protocol is unchanged.
- Affinity still keys off `defaultSubagentOnlyExtensions`, which 0.91.0 still documents. Admit 0.90.0 and 0.91.0 only.

## Inactive cases

Goal-X 0.35.x, 0.36.5, 0.39.3, 0.40.0 and prereleases. Subagents below 0.83.0, 0.91.1 and 0.92.0. Processes other than 0.14.0 and 0.14.1.
