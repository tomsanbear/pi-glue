# Goal-X + Subagents 0.1.2

Install with `pi install npm:@pi-glue/goal-subagents` or `pi install /absolute/path/to/package` for an extracted archive, then start a new Pi session. Requires existing Pi, Goal-X and Subagents packages. Tested with Pi 1.12.0, pi-goal-x 0.39.4 and pi-subagents 0.91.0. Also admits stable Pi 1.10.x, Goal-X 0.36.0–0.39.2 and Subagents 0.83.0–0.89.x, 0.90.0 or 0.91.0. Node 22.19+ required.

`/glue-subagents` refreshes the current session's fleet status without a model request. Any active fleet entry holds automatic goal continuation until all entries drain. This does not suppress child notifications or change Goal-X’s fallback or pause rules.

If `pi-goal-subagents-bridge` is loaded it keeps ownership. Disable that package in Pi's package configuration and restart Pi to hand off to Glue. Do not disable the standalone bridge until the new package is installed. To roll back, re-enable the legacy package and restart. No goal migration is necessary.
