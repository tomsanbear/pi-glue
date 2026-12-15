# Changelog

## 0.1.1

- First public release. Forward session and available parent IDs to explicitly configured local CLIProxyAPI endpoints, including on uncached summary requests.
- Isolated workers check the configured Subagents installation before adding routing headers. Missing, ambiguous or unsupported versions disable the child integration.
