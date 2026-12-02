# Academorix Vision (services/vision, packages/vision, infrastructure/vision)

The computer-vision pipeline is a **Python system** (uv workspace at the repo root,
Turbo shims per member) and a **separate deployable** — fig ADR-0158.

- Vision imports neither `figentra` nor `academorix` services and never touches their
  databases or Encore pub/sub. The only crossings: Encore → `POST /jobs` on
  `services/vision/ingest` (JWKS bearer), and `services/vision/projections` →
  `POST /vision/ingest/{kind}` on `academorix` with `X-Api-Key` and an idempotency key.
- Wire models live once in Python (`packages/vision/domain`) and once as TS twins
  (`packages/academorix/vision-contracts`); `infrastructure/vision/provisioning/schemas/*.json`
  is the drift check between them.
- Consent, roster and retention travel **in the job**; the pipeline never reads product
  tables. Faces/re-id analyzers run only for consented athletes (DPIA gates the first real one).
- Every service has a `[tool.academorix]` manifest; ACLs, TOPICS.md, k8s and KEDA are
  generated from it — never hand-edit a generated file (`manifest:check-all` fails on drift).
- Sport-specific logic lives only in `packages/vision/sport-<slug>` plugins.
- Commands: `uv sync --all-packages`, then the tasks in `.gitlab/vision.yml`.
  Set `PYRIGHT_PYTHON_IGNORE_WARNINGS=1` (the pyright wrapper hangs offline).
- Working record until folded into CHECKLIST §10.1: `apps/academorix/docs/src/plans/vision-tasks.md`, `vision-status.md`. Dev loop: `make -C infrastructure/vision help`.
