# Incident annex: Academorix

The Academorix part of the incident standard. Read `apps/academorix/docs/src/internal/runbooks/incident-standard.md` first: it sets the
severity levels, the roles, the 5 steps, the privacy and safeguarding track, planned maintenance and the
external-dependency rules. This page adds only what is particular to Academorix. Where the two differ, the
standard wins.

Names and roles only. No secret values, card numbers, account ids or personal data.

## 1. People

| Role | Academorix |
| --- | --- |
| Incident lead | **Idris, the CTO.** Acknowledges within 5 minutes (standard, step 2). |
| Backup for the lead | The Head of Engineering, then the owner. |
| Fixers and comms | Named by the lead in step 3. |
| Owner | Final say and every production approval (the GitHub Environment `production`, `AGENTS.md` rule 9). |
| Privacy track | The owner and the CEO decide; the DPO assistant drafts; counsel advises (standard, section 3). |

**Alert channels today.** Better Stack alerts by email only (the free plan). Phone and push paging start
when the owner moves Better Stack to the paid plan (an action in ACA-2933). Until then, the CTO watches the
Linear queue for issues with the `incident` label. The monitor set-up and the on-call are in
`apps/academorix/docs/src/internal/runbooks/incident.md` section 1.

## 2. Components and monitors

The monitors are listed in `infra/platform/config/betterstack.json`. Each production monitor has a staging
twin. A staging failure is SEV3 at most. The "Status page name" column is the `{affected}` text for the
status page templates. The names are the ones approved with the templates (see FIG-88, 30 Nov 2026), word
for word. The Arabic names write the product أكاديموريكس (owner, 1 Dec 2026, FIG-88).

| Component | Production monitor | What a failure usually means | Starting level | Status page name (EN / AR) |
| --- | --- | --- | --- | --- |
| API | "Academorix API" (`/health`) | The backend does not answer, or its database is down. | SEV1 | all Academorix services / جميع خدمات أكاديموريكس |
| API deep health | "Academorix API deep health" (`/health/deep`) | One area fails: the database, jobs, sign-in, payments or notifications. The answer names it (`incident.md` section 1). | SEV2 (SEV1 for the database) | the area that fails, from the rows below |
| Sign-in | "Academorix sign-in" (`/auth/ok`) | Nobody can sign in. | SEV1 | sign-in / تسجيل الدخول |
| Console | "Academorix console" | Academy staff cannot open the console. | SEV1 | the academy console / لوحة إدارة الأكاديمية |
| Website | "Academorix website" | The public website is down. New academies cannot sign up. | SEV2 | no approved name yet: the owner approves one before it is posted |
| Academy websites | "Academorix academy websites" | Academy websites do not load. | SEV2 | academy websites / مواقع الأكاديميات |
| Help centre | "Academorix help centre" | Help articles do not load. | SEV3 | no approved name yet: the owner approves one before it is posted |
| Ops console | "Academorix ops console (internal)" | Our own operator app is down. No customer sees it. | SEV3 | none (not posted) |
| Payments | Deep health `payments` | Families cannot pay. | SEV2 | payments / المدفوعات |
| Notifications | Deep health `notifications`, heartbeat "Academorix notifications sender" | Messages and reminders stop sending. | SEV2 | notifications / الإشعارات |
| Emergency alerts | Heartbeat "Academorix emergency alerts sender" | Emergency alerts may not reach families and coaches. This touches child safety. | SEV1, privacy and safeguarding track | notifications / الإشعارات |
| Scheduled jobs | Deep health `jobs`, heartbeat "Academorix scheduled jobs" | Background work (reminders, reports, clean-up) has stopped. | SEV3, SEV2 if customers see it | the service that is late, from the rows above |
| Mobile app | No own monitor. It depends on the API and sign-in. | The app cannot load data. | The level of the API or sign-in | the Academorix app / تطبيق أكاديموريكس |

**Billing state.** The billing account state is part of every hourly check (from 30 Nov 2026). A closed or
failing account is a SEV1 warning (standard, section 6).

## 3. Status page

- **Where:** `status.academorix.com`, a Better Stack status page. The website links to it
  (`STATUS_URL` in `apps/academorix/landing/src/functions/marketing/site.function.ts`).
- **What is automatic:** only the first "Investigating" post, with fixed text (`incident.md`, "Status page
  posts"). Every other post is written by hand.
- **Words:** `apps/academorix/docs/src/internal/runbooks/status-page-templates.md`, with `{product}` = `Academorix` in the English text
  and `أكاديموريكس` in the Arabic text (owner, 1 Dec 2026, FIG-88; the 30 Nov Arabic-name ruling).
- **Who posts:** comms (named in step 3). The templates are approved for use (see FIG-88, 30 Nov 2026):
  the CTO may post them without asking each time.

## 4. Maintenance switch (ACA-2928)

- **Manual switch:** in Ops. It shows the branded maintenance page to every user. Use it for planned
  maintenance (standard, section 5) and for an incident where users would otherwise see errors or wrong
  data.
- **Automatic mode:** shows the same page when the health checks fail.
- **Production:** turning it on or off counts as a production change when it needs a deploy. Then it needs
  the owner's approval.

**Who turns it on and off, and how.** The switch is a value the edge reads, not a deploy: no GitHub
Environment approval. The fixer asks the lead first (standard, section 1).

| Step | Who | How |
| --- | --- | --- |
| Decide to turn it on | The incident lead (Idris, the CTO); for planned maintenance, the plan the lead wrote (standard, section 5). | The decision and the time go on the incident's Linear issue. |
| Turn it on (the API answers) | The fixer named in step 3: an operator on the Ops `support` roster. | **Ops > Platform > Maintenance** (`ops.academorix.com/maintenance`; staging `staging.ops.academorix.com/maintenance`): an end time at most 8 hours away, a reason (10 to 500 characters), "Confirm it's you". The operator trail records it (`maintenance.*`). |
| Turn it on (the API is down) | Nobody needs to: the edge turns it on by itself after 3 failed `/health` checks in a row (about 3 minutes). To turn it on sooner, the same operator, if their address is on the break-glass list. | The same Ops page: an ON refused with `maintenance_api_unreachable` is sent again through break-glass by itself (`incident.md` section 5, "Break-glass"). Break-glass only turns it ON. |
| Turn it off | The same operator, once the lead says the monitors are green (standard, section 4, step 5). | **Ops > Platform > Maintenance > Turn off maintenance**. It needs the API. Otherwise it ends by itself at its end time. The automatic switch ends by itself at the first healthy check; turning the manual one off never ends an automatic one while the API still fails. |
| Last resort (no Ops at all) | Lukas or the CTO, with the Academorix Cloudflare login. Agents never write it. | The hand write or delete of `maintenance:manual` in `incident.md` section 5, "Emergency without Ops". Record it on the incident's issue: a hand write never reaches the operator trail. |

**What stays live while it is on:** `academorix.com` (the landing), `help.academorix.com`,
`status.academorix.com`, the API, `assets.` and `downloads.`, and the academy websites (their own outage
page). Pinned by `workers/platform/edge/src/__tests__/live-sites.test.ts`. The phone app shows its own full
screen (can't-reach, or maintenance when the status page says it is under way), pinned by
`apps/academorix/mobile/src/functions/__tests__/root-screen.test.ts`.

**Where the incident runbooks live:** `apps/academorix/docs/src/internal/runbooks/`. This annex (people,
the switch, audiences); `incident-standard.md` (roles, levels, steps, planned maintenance);
`incident.md` (monitors, rollback, and section 5: how the switch works, break-glass, the hand write);
`status-page-templates.md` (the words for every post).

**Before the switch is live in an environment** (staging waits for AWS staging; the proof of the manual
and the automatic switch on staging is still to run): post a maintenance notice on the status page, and
put the affected monitors in a maintenance window in Better Stack.

## 5. Audiences and how to reach them

Never name an academy, a child, a family or a member of staff in any of these messages.

| Audience | Who | How we reach them | Who approves the text |
| --- | --- | --- | --- |
| **Academies** | Academy owners and admins. | The status page. For SEV1, SEV2 and planned maintenance, also an email to every academy's owners and admins. Replies to support tickets during the incident. | The owner approves every email. Status posts use the approved templates. |
| **Families** | Guardians and adult athletes. | The status page. Their academy tells them through its own channels; we give the academy the words. We do not send families a separate message about an incident unless the owner approves it. | The owner. |
| **Staff** | Academy staff: coaches, front desk and other members. | The status page. Their academy owner or admin tells them, with the same email. | The owner, as for academies. |
| **Our own team** | Engineering, support and the owner. | The incident's Linear issue (label `incident`) and Better Stack alerts. For SEV1, the owner by phone too. | No approval needed. |

**Privacy and safeguarding incidents.** A notice to an academy about personal data follows
`apps/academorix/docs/src/internal/runbooks/breach-procedure.md` (its section 6 and its template). Safeguarding details go to the
academy's safeguarding rota only.

## 6. Runbooks this annex points to

- `apps/academorix/docs/src/internal/runbooks/incident.md`: monitors, heartbeats, the status page set-up, rollback commands (section 3).
- `apps/academorix/docs/src/internal/runbooks/breach-procedure.md`: the personal-data breach procedure. Start at its section 4
  ("First hour").
- `apps/academorix/docs/src/internal/runbooks/ai-incidents.md`: an incident in an AI feature, and the AI feature flags.
- `apps/academorix/docs/src/internal/runbooks/backups-and-restore.md`: restoring data.

## 7. External accounts

The rules and the monthly check are in the standard, section 6. These are the accounts Academorix
production depends on.

| Account | What stops if it fails | Payment on file | Budget alert |
| --- | --- | --- | --- |
| Google Cloud billing | Production (interim) and staging: API, databases, sign-in, academy websites. | A primary method and a backup card. | Monthly budget alerts at USD 150 and USD 300 (owner action, ACA-2933). |
| Cloudflare | Websites, the console, DNS, the edge and the maintenance page. | A primary method and a backup card. | A usage alert on the paid products. |
| Apple Developer | App Store distribution and TestFlight builds. The membership renews once a year. | A method that is valid on the renewal date. | A reminder 30 days before renewal. |
| Better Stack | Monitors, alerts, the status page and the Linear integration. | A primary method and a backup card once on a paid plan. | Not needed on the free plan. |

The monthly check records whether Academorix production is on its own billing account ("yes" or "no"). A
"no" gets a Linear issue.
