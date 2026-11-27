# Decisions

Append-only. To change a decision, add a new entry and mark the old one
`Superseded by DEC-nnn` — never edit an accepted entry in place. Only decisions that
constrain future work belong here.

## DEC-001 — One self-contained folder per template, discovered by CI (2026-11-26)
**Context:** the repo grows over time with templates the owner adds occasionally.
**Decision:** each template lives in `templates/<name>/` with its own dependencies, Makefile
(`install`/`lint`/`test`) and README; CI discovers folders and tests each in its own matrix job;
`scaffold/` is tested too; `make check-catalog` fails CI when a template has no README row
(README "Adding a template", initial commit message).
**Consequences:** templates never share an environment or import from each other; adding a
Python template needs no CI edit; a non-Python template must extend the CI setup step.
