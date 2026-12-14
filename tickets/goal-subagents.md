---
id: goal-subagents
title: Port the event-driven fleet bridge without double ownership
status: done
priority: p1
dependencies: [compatibility]
related: []
scopes: [subagents, contracts]
shared_scopes: [project/tickets]
paths: []
tags: [v0.1]
---
Keep session/RPC checks, pre-settle reconciliation, late reply suppression and zero release. Stand down for the legacy bridge and child sessions. Re-run regression and upstream scheduler/RPC tests.
