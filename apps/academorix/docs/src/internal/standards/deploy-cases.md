# Deploy cases

The rule for every kind of change: what may deploy alone, in what order, which gate checks it, and who approves it.
Owner "sort all cases", CTO ruling ~20:55Z 30 Nov 2026 (FIG-88). Refs ACA-2928 (deploy split w1, w2, w3).

This file is the rule. The tools enforce it: `packages/academorix/cli/src/core/scripts/box/academorix-deploy` (box deploys),
`packages/academorix/cli/src/core/scripts/box/academorix-mobile-build` (store builds and EAS Updates), `packages/academorix/cli/src/core/scripts/check/api-compat-gate.mjs` (the API gate).
How to run them: `apps/academorix/docs/src/internal/runbooks/box-frontends-deploy.md` and `apps/academorix/docs/src/internal/runbooks/mobile-release.md`.

## The words

- **Alone**: it deploys without a backend deploy in the same step.
- **The API gate, front-end direction (a)**: every call the client makes must be served, unchanged, by the backend
  deployed in that environment. "Unchanged" means the same route, kind and sign-in, the request fields the backend
  needs, and the response shape the client reads. Additions on the backend side are fine.
- **The API gate, backend direction (b)**: a new backend must still serve every call of every deployed client. The
  deployed clients are the web front ends live in that environment and every supported mobile version. A supported
  version is at or above `forceUpdateBelow`. A backend that removes or changes something a deployed client calls is
  refused, naming the client (and version) and the call.
- **Approval**: the owner's GitHub Environment approval. An approver comments `/approve` on the approve-production
  issue, and Lukas or the CTO writes the approval marker on box 1. One approval deploys once.
- **Staging** runs on its own once its gate passes. **Production** always needs an approval.
- Anything a gate cannot read is a refusal (fail closed).

## The cases

| Case | Alone? | Order | Gate | Approval |
| --- | --- | --- | --- | --- |
| Content and runtime switches | No deploy at all. | Change it in its own tool. | The owning tool's own checks. | Each tool's own rule (Ops roster, operator second factor). |
| Edge maintenance | Yes, always. | Any time, even with the backend down. | None. The switch must work during an outage. | Production: yes (`edge-maintenance`). |
| Landing and help | Yes. | Any time. | None: they do not call the app API. | Production: yes. |
| Console, Ops, Oversight and sites on the existing API | Yes, by the gate. | Any time the gate passes. | API gate (a). | Production: yes (`frontends-only`). |
| The same apps needing new API | No. | Backend first, then the apps. | Backend match, or gate (a) after the backend. | Production: yes, for each step. |
| Backend, additive | Yes. | Any time. | API gate (b) and the rollback guard. | Production: yes. |
| Backend, breaking | Never in one step. | Expand, move the clients, then remove. | Gate (b) refuses the remove until no deployed client calls it. | Production: yes, for each step. |
| Migrations | With their backend. | Additive: with the backend. Destructive: two steps. Always forward. | The migration-order guard and the rollback guard. | Production: yes. |
| Backend-held content | No: each is a backend deploy. | As a backend deploy. | As a backend deploy. | Production: yes. |
| Mobile OTA (EAS Update) | Yes, by the gate. | Any time the gate passes. | API gate (a) against that environment. | Staging: none. Production: yes (`eas-update`). |
| Mobile native (store build) | Yes, by the gate. | Build, then store review. | API gate (a) against production. | The store release stays a human step. |
| Old app versions | They stay live until forced to update. | Raise `forceUpdateBelow` before a backend drops what they call. | Gate (b) checks every supported version. | Production policy change: operator only. |
| Desktop | Yes, by the gate. | Build, then publish. | API gate (a) against that channel. | Production: yes. |
| Rollback | Like any deploy of that piece. | Fix forward when a migration landed since the target. | The same gates. The rollback guard refuses across a migration. | Production: yes. |
| Backend down | Front ends and the edge only. | Turn maintenance on first. Then fix forward. | Edge maintenance has none. `frontends-only` still needs gate (a) against the last stored inventory. | Production: yes. |
| Infra and account changes | Their own change, never with code. | Plan, review, apply. | Their own plan and review. | Owner. |

## Each case in plain words

### Content and runtime switches

Flags, release policy, platform status, the maintenance switch, CMS content. None of these is a deploy. Change them
in the tool that owns them (Ops, the config service, the CMS). Each has its own audit trail.

### Edge maintenance

The edge Worker carries the maintenance switch (ACA-2928). It may always deploy alone, also while the backend is
down. That is the point of it. Staging deploys it with `edge` or `frontends-only`. Production deploys it with the
`edge-maintenance` target and the owner's approval.

### Landing and help

They read no app API, so no gate applies. They deploy alone, any time. Production needs the approval like every
production deploy.

### Console, Ops, Oversight and sites on the existing API

They may deploy alone when gate (a) passes: every call they make is served, unchanged, by the backend deployed now.
On staging the autodeploy may use this when, and only when, the gate passes. Production `frontends-only` stays off
until the gate is proven on staging; then it needs the gate and the approval.

### The same apps needing new API

Gate (a) refuses them and names each missing or changed call. Deploy the backend first. Then deploy the apps, matched
to that backend, or with `frontends-only` once gate (a) passes.

### Backend, additive

New endpoints, new optional request fields and new response fields are additive. The backend deploys alone. Gate (b)
proves no deployed client loses anything.

### Backend, breaking

A removed endpoint, a removed or renamed field, a new required field, a narrower type: never in one step.

1. **Expand**: add the new shape next to the old one. Deploy the backend.
2. **Move the clients**: deploy the front ends, publish the apps, and raise `forceUpdateBelow` above every mobile
   version that still calls the old shape.
3. **Remove**: deploy the backend without the old shape. Gate (b) refuses this until no deployed client and no
   supported mobile version calls it.

### Migrations

- An additive migration (a new table, a new nullable column) ships with its backend.
- A destructive migration (drop, rename, a new NOT NULL) takes two steps: first stop using the old thing and deploy
  that; then drop it in a later deploy.
- Migrations only go forward. Encore never runs a migration at or below the version a database has. So a backend
  rollback across a migration is refused: fix forward.
- The migration-order guard (ACA-2851) checks the order before every backend roll.

### Backend-held content

Emails, PDFs, notifications, AI prompts and the help corpus are built into the backend. Each change is a backend
deploy, with the backend's gates and approval.

### Mobile OTA, mobile native, and old app versions

- **OTA (EAS Update)** changes only JavaScript and assets. It is a deploy. The staging channel publishes once gate
  (a) passes against staging. The production channel needs gate (a) against production and the owner's approval
  marker `<sha>.eas-update`, and goes only through box 1: `academorix-mobile-build <sha> <platform> production --update`.
  Never by hand.
- **Native (a store build)** is needed for a new native module, a permission or an SDK upgrade. A store build of a
  release profile must pass gate (a) first. Store review and release stay human steps.
- **Old app versions** keep running until `forceUpdateBelow` stops them. Every store build and every update records
  its call list. Gate (b) keeps the backend serving every supported version. To drop something an old version calls,
  raise `forceUpdateBelow` first.

### Desktop

A desktop build is a client like the others. It publishes only when gate (a) passes against its channel's API.
Production needs the approval.

### Rollback

A rollback is a deploy of an older version. It passes the same gates.

- A front-end rollback must pass gate (a) (or match its backend).
- A backend rollback must pass gate (b), and is refused when a migration landed since the target. Fix forward.
- A mobile rollback (`eas update:republish`) is a production deploy: approval.

### Backend down

1. Turn maintenance on (the Ops switch, or the edge's automatic mode).
2. Front ends and the edge may still deploy. `frontends-only` checks against the inventory stored for the last
   backend, so it still works with the backend unreachable.
3. Fix forward. The backend gates still apply: when the policy service cannot be read, every recorded mobile version
   counts.

### Infra and account changes

Cloud, DNS, Cloudflare routes, secrets, accounts. Never in the same step as code. Each goes through its own plan and
review, and the owner approves it. Secret values stay with the owner.

## Where each gate runs

| Gate | Where |
| --- | --- |
| API gate (a), front-end deploys | `academorix-deploy … frontends-only` (staging; production behind its switch) |
| API gate (a), app releases | `academorix-mobile-build` (staging and production profiles, `--update` too), `release.yml`, `desktop-release.yml`, `apps/academorix/mobile/.eas/workflows/staging.yml` and `production.yml` |
| API gate (b) and the rollback guard | `academorix-deploy` before every backend roll. Staging refuses. Production warns until `/etc/academorix-deploy/production-backend-gate` exists, then refuses. |
| Approval | The approve-production issue. The marker is `/work/state/deploy-approvals/production/<sha>.<target>`, the target being `edge-maintenance`, `frontends-only` or `eas-update`. |
| Migration order | `academorix-deploy` (ACA-2851 guard) |
