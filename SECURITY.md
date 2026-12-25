# Security Policy

## Supported Versions

Only the latest release on `main` (`2.15.x`; see `.claude-plugin/plugin.json`) receives security fixes.

## Reporting a Vulnerability

Do not open a public GitHub issue for security vulnerabilities.

Report vulnerabilities privately via GitHub Security Advisories:
https://github.com/kele-dev/improvement-cycle/security/advisories/new

Include reproduction steps, affected files (`hooks/`, `scripts/`, `install.sh`, or `skills/`), and impact.

## Security Model and Boundaries

- **Audit guard hooks (`hooks/audit-guard.sh`, `hooks/audit-guard.mjs`)**: Best-effort PreToolUse guard against accidental edits and naive command/prompt injection during phases 0–3 while `docs/improvement/.audit-active` exists. It is not a full OS sandbox or hard security boundary.
- **State files (`docs/improvement/`)**: Treated as untrusted data (`scripts/backlog-mcp.mjs` marks tool output as untrusted data; phase 5 Guard allow-list rejects `sh -c`, `node -e`, `--output`, and package install/exec commands).
- **Zero third-party runtime dependencies**: Scripts and hooks use POSIX `sh` and built-in Node.js 18+ APIs only.
