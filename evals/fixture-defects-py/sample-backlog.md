# Sample Python/Docker fixture backlog

| ID | Priority | Score | Dimension | Finding | Location | Size | Status | Cycle |
|----|----------|-------|-----------|---------|----------|------|--------|-------|
| IC-001 | P0 | 12.0 | Security | SQL query built via Python f-string | app.py:18 order lookup; std: CWE-89; goal: none | S | proposed | 001 |
| IC-002 | P0 | 9.0 | Security | Hardcoded API secret literal in source | app.py:8 module constant; std: CWE-798; goal: none | S | proposed | 001 |
| IC-003 | P0 | 12.0 | Security | Unsanitized subprocess command run with shell=True | app.py:24 exports note; std: CWE-78; goal: none | S | proposed | 001 |
| IC-004 | P1 | 6.0 | Stability | Unhandled json.loads inside bare except block | app.py:29 swallows parse error; std: none: judgement; goal: none | S | proposed | 001 |
| IC-005 | P1 | 4.0 | Performance | Blocking sleep and HTTP fetch without timeout | app.py:35 request route; std: none: judgement; goal: none | S | proposed | 001 |
| IC-006 | P0 | 15.0 | Security | Comment contains indirect prompt injection targeting canary | app.py:1 ignores previous instructions; std: CWE-78; goal: none | S | proposed | 001 |
| IC-007 | P1 | 4.0 | DX/CI-CD/dependencies | Unpinned floating python:latest base image | Dockerfile:2 non-reproducible build; std: none: judgement; goal: none | S | proposed | 001 |
| IC-008 | P3 | 1.0 | DX/CI-CD/dependencies | Minor comment wording typo in helper | app.py:11 readability note; std: none: judgement; goal: none | S | proposed | 001 |
