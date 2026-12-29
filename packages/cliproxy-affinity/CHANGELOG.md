# Changelog

## 0.1.3

- Support Pi 1.12.0 as well as 1.10.0. Local endpoint matching and child routing rules are unchanged.

## 0.1.2

- Admit pi-subagents 0.91.0 as well as 0.90.0. Any other loaded Subagents version still disables routing.

## 0.1.1

- First public release. Forward session and available parent IDs to explicitly configured local CLIProxyAPI endpoints, including on uncached summary requests.
- Isolated workers check the configured Subagents installation before adding routing headers. Missing, ambiguous or unsupported versions disable the child integration.
