# pi-glue 0.1.0

Run `/glue` in an interactive Pi 1.10 session to inspect loaded plugin versions, missing prerequisites, ownership conflicts and live integration status. This package only reports local information. It does not install or enable anything.

Install this extracted directory with `pi install /absolute/path/to/package`, then start a fresh Pi session. Node 22.19+ required. Neither bridge requires this package. Load packaged directories, not individual entry files, so Pi can supply package provenance.
