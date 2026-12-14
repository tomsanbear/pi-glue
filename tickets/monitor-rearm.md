---
id: monitor-rearm
title: Make monitor waits idempotent, replaceable and inspectable
status: done
priority: p2
dependencies: []
related: []
scopes: [processes, contracts, docs, release]
shared_scopes: [project/tickets]
paths: []
tags: [follow-up]
---
A peer message can wake a waiting session without consuming the hold. Repeating the same wait must terminate successfully. Validate replacements atomically, preserve a valid old hold on refusal, expose status and cancellation to agents, and document the wake lifecycle.
Verification: reproduced the original peer-wake refusal, then caught stale holds on strict-mode/session changes. Scheduler tests cover candidate and old events during admission, aborted swaps, focus loss and 60-minute fallback. Packed Pi RPC exercises peer turns, repeat, replace, status and cancel. npm run verify: 39 unit/contract and 12 smoke tests passed; tkt doctor clean.
