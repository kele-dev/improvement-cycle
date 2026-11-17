# Planted-defect fixture

This tiny Node HTTP app has 5 defects planted on purpose for the improvement-cycle benchmark.
The expected findings are listed in `expected.tsv`.
Never deploy this app. It is a test fixture, not a service.

To run the benchmark:

1. Copy this folder to a temp directory and `git init` it.
2. Run an improvement cycle in audit-only mode there.
3. Score the resulting backlog: `sh evals/score-backlog.sh <that dir>/docs/improvement/BACKLOG.md`
