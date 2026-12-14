---
id: monitor-smoke
title: Make monitor stimuli deterministic in the combined offline archive test
status: done
priority: p2
dependencies: []
related: []
scopes: [release]
shared_scopes: [project/tickets]
paths: []
tags: [verification]
---
Final run proc_f270: 33/33 contracts passed but combined RPC timed out after settling with an armed monitor. Isolate stimulus generation from watch delivery, retain native/context rearm assertions and rerun the full gate.
