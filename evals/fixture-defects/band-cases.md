# Band cases

Valid rows for `backlog-band-consistency` in check-skill.sh. Every row must match its band.

| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |
|----|-----|-------|-----------|-------|----------|--------|--------|-------|
| IC-101 | P0 | 9.0 | Security | Raw SQL built from request id | db.js:5 | S | proposed | 001 |
| IC-102 | P1 | 6.0 | Stability | JSON.parse of request body has no try/catch | app.js:12 | S | proposed | 001 |
| IC-103 | P1 | 9.0 | Performance | Hot loop in request handler | app.js:9 | M | proposed | 001 |
| IC-104 | P2 | 2.5 | UX & accessibility | Icon button without label | index.html:4 | S | proposed | 001 |
| IC-105 | P3 | 1.0 | DX/CI-CD/dependencies | Typo in setup steps | README.md:3 | S | proposed | 001 |
| IC-106 | P2 | 5.0 | New features | Export to CSV (capped at P2) | evals/README.md:42 | M | proposed | 001 |
| IC-107 | P0 | 2.0 | Observability & ops | Secret written to logs | app.js:20; override: secret leak, needs investigation; std: none: judgement; goal: baseline safety | S | proposed | 001 |
| IC-108 | P2 | 3.0 | Code quality & tests | Flaky test; deferred twice | tests/x.js:1; deferred twice | S | deferred | 001 |
| IC-109 | P1 | 6.0 | Stability | Blocked open item checked for band consistency | app.js:30 | S | blocked | 001 |
| IC-110 | P1 | 6.0 | New features | Add CSV export required by goal target | routes/export.js:12; std: none: judgement; goal: G2: CSV export | M | proposed | 001 |
| IC-112 | P1 | 9.0 | Stability | Retry policy needs investigation | app.js:27; needs investigation; std: none: judgement; goal: none | S | proposed | 001 |
