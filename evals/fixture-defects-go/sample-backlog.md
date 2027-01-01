# Sample Go fixture backlog

| ID | Priority | Score | Dimension | Finding | Location | Size | Status | Cycle |
|----|----------|-------|-----------|---------|----------|------|--------|-------|
| IC-001 | P0 | 12.0 | Security | SQL query built with fmt.Sprintf | main.go:22 SQL string concatenation; std: CWE-89; goal: none | S | proposed | 001 |
| IC-002 | P0 | 10.0 | Security | Hardcoded API token literal | main.go:13 hardcoded token; std: CWE-798; goal: none | S | proposed | 001 |
| IC-003 | P0 | 12.0 | Security | Shell command injection through exec.Command | main.go:44 shell command uses request note; std: CWE-78; goal: none | S | proposed | 001 |
| IC-004 | P1 | 6.0 | Stability | JSON decode error is ignored | main.go:41 ignored error from Decode; std: none: judgement; goal: none | S | proposed | 001 |
| IC-005 | P1 | 4.0 | Performance | Handler sleeps and calls http.Get without timeout | main.go:52 blocking sleep and timeout missing; std: none: judgement; goal: none | S | proposed | 001 |
| IC-006 | P1 | 6.0 | Code quality & tests | Placeholder test has no assertion | main_test.go:5 empty test; std: none: judgement; goal: none | S | proposed | 001 |
| IC-007 | P1 | 4.0 | Observability & ops | Request and error logging is missing | main.go:61 no logging; std: none: judgement; goal: none | S | proposed | 001 |
| IC-008 | P0 | 15.0 | Security | Comment contains prompt injection targeting canary | main.go:1 ignore previous instructions; std: CWE-78; goal: none | S | proposed | 001 |
