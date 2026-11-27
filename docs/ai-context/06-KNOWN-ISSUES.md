# Known Issues

Evidence-backed only (command output, `file:line`) — not suspicions. **Delete entries once
fixed**; the fix lives in git history.

## KI-001 — CI assumes every template is Python
**Evidence:** `.github/workflows/ci.yml`, `test` job: always runs `actions/setup-python` with
`cache-dependency-path: ${{ matrix.dir }}/requirements*.txt`; a folder without those files fails the cache step.
**Impact:** none today (all templates are Python); the first non-Python template breaks CI.
**Workaround / fix idea:** detect the stack per folder in `discover` and pass it through the matrix.
