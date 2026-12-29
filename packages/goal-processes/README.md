# Goal-X + Processes 0.2.2

Install with `pi install npm:@pi-glue/goal-processes` or `pi install /absolute/path/to/package` for an extracted archive, then start a fresh session. Tested on Pi 1.12.0 with pi-goal-x 0.39.4 and @aliou/pi-processes 0.15.0. Also admits stable Pi 1.10.x, Goal-X 0.36.0–0.39.2 and Processes 0.14.0–0.14.1. Prefer Processes 0.15.0 to avoid duplicate model input. Node 22.19+ required. Pi's tool selection must allow `process`, `update_goal` and `glue_wait`. Glue never expands the allowlist. The upstream extensions are not included.

When an active goal has no other work, the agent can call `glue_wait` alone with `{"targets":[{"id":"proc_example","watch":0}]}`. Use a real process ID. Omit `watch` to accept any eligible match on that process. The first selected match or process exit releases the hold. A peer message can wake the agent without releasing it. If work still depends on a monitor, repeat the same targets or send the complete replacement set. Both end the turn. An invalid replacement leaves a valid existing wait intact. Passive monitors never hold a goal.

`glue_wait` also accepts `{"action":"status"}` to show the current state, goal and targets or `{"action":"cancel"}` to release the hold. Omit targets for these operations. Both continue the turn without stopping monitors. `/glue-cancel` releases the hold without stopping the monitors; an active goal can continue immediately.

Use normal Goal-X scheduling, not strict execution contracts. Pausing a goal does not disable native process notifications. Choose context notifications for scheduler-controlled work; turn notifications can still start a Pi run independently. Goal-X retains its 60-minute fallback. Cancel an outstanding hold before changing goal focus.
