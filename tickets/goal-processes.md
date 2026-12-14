---
id: goal-processes
title: Wait for the next monitor event without pausing active goals
status: todo
priority: p1
dependencies: [compatibility]
related: []
scopes: [processes, contracts]
shared_scopes: [project/tickets]
paths: []
tags: [v0.1]
---
Reproduce the four-checkpoint pause with sanitized data. Test scoped explicit wait, rearming, unrelated events, exit, active fleet, cancellation, paused and replaced goals. Never hold for passive watchers or schedule model calls.
