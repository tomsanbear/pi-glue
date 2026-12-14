---
id: child-result-proof
title: Prove explicit child result handling before implementing finite-work draining
status: todo
priority: p2
dependencies: [child-drain]
related: []
scopes: [contracts, subagents, processes]
shared_scopes: [project/tickets]
paths: []
tags: [follow-up]
---
Use isolated runner fixtures to establish how authorized children observe failure before finalization. Require concurrent ownership, nonzero exit, service exclusion, cancellation and no permission changes. Do not ship a provider based only on disappearance.
