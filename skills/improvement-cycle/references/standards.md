# Standards per dimension

Data verified 2026-11-20. Status: C = confirmed, U = unconfirmed. Read only the sections of your dimensions.

## Rules

- Standard value forms (exactly one per finding):
  - (a) a C-marked versioned ID: `ASVS v5.0.0-<ch>.<sec>.<req>`, `OWASP Top 10 2025 A01`, `CWE-79`, `WCAG 2.2 SC 1.1.1`, `CWV LCP`, `Scorecard Pinned-Dependencies`. Basis `standard`.
  - (b) `rule: <tool>/<rule-id>`, copied from tool output that is in the evidence. Basis `standard`.
  - (c) `practice: <name>`, only for names listed as practice here. A bare `OWASP ASVS v5.0.0` (no requirement ID) is also `practice`. Basis `practice`.
  - (d) the literal `none: judgement`. Basis `judgement`.
- Items marked "verify before citing" are never cited as fact: use `none: judgement`.
- Never audit against WCAG 3.0 (draft).
- Never invent IDs. Cite an ASVS requirement ID only if the requirement text was read in this session; otherwise cite `OWASP ASVS v5.0.0`.
- A standard not listed in the section of the finding's dimension is not allowed: use `none: judgement`. Exception: override-type findings (secret leak, data loss, main-flow crash, exploitable security) may cite Security IDs in any dimension.

## Performance

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| Core Web Vitals LCP (good <= 2.5 s, poor > 4 s, 75th percentile) | web.dev | https://web.dev/articles/defining-core-web-vitals-thresholds | C | `CWV LCP` |
| Core Web Vitals INP (good <= 200 ms, poor > 500 ms, 75th percentile) | web.dev | https://web.dev/articles/defining-core-web-vitals-thresholds | C | `CWV INP` |
| Core Web Vitals CLS (good <= 0.1, poor > 0.25, 75th percentile) | web.dev | https://web.dev/articles/defining-core-web-vitals-thresholds | C | `CWV CLS` |
| Backend latency or throughput | none | none | no established standard | `practice: project SLO (GOALS.md Success measure)` |

## Security

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| OWASP ASVS | 5.0.0 (30 May 2025) | https://owasp.org/www-project-application-security-verification-standard/ | C (version); chapter names U | requirement ID `ASVS v5.0.0-<ch>.<sec>.<req>` only if the text was read; else `practice: OWASP ASVS v5.0.0` |
| OWASP Top 10 | 2025 | https://owasp.org/Top10/2025/ | C: A01 Broken Access Control, A02 Security Misconfiguration, A03 Software Supply Chain Failures, A10 Mishandling of Exceptional Conditions; other categories: verify before citing | `OWASP Top 10 2025 A01` |
| CWE Top 25 | 2025 | https://cwe.mitre.org/top25/ | C: CWE-79, CWE-862, CWE-22, CWE-78 | `CWE-79` |
| CWE-89 SQL Injection | CWE | https://cwe.mitre.org/data/definitions/89.html | C (in Top 25 2025) | `CWE-89` |
| CWE-918 Server-Side Request Forgery | CWE | https://cwe.mitre.org/data/definitions/918.html | C (in Top 25 2025) | `CWE-918` |
| CWE-798 Use of Hard-coded Credentials | CWE | https://cwe.mitre.org/data/definitions/798.html | C (not in Top 25 2025) | `CWE-798` |
| CWE-532 Insertion of Sensitive Information into Log File | CWE | https://cwe.mitre.org/data/definitions/532.html | C (not in Top 25 2025) | `CWE-532` |
| CWE-306 Missing authentication for a critical function | CWE | https://cwe.mitre.org/data/definitions/306.html | C (ID only); official name wording differs between sources, name U | `CWE-306` (ID only, no name) |
| CVSS | v4.0 | https://www.first.org/cvss/v4.0/specification-document | C; severity bands U (verify before citing) | `practice: CVSS v4.0` |

## Stability

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| SRE SLI/SLO/error budget | Google SRE book | https://sre.google/sre-book/table-of-contents/ | practice | `practice: SRE SLI/SLO/error budget` |
| SRE four golden signals | Google SRE book | https://sre.google/sre-book/table-of-contents/ | practice | `practice: SRE four golden signals` |
| Well-Architected frameworks | vendor | none | vendor framework, practice only | `practice: <framework name>` |

## New features

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| none: no established standard; the criterion is GOALS.md only | none | none | none | `none: judgement` (always; a goal link is mandatory) |

## UI

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| W3C Design Tokens Format Module | 2025.10, Community Group report, not Standards Track | https://www.w3.org/community/reports/design-tokens/CG-FINAL-format-20251028/ | practice | `practice: W3C Design Tokens Format Module 2025.10` |
| Anything else (spacing, visual consistency) | none | none | none | `none: judgement` |

## UX & accessibility

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| WCAG 2.2 (W3C Recommendation) SC 1.1.1, 1.3.1, 3.3.2, 2.1.1, 2.4.7, 2.4.11 | 2.2 | https://www.w3.org/TR/WCAG22/ | C | `WCAG 2.2 SC 1.1.1` |
| WCAG 2.2 SC 1.4.3 Contrast (Minimum), AA: 4.5:1 normal text, 3:1 large text (18 pt, or 14 pt bold) | 2.2 | https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html | C, verified 2026-11-20 via w3.org Understanding | `WCAG 2.2 SC 1.4.3` |
| WCAG 2.2 SC 2.5.8 Target Size (Minimum), AA: 24x24 CSS px, five exceptions | 2.2 | https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html | C, verified 2026-11-20 via w3.org Understanding | `WCAG 2.2 SC 2.5.8` |
| Any other WCAG SC | 2.2 | https://www.w3.org/TR/WCAG22/ | verify before citing | `none: judgement` |
| Nielsen usability heuristics (a heuristic, not a standard) | 10 heuristics | https://www.nngroup.com/articles/ten-usability-heuristics/ | practice | `practice: Nielsen heuristic <n>` |

## Code quality & tests

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| Tool rule IDs from linters, analyzers, test runners | per tool | tool output | C when copied from output in the evidence | `rule: <tool>/<rule-id>` (preferred) |
| ISO/IEC 25010 characteristic names (paywalled) | 2023 | https://www.iso.org/standard/78176.html | U (names only as labels) | `practice: ISO 25010 <characteristic>` |
| Thresholds such as cyclomatic complexity <= 10 | none | none | convention | `practice: convention` |

## DX/CI-CD/dependencies

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| OpenSSF Scorecard: Branch-Protection, Pinned-Dependencies, Token-Permissions | current | https://github.com/ossf/scorecard/blob/main/docs/checks.md | C; other checks: verify before citing | `Scorecard Pinned-Dependencies` |
| SLSA | v1.2 | https://slsa.dev/spec/v1.2/ | C; Build L1-L3 details: verify before citing | `practice: SLSA v1.2` |
| DORA metrics (no numeric bands) | current | https://dora.dev/guides/dora-metrics/ | practice | `practice: DORA <metric name>` |

## Observability & ops

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| OpenTelemetry semantic conventions | specification | https://opentelemetry.io/docs/specs/semconv/ | C; attribute names: verify before citing | `practice: OpenTelemetry semantic conventions` |
| Twelve-Factor App | n/a | https://12factor.net/ | practice | `practice: Twelve-Factor` |
| Kubernetes probes | n/a | none | practice | `practice: Kubernetes probes convention` |
