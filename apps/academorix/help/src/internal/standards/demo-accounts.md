# Demo accounts

The people of the demo world (`services/platform/service-kit/seed/demo-accounts.ts`, `services/platform/service-kit/seed/demo-world.ts`), for
testing every role end to end by hand and by E2E agents.

| Where | How it gets there | Password |
| --- | --- | --- |
| Local (`encore run`) | `pnpm academorix deploy seed-env local` (or `pnpm --filter @academorix/backend seed:dev`; `POST /dev/seed-world`) | `ACADEMORIX_DEMO_PASSWORD` from your shell (12+ characters), or none — then sign in with a magic link or `POST /dev/sign-in` |
| Dev, preview, staging | `pnpm academorix deploy seed-env <dev\|preview\|staging>` (`POST /ops/seed-demo`, see `apps/academorix/help/src/internal/runbooks/staging.md`) | **from Infisical `DemoAccountPassword`** (that environment's values, `/services/backend`) — the same for every account below |
| Production | only the **App Store review academy** below (`POST /ops/seed-demo` with `{ "mode": "review" }`); the demo world is never seeded there, nothing else is wiped — refused in code | **from Infisical `DemoAccountPassword`** (`prod` values) |

Owner decisions 2026-10-04: every non-production environment holds the same full demo world. Every account below is an email + password
account with a verified address. The addresses are fictional demo addresses: the seed never mails them, and outside
production no email to a demo-world address (`elite.academy`, `example.com`) is handed to the email provider
(`notifications/channels.ts`) — so "Forgot password?" does not work for them on staging; use the password. Never
put the password in a file, a test, a ticket or a chat — read it from Infisical when you need it.

## Sign-in accounts

Academies: **Elite Sports Academy** (`elite`, the full world: Dubai, organization → branches → teams) and **Ace
Tennis Club** (`ace`, academy → squads: its tree, its members and one adult athlete's record; no teams or sessions). Console = `staging.console.academorix.com`; app =
the EAS preview build pointed at the staging API.

| Persona | Email | Role (grants) | Academy | Surface | What to test |
| --- | --- | --- | --- | --- | --- |
| Owner (Reem Aziz) | `reem@elite.academy` | owner at `elite`; owner at `ace`; on the DSL rota (`dsl`) | Elite, Ace | console | every module; billing / plan; tenant switch Elite ↔ Ace; safeguarding cases as a DSL; audit log with PII reveal (reason required) |
| Admin (Farah Al Nuaimi) | `farah@elite.academy` | admin at `elite` | Elite | console | structure, people, settings, staff invites; **cannot** read safeguarding cases or clinical notes |
| Front desk (Hessa Al Suwaidi) | `hessa@elite.academy` | front_desk at `elite` | Elite | console | reception board, today's arrivals and check-in, visitors, day passes, desk payments; read-only on structure and seasons; no safeguarding |
| Finance (Karim Saleh) | `karim@elite.academy` | finance at `elite` | Elite | console | invoices (issued / paid / overdue / void), payments, refunds incl. the one pending approval, credit notes, disputes, expenses, vendors, pay profiles (bank details masked), the draft pay run, exports |
| Medical staff (Dr Noor Khalil) | `noor@elite.academy` | medical at `elite` | Elite | console | medical profiles, clinical notes, clearances, injuries and return-to-play; every read lands in the family's access log |
| Branch manager + DSL (Huda Saeed) | `huda@elite.academy` | branch_manager at `elite.sport.downtown` (Downtown Sports Park); `dsl` at `elite` | Elite | console | the branch-scoped console (only Downtown's teams and people); the safeguarding cases inbox and case notes; message oversight |
| Head coach + parent (Omar Haddad) | `omar@elite.academy` | head_coach U10 Boys; coach U12 Girls (assistant); guardian of Yousef (11, tennis, membership past due) | Elite | app (coach + family), console (coach) | today's U10 register (submitted), RSVPs, messaging a parent; switching coach ↔ family persona; Yousef's overdue invoice |
| Head coach (Lina Park) | `lina@elite.academy` | head_coach Advanced Swim Squad | Elite | app, console (coach) | today's swim session (register saved as a draft), attendance, the medical card inside the on-duty window only |
| Coach, two academies (Daniel Costa) | `daniel@elite.academy` | coach U12 Girls + Junior Tennis, assistant U10 at Elite; coach Mini tennis + head coach Performance squad at Ace | Elite, Ace | console (coach), app | the team-scoped console (no Finance: 403), session planning in Studio, tenant switch Elite ↔ Ace |
| Guardian, two children, two academies (Sara Al Mansoori) | `sara@elite.academy` | guardian of Adam (9, U10 football) and Layla (12, swim); parent at Ace | Elite, Ace | app (the console tells her to use the app) | sees only her own children; pays Adam's membership (Stripe test card 4242 4242 4242 4242); signs the photo-consent form; pickup people and codes; tenant switch |
| Co-guardian (Khalid Al Mansoori) | `khalid@elite.academy` | guardian of Adam and Layla (co-guardian); pays Layla's membership | Elite | app (Arabic, WhatsApp channel) | read-only on Adam's membership (Sara pays); withdrew transport consent for Layla (latest decision wins); shared custody note |
| Athlete 13+ (Zain Rahman) | `zain@student.elite.academy` | athlete (own login, 15, swim squad captain); guardian Nadia (no sign-in) | Elite | app | "sees own progress" autonomy: own schedule, player card, goals; guardians still RSVP |
| Adult athlete (Maya Khoury) | `maya@elite.academy` | athlete (own login, 19, Junior Tennis Group), no guardians, her own payer | Elite | app | signs her own forms, manages her own RSVP and invoices, sees her own medical profile (no clinical notes) |
| Deletable parent (Rami Saab) | `rami@elite.academy` | family (no children yet) | Elite | app | the account-deletion journey deletes this account; nothing else depends on it — re-seed to restore |
| Admin, Ace only (Yasmin Farouk) | `yasmin@ace.elite.academy` | admin at `ace` | Ace | console | a one-level club ("Squads", no branches) from a single-academy account: structure, people, settings; no tenant switch |
| Adult athlete, Ace (Sami Nassar) | `sami@ace.elite.academy` | athlete at `ace` (own login, 24, record at the club root, no squad), no guardians | Ace | app | the athlete app in a club with no teams or sessions yet; own profile and documents |

**Staff mode (spec 054).** Reem, Farah, Hessa, Karim, Noor and Huda hold a staff mode role (owner, admin,
front_desk, finance, medical, branch_manager), so `GET /identity/me` adds the derived `staff` persona for them
in that academy. It is never stored on the membership. Huda gets it through branch_manager, not `dsl`; a
DSL-only account gets none. In the app these accounts open the staff tabs (`/staff`: Today, Athletes,
Incidents, Inbox, Me); the development sign-in list offers Reem for them (Maestro `staff-owner-inbox`).
The `staff-session` contract scenario signs in as Hessa.

## Personas without an own sign-in

| Persona | Who | Why | How to test |
| --- | --- | --- | --- |
| Junior athlete (under 13) | Adam Al Mansoori (9, U10 Boys, captain, mild asthma on his medical card) | the default autonomy policy (`packages/academorix/domain/src/core/safety/autonomy.ts`): under 13 an account is guardian-managed, no own login | sign in as Sara or Khalid; as Omar (his head coach) for registers and the on-duty medical card |
| Other guardians | `parent.<team>_<n>@example.com` (generated, one per squad athlete), Nadia Rahman | passwordless background people (`example.com` is reserved, never deliverable) | they appear in rosters, invoices, messages and the CRM |
| Platform operator | — | not modelled: `AuthData` has no platform-operator flag yet; operator-only actions (the staging test academy) run from Encore's API explorer | — |

## What the demo world contains

Every tenant-owned table of every service holds rows for the demo academies — the coverage test
(`services/platform/service-kit/seed/__tests__/coverage.test.ts`) fails otherwise, and every staging run reports
`coverage: N/N tenant-owned tables have rows`. In outline: the scope trees, seasons, teams, staff, ~42 athletes
with guardians, households, consents and memberships; past and upcoming sessions, a recurring series, today's
sessions with registers and desk arrivals, past registers, fixtures and a league table; assessments, goals, player
cards, awards and Studio boards; products, invoices in every state, desk payments, refunds (one over the approval
threshold, pending), wallet credit, credit notes, a payment plan and a dispute; expenses, vendors, pay profiles and a
draft pay run; document requests and e-signatures; pickup people, codes and gate events, incidents, staff
credentials (one lapsed), safeguarding cases; medical cards, profiles, clearances and injuries; message threads;
notification inbox, preferences and delivery log; CRM leads; audit events; calendar feeds; wearables (sandbox, no
provider tokens); saved reports and digests.

What the app screens show for Elite (the records area, `services/platform/identity/tenancy/src/database/seeders/demo-world-records.seeder.ts`, and the
coverage test's `assertPopulated`):

- **Eligibility** — every placed athlete holds a verified proof of identity (birth certificate, passport or Emirates
  ID), a medical form and a pre-participation clearance, each document with a real file: a small, watermarked,
  fictional PDF (`services/platform/service-kit/seed/demo-pdf.ts`; samples in `services/platform/service-kit/seed/assets/documents/`) uploaded through
  the files service like the apps do, so "View file" opens a signed URL. Three athletes stay **Not eligible** on
  purpose (`DEMO_ELIGIBILITY_GAPS` in `services/platform/service-kit/seed/demo-world.ts`): Omar Rossi (U10, medical form expired),
  Zara Youssef (U12 Girls, no proof of identity), Noah Kapoor (swim, clearance expired). A few medical forms wait in
  the front desk's verification queue.
- **Sessions** — real titles ("U10 Boys Training", "U12 Girls vs Al Wasl Juniors", "Advanced Swim Squad · Dubai Junior
  Gala") on each squad's own space (Pitch 1, Pitch 2, Court 2, 25m Pool) at Dubai times, six weeks of history with
  submitted registers (present / late / absent / excused) and four weeks ahead.
- **Pickup** — guardians by name on their children's lists, plus one or two named pickup people per family (other
  parent, grandparent, driver, nanny).
- **Player cards** — two assessments per athlete (start of term, this month) spread over the tiers, two testing
  sessions per squad, a goal for everyone; a code-of-conduct waiver most families signed (Sara still has it to sign);
  membership invoices mostly paid, some overdue; an in-app inbox for every guardian and coach.
- **Portraits** — when generated portraits exist under `services/platform/service-kit/seed/assets/portraits/{athletes,staff,guardians}/<slug>.jpg`
  (slugs: `services/platform/service-kit/seed/portraits.ts`), athletes get card photos (with `-cutout.png`) and pickup people photos;
  missing files are skipped. Staff avatars have no write path yet.

Services added after the demo world was first loaded (the Elite community, one analysed match, Academorix's website promotions) are filled
by the **top-up**, `pnpm academorix deploy seed-env <env> --top-up` (`apps/academorix/help/src/internal/runbooks/staging.md`, "Top-up"): additive, idempotent, never wipes.
Sign in as Reem to moderate the community and review the match, as Sara or Khalid to read and comment as a family.

Reset to a clean demo world with `pnpm academorix deploy seed-env <env> --reset` — a FULL wipe of every app table
in every service (real sign-ups included), then the demo world; you type the environment's name to confirm. Ids
change on every reset; address records by slug, email or name.

## App Store review academy (production)

The one fictional academy production holds, for Apple / Google app review: **Academorix Demo Academy**, slug
`review`, flagged `tenants.is_demo` (`services/platform/service-kit/seed/review-world.ts`, `services/platform/identity/tenancy/src/modules/tenancy/actions/review-run.action.ts`). A small
slice of the demo world: three teams (U10 Boys, U12 Girls, Advanced Swim Squad), about a dozen athletes with their
guardians and memberships, three coaches, this week's sessions plus registers on past sessions, membership invoices
with a transfer payment, a kit invoice paid at the desk and an open camp deposit, a consent form waiting for
signature and a signed code of conduct, and two pickup people.

| Email | Who | Use for |
| --- | --- | --- |
| `review@academorix.com` | Sara Al Mansoori — guardian of Adam (U10 Boys) and Layla (swim squad), pays both memberships | the mobile app's family tabs (schedule, attendance, payments, documents, pickup) |
| `review-coach@academorix.com` | Daniel Costa — head coach U12 Girls, assistant U10 Boys | the mobile app's coach tabs (sessions, registers, rosters) |

Password: the production `DemoAccountPassword` (Infisical `/services/backend`, `prod`) — give it to App Review in
App Store Connect / Play Console's review notes, nowhere else. Everyone else in the academy is at
`review.example.com` and is never mailed. Run or refresh it: `apps/academorix/help/src/internal/runbooks/staging.md` → "App Store review academy". A
refresh replaces the academy (new ids; the two accounts keep their sign-in, but must sign in again).

