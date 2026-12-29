# Changelog

## 0.3.4

- Recognize Pi 1.12.0, Goal-X 0.39.4 and Processes 0.15.0. The guided installer now verifies affinity 0.1.3, goal-subagents 0.1.2 and goal-processes 0.2.2.

## 0.3.3

- Admit Goal-X 0.36.0–0.39.2, Subagents 0.91.0 and Processes 0.14.1. Releases outside that inspected window stay inactive.
- Affinity eligibility is Subagents 0.90.0 or 0.91.0 when that package is loaded.

## 0.3.2

- `/glue` reports whether CLIProxyAPI session routing is active, which compatibility checks apply and whether the child extension default is set.
- `/glue install` can install the optional affinity bridge and show the child settings change before confirmation. Discovery itself never changes model requests.
- The offline installer verifies the release files for Processes 0.2.0, Affinity 0.1.1 and Subagents 0.1.0, including changelogs where supplied.

## 0.2.0

- Added local diagnostics and guided offline installation for the two Goal-X bridges.
