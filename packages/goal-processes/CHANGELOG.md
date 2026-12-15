# Changelog

## 0.2.0

- After a peer message wakes a waiting session, `glue_wait` can repeat the same wait or replace it. An invalid replacement preserves the original wait.
- Agents can inspect or cancel a wait with `action: "status"` or `action: "cancel"` without stopping the monitored processes.

## 0.1.0

- Added explicit Goal-X waits for selected process exits and log matches.
