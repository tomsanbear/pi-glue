---
id: process-notification-duplicates
title: Track upstream pi-processes dual delivery and test for one model-visible message per event
status: done
priority: p1
dependencies: []
related: [monitor-smoke]
scopes: [contracts, release, docs]
shared_scopes: [project/tickets]
paths: []
tags: [follow-up, upstream]
---
Reproduced after restarting Pi 1.10.0 with @aliou/pi-processes 0.14.0 and @pi-glue/goal-processes 0.2.0: start one process waiting on stdin, close stdin, observe two identical success messages for the same exit. Earlier trace: 34 distinct events, 34 duplicate pairs. One log match and a later exit are legitimately different events.

Upstream aliou/pi-processes commit acac588, extensions/processes/notification-sender.ts sends pi-processes:notification and ad-process:notification. The latter uses display:false and triggerTurn:false. Pi convertToLlm still converts both custom messages to user content. A direct sender → converter probe yielded two equal messages, only one requesting a turn. This is not evidence of two process executions or two provider calls.

Track the producer fix upstream: emit one model-visible notification and retain rendering of historical messages. Avoid suppressing arbitrary Pi custom messages or adding another dispatcher to Glue. Add a pending or version-gated integration regression that inspects actual model input rather than just the bus or displayed events. Verify success, crash, log match, repeated legitimate matches and context-only delivery, including without Glue. Record the first fixed upstream version and rerun the packaged checks.
