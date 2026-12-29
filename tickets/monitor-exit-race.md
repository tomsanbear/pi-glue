---
id: monitor-exit-race
title: Distinguish a process that already exited from an invalid monitor target
status: done
priority: p2
dependencies: []
related: [monitor-rearm]
scopes: [processes, contracts, release, docs]
shared_scopes: [project/tickets]
paths: []
tags: [follow-up]
---
A short job can finish before glue_wait registers, while Pi still has its exit notification queued. In two observed races the exit preceded registration by about 3.4 s and 1.3 s. On the restarted 0.2.0 bridge, targeting a known exited process still returns ‘Select running processes with configured log watches.’ The generic error conflates an already satisfied dependency with a bad ID or missing watch. This is separate from the fixed peer rearm bug.

In packages/goal-processes/src/monitor.ts select/arm, distinguish terminal evidence from missing processes, absent watches, disabled attention and spent one-shots. For a confirmed exit return an actionable non-holding result; never infer success from absence or treat a failed exit as a successful job. Define any-of behaviour and preserve an unrelated valid hold when a replacement is refused.

Verify with a deterministic exit before arm, exit during admission, one completed member of a mixed set, unknown ID, spent watch and replacement under an existing hold. Assert no stranded busy count, extra checkpoint or stopped monitor. Exercise the packaged tool as well as the scheduler contract.
