# Load tests

k6 scripts run in a container next to the application. Metrics go to Prometheus and appear on a Grafana dashboard.
The decision and the first results are in [ADR 0021](../docs/adr/0021-load-tests-with-k6.md).

Run the commands from PowerShell. In Git Bash, `/loadtest/...` is rewritten into a Windows path, so put
`MSYS_NO_PATHCONV=1` in front of each command.

```powershell
docker compose --profile app up -d --wait                         # the application
docker compose --profile app --profile loadtest up -d prometheus grafana

# Anonymous visitors (about 2 minutes)
docker compose --profile app --profile loadtest run --rm k6 run --tag testid=browse /loadtest/browse.js

# Citizens submitting tax certificates: 5 a second for 1 minute (SUBMIT_RATE changes the rate).
# Every iteration creates a real request: use a database you can reset.
docker compose --profile app --profile loadtest run --rm -e SUBMIT_RATE=8 k6 run --tag testid=submit /loadtest/submit.js
```

Open the dashboard at http://localhost:3000 (anonymous, read-only) and pick the run in **Test run**. k6 also
prints a summary. A run whose thresholds fail ends with exit code 99.

| Script | Load | Thresholds |
|---|---|---|
| `browse.js` | up to 50 visitors, catalog + figures + open jobs | p95 < 500 ms per page, < 1% failed |
| `submit.js` | constant rate, draft + ID upload + submit | submit p95 < 1.5 s, < 1% failed, > 99% checks |

Run on a warm JVM: the first run after case-service starts is slower while the code is compiled.
