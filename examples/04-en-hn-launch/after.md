# Show HN: CronDiff, a single-binary diff monitor for cron stdout and exit codes

CronDiff records stdout and exit codes from scheduled jobs in local SQLite and alerts when output shape or exit status diverges from prior runs.

## How it works

You wrap an existing crontab command with the CronDiff Go binary on Linux or macOS. On a 500KB job log, median diff comparison takes 18ms. I ran it across 42 cron jobs over 14 days to catch silent truncation and empty-output regressions.

## License and hosting

The binary and local storage engine are Apache-2.0. Optional hosted webhook and email alerting starts at $12 per month.
