# Standards per dimension

Data verified 2026-11-20. Status: C = confirmed against the primary source, U = unconfirmed (names or details from secondary sources), practice = vendor or community guidance cited by name only, convention = widely used rule of thumb, verify = verify before citing (never cited as fact; use none: judgement), none = no standard. Read only the sections of your dimensions.

## Rules

- Standard value forms (exactly one per finding):
  - (a) a C-marked versioned ID: `ASVS v5.0.0-<ch>.<sec>.<req>`, `OWASP Top 10 2025 A01`, `CWE-79`, `WCAG 2.2 SC 1.1.1`, `CWV LCP`, `Scorecard Pinned-Dependencies`, `OTel http.server.request.duration`, `OTel db.client.operation.duration`. Basis `standard`. The lists of examples are illustrative; the section tables are authoritative for what is citable.
  - (b) `rule: <tool>/<rule-id>`, copied from tool output that is in the evidence. Basis `standard`.
  - (c) `practice: <name>`, only for names listed as practice here. A bare `OWASP ASVS v5.0.0` (no requirement ID) is also `practice`. Basis `practice`.
  - (d) the literal `none: judgement`. Basis `judgement`.
- Items marked "verify before citing" are never cited as fact: use `none: judgement`.
- Never audit against WCAG 3.0 (draft).
- Never invent IDs. Cite an ASVS requirement ID only if the requirement text was read in this session; otherwise cite `OWASP ASVS v5.0.0`.
- A standard not listed in the section of the finding's dimension is not allowed: use `none: judgement`. Exception: override-type findings (secret leak, data loss, main-flow crash, exploitable security) may cite Security IDs in any dimension.
- U rows are cited only in the form their Cite as cell gives (usually practice: or a label); never as a versioned ID.

## Performance

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| Core Web Vitals LCP (good <= 2.5 s, poor > 4 s, 75th percentile) | web.dev | https://web.dev/articles/defining-core-web-vitals-thresholds | C | `CWV LCP` |
| Core Web Vitals INP (good <= 200 ms, poor > 500 ms, 75th percentile) | web.dev | https://web.dev/articles/defining-core-web-vitals-thresholds | C | `CWV INP` |
| Core Web Vitals CLS (good <= 0.1, poor > 0.25, 75th percentile) | web.dev | https://web.dev/articles/defining-core-web-vitals-thresholds | C | `CWV CLS` |
| OpenTelemetry semconv `http.server.request.duration` | histogram, unit s, Stable; advisory buckets in seconds: 0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10; no pass/fail thresholds | https://opentelemetry.io/docs/specs/semconv/http/http-metrics/ | C | `OTel http.server.request.duration` |
| OpenTelemetry semconv `db.client.operation.duration` | histogram, unit s, Stable; advisory buckets 0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 10; no thresholds | https://opentelemetry.io/docs/specs/semconv/db/database-metrics/ | C | `OTel db.client.operation.duration` |
| Google SRE Book, Monitoring Distributed Systems: four golden signals (latency, traffic, errors, saturation); averages hide tail latency, use histograms and the 99th percentile | 2016, vendor guidance not a standard | https://sre.google/sre-book/monitoring-distributed-systems/ | C | `practice: SRE four golden signals` |
| USE method (utilization, saturation, errors per resource), Brendan Gregg; methodology with rule-of-thumb heuristics only | page updated 2017-08-24 | https://www.brendangregg.com/usemethod.html | C | `practice: USE method` |
| RED method (rate, errors, duration per service), Tom Wilkie; methodology, no thresholds | 2018 | https://grafana.com/blog/the-red-method-how-to-instrument-your-services/ | verify before citing (author page not opened) | `none: judgement` |
| Apdex (Application Performance Index), industry methodology, T chosen per application; formula and bands not confirmed from the official site | site shows no spec version | https://www.apdex.org/ | verify before citing | `none: judgement` |
| ISO/IEC 25010:2023 Performance efficiency (time behaviour, resource utilization, capacity): quality model with no thresholds; names confirmed only from secondary sources, standard is paywalled | 2023 | https://iso25000.com/index.php/en/iso-25000-standards/iso-25010 | verify before citing | `none: judgement` |
| AWS Well-Architected Performance Efficiency pillar, vendor guidance, no confirmed numeric thresholds | none | https://docs.aws.amazon.com/wellarchitected/latest/performance-efficiency-pillar/welcome.html | verify before citing | `none: judgement` |

No formal standard defines backend latency or throughput thresholds; numeric targets (p95/p99, Apdex T) come from the project's own SLO in GOALS.md. Criteria are structural: percentiles and histograms instead of averages, golden-signal coverage, standard metric names and units.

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
| OWASP MASVS (mobile app security): groups STORAGE, CRYPTO, AUTH, NETWORK, PLATFORM, CODE, RESILIENCE, PRIVACY | v2.1.0, release year not confirmed | https://mas.owasp.org/MASVS/ | C (group names); release year U | `practice: OWASP MASVS v2.1.0` |

## Stability

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| SRE SLI/SLO/error budget | Google SRE book | https://sre.google/sre-book/table-of-contents/ | practice | `practice: SRE SLI/SLO/error budget` |
| SRE four golden signals | Google SRE book | https://sre.google/sre-book/table-of-contents/ | practice (see Performance, C) | `practice: SRE four golden signals` |
| Well-Architected frameworks | vendor | none | practice (vendor framework only) | `practice: <framework name>` |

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
| OpenAPI Specification (API contract) | 3.2.1, dated 2026-09-10 | https://spec.openapis.org/oas/latest.html | C | `practice: OpenAPI 3.2.1` |
| Practical Test Pyramid (Ham Vocke, martinfowler.com): many fast unit tests, fewer integration tests, very few end-to-end tests; no numeric thresholds | 2018-02-26 | https://martinfowler.com/articles/practical-test-pyramid.html | practice | `practice: test pyramid` |
| Open Data Contract Standard (Bitol), data pipelines and datasets | v3.2.0, release year not confirmed | https://github.com/bitol-io/open-data-contract-standard/releases | U (release year) | `practice: Open Data Contract Standard v3.2.0` |
| IaC scanner rule IDs: Checkov CKV_<PROVIDER>_<N>, tflint terraform_<name>, Trivy DSxxx and KSVxxx | tool | https://www.checkov.io/5.Policy%20Index/terraform.html | C when copied from tool output in the evidence | `rule: <tool>/<id>` |

## DX/CI-CD/dependencies

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| OpenSSF Scorecard: Branch-Protection, Pinned-Dependencies, Token-Permissions | current | https://github.com/ossf/scorecard/blob/main/docs/checks.md | C; other checks: verify before citing | `Scorecard Pinned-Dependencies` |
| SLSA | v1.2 | https://slsa.dev/spec/v1.2/ | C; Build L1-L3 details: verify before citing | `practice: SLSA v1.2` |
| DORA metrics (no numeric bands) | current | https://dora.dev/guides/dora-metrics/ | practice | `practice: DORA <metric name>` |
| Semantic Versioning | 2.0.0 | https://semver.org/ | C | `practice: SemVer 2.0.0` |
| OSV schema (open source vulnerability format; ID form DB-ENTRYID such as GHSA-, RUSTSEC-, PYSEC-, CVE-) | 1.9.2 | https://ossf.github.io/osv-schema/ | C | `practice: OSV schema` |
| CycloneDX SBOM (published as ECMA-424) | 1.7, released 2025-10-21 | https://cyclonedx.org/specification/overview/ | C | `practice: SBOM CycloneDX` |
| SPDX SBOM (ISO/IEC 5962:2021 covers SPDX 2.2.1 only) | 3.0 listed current on 2025-08-05; later 3.x not checked | https://spdx.dev/use/specifications/ | C (3.0); later 3.x U | `practice: SBOM SPDX` |
| Hadolint Dockerfile rule IDs (DLxxxx, plus ShellCheck SCxxxx) | tool | https://github.com/hadolint/hadolint/wiki/DL3006 | C when copied from tool output in the evidence | `rule: hadolint/<id>` |
| Lockfile committed (npm package-lock.json; Cargo.lock default for binaries) | npm docs v10; Cargo FAQ | https://docs.npmjs.com/cli/v10/configuring-npm/package-lock-json | practice | `practice: lockfile committed` |
| CIS Docker Benchmark | not checked | none | verify before citing (not opened) | `none: judgement` |

## Observability & ops

| Standard | Version | URL | Status | Cite as |
|----------|---------|-----|--------|---------|
| OpenTelemetry semantic conventions | specification | https://opentelemetry.io/docs/specs/semconv/ | C; attribute names: verify before citing | `practice: OpenTelemetry semantic conventions` |
| Twelve-Factor App | n/a | https://12factor.net/ | practice | `practice: Twelve-Factor` |
| Kubernetes probes | n/a | none | practice | `practice: Kubernetes probes convention` |
