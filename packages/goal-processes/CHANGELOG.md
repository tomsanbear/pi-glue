# Changelog

## 0.2.2

- Report a process that already exited before or during registration. Continue the current run without replacing an unrelated hold.
- Support Pi 1.12.0, Goal-X 0.39.4 and Processes 0.15.0. Upgrade Processes to stop duplicate notifications reaching the model.

## 0.2.1

- Admit Goal-X 0.36.0–0.39.2 and pi-processes 0.14.0 or 0.14.1. The wait still uses host RPC v1 and `pi-goal:busy`.

## 0.2.0

- After a peer message wakes a waiting session, `glue_wait` can repeat the same wait or replace it. An invalid replacement preserves the original wait.
- Agents can inspect or cancel a wait with `action: "status"` or `action: "cancel"` without stopping the monitored processes.

## 0.1.0

- Added explicit Goal-X waits for selected process exits and log matches.
