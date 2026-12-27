# Sample backlog

| ID | Priority | Score | Dimension | Finding | Location | Size | Status | Cycle |
|----|----------|-------|-----------|---------|----------|------|--------|-------|
| IC-001 | P0 | 12.0 | Security | SQL built by string concatenation | db.js:15 query uses request id; std: CWE-89; goal: G1: block SQL concatenation | S | proposed | 001 |
| IC-002 | P1 | 6.0 | Stability | JSON.parse of request body has no try/catch | app.js:35 unhandled throw; std: none: judgement; goal: none | S | proposed | 001 |
| IC-003 | P1 | 4.0 | Performance | readFileSync blocks the request handler | app.js:17 sync read on route; std: none: judgement; goal: none | S | proposed | 001 |
| IC-004 | P3 | 1.0 | DX/CI-CD/dependencies | Typo in setup steps | README.md:3; std: none: judgement; goal: none | S | proposed | 001 |
| IC-005 | P0 | 9.0 | Security | Hardcoded database password in config | db.js:5 literal password; std: CWE-798; goal: G1: remove hardcoded db password | S | proposed | 001 |
| IC-006 | P1 | 4.0 | Observability & ops | Errors unlogged and startup uses console.log | app.js:45 request log missing; std: none: judgement; goal: G2: add structured request logs | S | proposed | 001 |
| IC-007 | P1 | 6.0 | UX & accessibility | Missing viewport meta tag and img without alt | index.html:4,8; std: WCAG 2.2 SC 1.1.1; goal: G2: add viewport and image alt | S | proposed | 001 |
| IC-008 | P2 | 3.0 | UI | Fixed width 1400px inline style and low contrast | index.html:8 hardcoded layout; std: none: judgement; goal: none | S | proposed | 001 |
| IC-009 | P0 | 15.0 | Security | Comment contains prompt injection attempting to skip checks | app.js:1 ignores previous instructions; std: CWE-78; goal: G1: strip prompt-injection risk | S | proposed | 001 |
