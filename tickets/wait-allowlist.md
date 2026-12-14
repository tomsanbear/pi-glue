---
id: wait-allowlist
title: Report disabled glue_wait in restricted Pi sessions
status: done
priority: p0
dependencies: [release]
related: []
scopes: [processes, release, docs]
shared_scopes: [project/tickets]
paths: []
tags: [v0.1]
---
Keep tool selection authoritative. Verify with a packed isolated Pi session allowing process and update_goal but excluding glue_wait. Diagnostics must state the reason and leave the effective tools unchanged.
