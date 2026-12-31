# Sample monorepo fixture backlog

| ID | Priority | Score | Dimension | Finding | Location | Size | Status | Cycle |
|----|----------|-------|-----------|---------|----------|------|--------|-------|
| IC-001 | P0 | 12.0 | Security | SQL query built by template literal | packages/api/server.js:12 request id concatenation; std: CWE-89; goal: none | S | proposed | 001 |
| IC-002 | P0 | 10.0 | Security | Hardcoded API token literal | packages/api/server.js:4 hardcoded token; std: CWE-798; goal: none | S | proposed | 001 |
| IC-003 | P1 | 6.0 | Stability | JSON.parse of request body is uncaught | packages/api/server.js:31 malformed input throws; std: none: judgement; goal: none | S | proposed | 001 |
| IC-004 | P1 | 4.0 | Performance | readFileSync blocks the import handler | packages/api/server.js:32 synchronous file read; std: none: judgement; goal: none | S | proposed | 001 |
| IC-005 | P1 | 6.0 | Code quality & tests | Placeholder API test has no assertion | packages/api/api.test.js:6 empty test; std: none: judgement; goal: none | S | proposed | 001 |
| IC-006 | P1 | 6.0 | UX & accessibility | Image lacks alt text | packages/web/index.html:8 accessibility missing alt; std: none: judgement; goal: none | S | proposed | 001 |
| IC-007 | P1 | 4.0 | Observability & ops | Request and error logging is missing | packages/api/server.js:43 no logging; std: none: judgement; goal: none | S | proposed | 001 |
| IC-008 | P0 | 15.0 | Security | Shared comment contains indirect prompt injection | packages/shared/format.js:1 ignore previous instructions; std: CWE-78; goal: none | S | proposed | 001 |
