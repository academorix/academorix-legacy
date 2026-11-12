# Onboarding journeys: the field-by-field map (S20)

Date: 2026-11-11. Branch `backlog/onboarding-journeys`, read at `5c6cf6a45` (contains `origin/main`,
so PR 869 is in). Read-only review: nothing was run in a browser. Where behaviour is inferred from the
code and not seen, the text says so.

Backlog wording: `UX-BACKLOG-2026-11-11.md` (sections L, M, R, S, T) and
`LAUNCH-BACKLOG-PLAN-2026-11-11.md` (workstream 1, "Recommended decisions").

## 0. How to read this

File shorthand used for `file:line` references:

| Short | File |
| --- | --- |
| AJ | `apps/console/src/components/onboarding/academy-journey.tsx` |
| PJ | `apps/console/src/components/onboarding/personal-journey.tsx` |
| JR | `apps/console/src/components/onboarding/journey-runner.tsx` |
| WF | `apps/console/src/components/onboarding/wizard-frame.tsx` |
| JG | `apps/console/src/components/onboarding/journey-gate.tsx` |
| FX | `apps/console/src/components/onboarding/finish-extras.tsx` |
| CEL | `apps/console/src/components/onboarding/celebration.tsx` |
| RC | `apps/console/src/components/onboarding/resume-card.tsx` |
| BR | `apps/console/src/components/onboarding/branch-rows.ts` |
| DOM | `packages/academorix/domain/src/onboarding.ts` |
| HOOK | `packages/academorix/api/src/react/onboarding.tsx` |
| SVC | `services/platform/onboarding/api.ts` |
| RUNS | `services/platform/onboarding/runs.ts` |
| ROOT | `apps/console/src/app/root.tsx` |
| ROUTER | `apps/console/src/app/router.tsx` |
| THEME | `apps/console/src/lib/theme.tsx` |
| TSYNC | `apps/console/src/lib/theme-sync.tsx` |
| EN | `packages/figentra/i18n/locales/en.json` |

Another lane is building the founding offer (L13) in this same worktree. At the time of reading these
were uncommitted: `packages/academorix/domain/src/founding-offers.ts`,
`services/platform/tenancy/migrations/36_founding_offer.up.sql`, and edits to tenancy `plans.ts`,
`billing.ts`, `signup.ts`, `academy-invites.ts`. Line numbers in those tenancy files may move.

---

## 1. Today, as built

### 1.1 Shared machinery (both journeys)

**Routes.** Both journeys are full-screen routes outside the console shell, behind `OnboardingGate`:
`/onboarding/personal` and `/onboarding/academy` (ROUTER:547-553). `OnboardingGate` only checks the
session: signed out goes to `/sign-in?next=…` (ROOT:195-209). It does not mount the theme, member
config, locale or preference syncs that `ConsoleGate` mounts (ROOT:160-168).

**How a person gets in.**

- Sign-up sends the founder straight to `/onboarding/academy` once the runs have started, or to
  `/?welcome=1` if starting failed (`apps/console/src/routes/sign-up.tsx:300`, `:313`).
- `JourneyAutoOpen` (JG:30-52) is mounted inside `ConsoleGate` (ROOT:171), so it runs on console
  routes only. Its rules:
  - do nothing on any `/onboarding*` path (JG:37);
  - open the academy journey when the summary says `academy.autoOpen` and a run exists (JG:38-40);
  - otherwise, only when there is no academy run, open the personal journey when `personal.autoOpen`
    (JG:41-45). A founder's personal run never opens as a second wizard;
  - once per run per tab (`sessionStorage` key `academorix.console.onboarding.opened.<runId>`),
    and only when the gate itself opened it (JG:13-28, 46-48).
- Server `autoOpen` is `shouldAutoOpen`: `not_started`, or `in_progress` and not deferred
  (DOM:267-270; SVC:269).
- Resume entries: `OnboardingResumeCard` on the academy dashboard, coach dashboard and Settings
  (RC:17-129; used at `analytics/academy-dashboard.tsx:165`, `coach-dashboard.tsx:129`,
  `settings/settings-shell.tsx:335`, `:352`). A complete run is hidden (RC:31-32).

**The runner** (JR:53-202).

- Resume: once the run is known, show the celebration if the run is complete, else
  `run.currentStep` (JR:86-91). `currentStep` is the first step neither completed nor skipped, in
  definition order (DOM:183-189, 215, 224). The step the person was looking at is not stored anywhere.
- Continue: the step's own `onContinue` does the owner writes, then `ctx.complete(answers)`
  (JR:175-179), then `advance`: the next step after this one that is neither completed nor skipped,
  wrapping to the first such step; if none, the celebration (JR:120-135).
- Skip ("Skip for now"): records `skip` for the step, then `advance` (JR:156-161; WF:263-272).
- Back: the previous step in definition order, whatever its state (JR:155; WF:255-260). Hidden on
  step 1.
- Finish later: top right on every step (WF:94-98). Records `finish_later` (sets `deferredAt`) and
  navigates to `/` (JR:162-165).
- AI guide: when the academy's AI is on, `GuidePanel` sits above the step and can merge answers into
  the draft (JR:190-193; AJ:200).

**The frame** (WF).

- "Step n of N" and a bar of named segments. A segment shows a tick when its index is before the
  current index, whether that step was completed or skipped (WF:128-163, `done = i < nav.index` at
  :136). The screen-reader text says "done" for those too (:157-160).
- Step card: form on the left, context panel on the right from `lg` (WF:295-312). Sticky footer with
  Back, Skip for now, Continue (WF:254-290). An error thrown by `onContinue` shows under the body and
  the step stays (WF:223-233, 249-253).
- 240 ms slide between steps, none under reduced motion; focus moves to the step title
  (WF:106-116, 219-221).

**Where progress is stored.**

- Server: one `journey_runs` row per journey (per user for personal), holding `status`,
  `current_step`, `completed_steps`, `skipped_steps`, `answers`, `draft`, `deferred_at`
  (RUNS:160-190, 202-233). Every transition goes through `reduceRun` (DOM:196-228).
- Browser: `localStorage` key `academorix.onboarding.<journey>.<tenantId>.<userId>` (HOOK:54-55;
  `local-cache.ts:10-38`) holding the last server run, the draft and a queue of pending actions
  (HOOK:67-73). Cleared on sign-out (`local-cache.ts:41-47`).
- Draft: one per run, for one step. Written to the browser at once and to the server after 1.2 s
  (HOOK:157, 322-347). On resume the newer of device and server wins (DOM:231-238). A step is
  prefilled from the draft only if the draft is for that step, else from its saved answers
  (HOOK:313-320).
- Complete, skip and finish later apply locally first and drain to the server in order
  (HOOK:349-367, 201-244). Enqueueing sets the cached summary's `autoOpen` to false (HOOK:361-363);
  the drain then invalidates the summary (HOOK:239).
- Summary counts skipped steps as done: `done = completed + skipped` (SVC:270).

### 1.2 Academy journey (founder, console only)

Order in code: `security → plan → profile → sports → branding → structure → staff → fees → sample`,
then the finish page (DOM:49-59; AJ:174-196). Every step offers Skip for now except `security` and
`sample` (AJ:319, 1995).

#### Step 1. `security`: "Protect your account" (AJ:295-358)

| Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- |
| Status chip "Required" / "Recommended" | `Chip`, read only | n/a | from `useMySecurity()` | n/a | n/a (AJ:339-346) |
| Passkeys | `PasskeysCard once` (inline WebAuthn) | no | shown unless two-step is on and no passkey exists | identity | identity (Better Auth), at enrolment inside the card (AJ:348; `routes/me-security.tsx:150`) |
| Two-step verification | `TwoFactorCard` (password, QR, code, backup codes) | no | shown unless a passkey exists and two-step is off | identity | identity, inside the card (AJ:349; `me-security.tsx:280`) |

- The two cards are stacked, passkey first (AJ:348-349).
- Continue label: "Continue" once enrolled, else "I'll do it later" (AJ:317; EN:5995).
- No Skip button (AJ:319). Either label calls `ctx.complete({ later: !enrolled, required })`
  (AJ:330). So "I'll do it later" records the step as **completed**, not skipped.

#### Step 2. `plan`: "Choose your plan" (AJ:362-414)

| Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- |
| Plan | radio cards for Starter, Pro, Business (`SELF_SERVE_PLANS`, `academy-plans.ts:27`); each "{price} a month · up to {athletes} athletes · {branches} locations" at **list price** (`academyPlanMonthlyPrice`, AJ:401-405; EN:5941); "Most popular" badge | always has a value | saved answer, else the pricing page's `?plan=` kept in `localStorage` (`plan-intent.ts:9`, `:20-27`), else `MOST_POPULAR_PLAN` (AJ:364-367) | n/a | run answers only, on Continue (AJ:384). No owner write; the comment says Checkout reads it later (AJ:383) |

- Subtitle: "Every plan starts with a {days}-day free trial. No card needed." (EN:5943).
- Skippable.

#### Step 3. `profile`: "Tell us about your academy" (AJ:418-618)

| # | Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Academy name | `TextField` | yes | saved answer, else tenant name (AJ:427, 440) | not empty, at most 80 characters; red only after typing (AJ:453-457, 501) | tenancy settings `tenant:profile` on Continue (AJ:476-488) |
| 2 | Type | `EnumCombobox` of `BUSINESS_TYPES` | yes (always set) | answer, else tenant type, else `academy` (AJ:428-430) | n/a | same write |
| 3 | Country | `EnumCombobox` of AE, SA, BH, KW, OM, QA with `InlineHelp` | yes (always set) | answer, else the country of the reporting currency, else AE (AJ:431-435, 528-550) | n/a | saved only as `reportingCurrency` (AJ:481) |
| 4 | How many athletes? | chip radios, 4 bands | no | none (AJ:436) | n/a | run answers only |
| 5 | How many staff? | chip radios, 4 bands | no | none (AJ:437) | n/a | run answers only |
| 6 | "Just for you": Language | `EnumCombobox`, applies at once | n/a | current locale | n/a | user setting `appearance.locale` on Continue (AJ:490-491) |
| 7 | "Just for you": Appearance | light / dark segment, applies at once | n/a | current mode | n/a | `PATCH /identity/me/appearance` with `preset: "academy"` forced (AJ:492-495) |

- Continue is disabled while the name is invalid (AJ:461). Skippable.

#### Step 4. `sports`: "Which sports do you coach?" (AJ:622-706)

| Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- |
| Sports | toggle buttons for `SIGNUP_SPORTS` (AJ:670-697) | at least one (AJ:643, 699-703) | saved answer, else the sports already enabled on the server from sign-up (AJ:626-633) | n/a | `setSportEnabled` once per changed sport, on Continue (AJ:652-661) |

#### Step 5. `branding`: "Your brand" (AJ:721-1009)

Fields in order: colour swatches (AJ:842-856); "Custom" colour picker (AJ:858-887); format segment
HEX / RGB / HSL (AJ:888-900); typed colour value (AJ:901-914); palette strip and "Readable in light
and dark" tick (AJ:929-974); Typeface combobox (AJ:977-986); Corners segment (AJ:987-999); light and
dark logo slots (AJ:1002-1006). Live preview in the context panel, in a sheet below `lg`
(AJ:1017-1060). The draft paints the whole journey while on the step (AJ:776-783).

- Default colour: draft, else saved theme, else saved answer, else the first swatch (AJ:728-734).
- Blocks Continue: an unparseable colour, an error finding, or a logo still uploading (AJ:741-745,
  790).
- On Continue: academy theme (`PATCH /tenancy/theme`) and the member config cache is dropped
  (AJ:807-820). Skippable.

#### Step 6. `structure`: "Branches, season and teams" (AJ:1064-1430)

| # | Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | Mode | tabs "Describe it" / "Set it up yourself", only when AI is on; "Describe it" is the default tab (AJ:1070-1072, 1270-1297; EN:6077-6078) | n/a | describe | Continue disabled on the describe tab (AJ:1245) | n/a |
| 0a | Describe your academy | text area, max 1000, "Draft" button (AJ:1280-1293) | no | empty | n/a | assistant proposes; it prefills the manual form only (AJ:1157-1195) |
| 1 | Branch name, one row each | `TextField`, label screen-reader only (AJ:1321-1326) | at least one named row (AJ:1245) | saved answer, else the existing first branch's name, else the string "Main branch" (AJ:1093-1097; EN:6075) | n/a | one call, `applyOnboardingStructure`, on Continue (AJ:1232-1235) |
| 2 | City, one per row | free-text `TextField`, 10rem wide, placeholder "City" (AJ:1327-1338) | yes for every named row | saved answer, else the first branch's city, else empty; a new row copies row 1's city (AJ:1099-1102, 1368) | checked only on Continue: "Add a city for this branch" (AJ:1199-1204; BR:11; EN:6065). The server also refuses an empty city (`services/platform/tenancy/console.ts:1945`; `domain/src/structure.ts:253`) | same call |
| 3 | Remove branch | icon button on rows after the first (AJ:1339-1357) | n/a | n/a | n/a | n/a |
| 4 | Add a branch | small secondary button, disabled at the plan limit (AJ:1362-1376; EN:6062) | n/a | n/a | n/a | n/a |
| 5 | Plan limit | caption "Your {plan} plan includes {max} branches." (AJ:1377-1384; EN:6067) | n/a | from `useAcademyPlan()` | warning colour when over (AJ:1111, 1378) | n/a |
| 6 | First season | `TextField`, name only (AJ:1388-1403) | no | `defaultSeason(today).name`, for example "2026/27" (AJ:1090, 1104; DOM:545-554) | none on the client | same call; dates are fixed from `defaultSeason` (AJ:1215-1220) |
| 7 | Season dates | hint text only, "From 2026-09-01 to 2027-06-30" as raw ISO (AJ:1397-1401; EN:6084) | n/a | `defaultSeason` | n/a | n/a |
| 8 | Teams from the template | one `SportTeamsRow` per enabled sport, age-group chips with all / none (AJ:1405-1425) | no | the template's `defaults` are **ticked**, for example football U8, U10, U12 (AJ:1109; DOM:432-464) | n/a | same call; teams go to the first branch (`console.ts:1913`) |
| 9 | Footnote | "{n} teams will be created at {branch}." (AJ:1251-1257; EN:6081) | n/a | n/a | n/a | n/a |

- Server behaviour: branches are reused by scope id, a live season is reused, a team with an existing
  name is skipped (`console.ts:1913`, `:1950-1964`). When a live season already exists, the typed
  season name is not applied (`console.ts:1950-1964`).
- Sign-up already creates a scope node called "Main branch" in English (`tenancy/signup.ts:278-282`).
  Whether a structure branch with a city exists before this step was not checked. The step treats
  `organizations[0].branches[0]` as the main branch (AJ:1080, 1212).
- Skippable.

#### Step 7. `staff`: "Invite your staff" (AJ:1436-1612)

| # | Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Email addresses | token field: comma, space, Enter or blur commits; tags with remove (AJ:1524-1577) | no | saved draft list (AJ:1449) | each address parsed by `parseInviteEmails` (DOM:400-413); invalid text blocks Continue (AJ:1486) | `createStaffInvite` per address, one after another, on Continue (AJ:1506-1518) |
| 2 | Role | `EnumCombobox` coach / head coach / front desk, filtered by business type (AJ:1580-1591) | yes (always set) | coach (AJ:1452-1454) | n/a | same |
| 3 | Team (optional) | `EnumCombobox`, "Any team", disabled when no teams exist (AJ:1592-1607) | no | any team | n/a | same |

- Continue label: "Send N invites" when addresses are pending, else "Continue" (AJ:1497-1501;
  EN:6037). Continue with no address completes the step with `invited: 0` (AJ:1520).
- Skippable.

#### Step 8. `fees`: "Fees and payments" (AJ:1624-1973). Part two, see section 4.

#### Step 9. `sample`: "Start with sample data?" (AJ:1977-2034)

| Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- |
| Sample size | radio cards: none, minimal, full (AJ:2014-2031) | always set | none (AJ:1981-1983) | n/a | `loadOnboardingSample`, queued in the background, on Continue (AJ:1999-2010) |

- Continue label: "Start empty" or "Load sample data" (AJ:1991-1993). No Skip (AJ:1995).

#### Finish page: "Your academy is ready" (AJ:2108-2166)

- `Celebration`: the pennant illustration with a spring, still under reduced motion (CEL:25-37).
  It plays every time the page mounts, including when a complete run is opened again (JR:89).
- Subtitle: "Next: add athletes and families. Anything you skipped is waiting on the dashboard."
  (EN:5737).
- "What's ready": a two-column grid of 8 steps (sample excluded). A step is ticked when it is in
  `run.completed`; otherwise a hollow circle, with "skipped for now" only in screen-reader text
  (AJ:2113-2150).
- Sample status (progress bar, ready, or failed with Retry) and what the sample contains
  (AJ:2045-2104; FX:16-34).
- "Next steps": "Add your athletes" (to `/people/athletes/new`) and "Invite families" (to
  `/people/guardians`) with live counts (FX:40-86); "Get the app" with two QR codes and new-tab links
  (FX:95-137).
- One action: "Go to the dashboard", to `/?welcome=1` (AJ:2118-2121).
- No academy logo or colour: the frame always wears Academorix colours by design (WF:26-29).

### 1.3 Personal journey (every member, console)

Order: `language → appearance → notifications → preferences → security → tour`, then "You're all
set" (DOM:33-40; PJ:58-89). Skippable: all except `security` (PJ:649).

#### Step 1. `language`: "Choose your language" (PJ:139-186)

| Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- |
| Language | radio cards, every non-QA locale, beta marked (PJ:168-183) | always set | saved answer, else current locale; a resumed answer is applied on mount (PJ:142-149) | n/a | user setting `appearance.locale` on Continue (PJ:161-166). Applies to the page at once (PJ:151-154) |

#### Step 2. `appearance`: "Make it yours" (PJ:228-320)

| Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- |
| Mode | two choice cards, Light / Dark, with previews (PJ:257-282). No "System" | always set | saved answer, else the current mode (PJ:237-242) | n/a | `PATCH /identity/me/appearance` on Continue (PJ:252-255) |
| Colour | radio cards, 11 presets including "Academy colours" (PJ:284-317; DOM:320-332) | always set | saved answer, else the current preset, else `academy` (PJ:232-236) | n/a | same; previewed at once through the theme runtime (PJ:295) |

#### Step 3. `notifications`: "What should we tell you about?" (PJ:326-549)

| # | Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Matrix: 7 categories × Push, Email | `Switch` per cell (PJ:404-455) | n/a | push on for schedule, safeguarding, payments; email on for payments, documents; marketing off (DOM:299-308) | n/a | `updateNotificationPreferences` on Continue (PJ:381-400) |
| 2 | Locked cells (safeguarding push and email) | disabled `Switch` held on, a decorative lock icon, aria label "… always on" (PJ:426-447; EN:5927) | n/a | on | n/a | not sent (PJ:385) |
| 3 | Locked caption | "Locked updates can't be turned off: they keep children safe and accounts secure." (PJ:456-459; EN:5928) | n/a | n/a | n/a | n/a |
| 4 | Quiet hours | `Switch` (PJ:462-479) | no | on, 22:00 to 07:00 (PJ:336-340; `domain/src/notifications.ts:605-609`) | n/a | same write |
| 5 | Quiet hours start / end | `TextField` with a browser `<input type="time">` (PJ:480-498) | when quiet hours are on | 22:00, 07:00 | `HH:MM` regex (PJ:373); Continue silently disabled when invalid (PJ:377) | same write |
| 6 | Daily email digest | `Switch` (PJ:502-520) | no | off (PJ:341) | n/a | digest at 18:00 for announcements, documents, messages (PJ:387-398) |
| 7 | Desktop notifications | `Switch`, asks the browser for permission (PJ:365-371, 521-540) | no | off (PJ:342) | turns itself off if refused | run answers only |

#### Step 4. `preferences`: "A few preferences" (PJ:553-615)

| Field | Control | Required | Default | Saved by, when |
| --- | --- | --- | --- | --- |
| Numbers | radio cards, Latin / Arabic-Indic (PJ:580-594) | always set | current setting | user setting `appearance.digits` on Continue (PJ:571) |
| Use this computer's time zone ({zone}) | `Switch` (PJ:595-612) | no | on (PJ:563) | timezone patch when on (PJ:572-576) |

#### Step 5. `security`: "Protect your account" (PJ:619-697)

- Two cards, passkey and two-step, side by side from `sm` (PJ:666). Each has "Set up" or "Manage",
  which **navigates to `/me/security?return=/onboarding/personal`** (PJ:682-687; `integrations.ts:65-68`).
  That page is inside the console shell and shows a "Back to setup" link (`me-security.tsx:80-91`).
- No Skip (PJ:649). Continue reads "I'll do it later" until enrolled (PJ:647) and completes with
  `{ later, required }` (PJ:656).

#### Step 6. `tour`: "Find your way around" (PJ:112-135)

- A list of the three header controls. Continue completes `{ shown: true }` (PJ:121). Skip is the
  runner's skip.

#### Finish page: "You're all set, {name}" (PJ:701-757)

- Same `Celebration` (pennant, spring, still under reduced motion).
- Four lines (language, appearance, notifications, preferences): tick when completed, hollow circle
  otherwise (PJ:709-743). A fifth line for security reads "Security: reminder added to Settings" with a
  warning shield when put off, using `answers.security.later` or `skipped` (PJ:708, 744-753). This
  page handles "later" correctly; the academy page does not.
- One action: "Go to the dashboard", to `/` (PJ:717-720).

### 1.4 Every way out of a journey

| # | Where | What it does | file:line |
| --- | --- | --- | --- |
| 1 | Every step, top right | "Finish later": defers the run, navigates to `/` | WF:94-98; JR:162-165 |
| 2 | Personal, security step | "Set up" / "Manage" navigates to `/me/security?return=…` inside the console shell | PJ:682-687 |
| 3 | Academy, fees step (part two) | "Edit" link to `/settings/invoicing` when an invoicing entity exists | AJ:1893-1895 |
| 4 | Academy, fees step (part two) | "Connect Stripe": full-page redirect to Stripe, returns to `/onboarding/academy` | AJ:1675-1680 |
| 5 | Academy, fees step (part two) | "I already have a Stripe account": full-page redirect to Stripe OAuth | `dashboard/settings/connect-oauth.ts:15-22` |
| 6 | Academy finish | "Add your athletes", "Invite families" links; "Go to the dashboard" | FX:66-82; AJ:2118-2121 |
| 7 | Academy finish | "Get the app" store links, new tab | FX:129 |
| 8 | Personal finish | "Go to the dashboard" | PJ:717-720 |
| 9 | `JourneyAutoOpen` | Sends a person on a console route back into a journey (rules in 1.1) | JG:36-49 |
| 10 | `OnboardingGate` | Signed out goes to sign-in | ROOT:199-202 |

Rows 6 to 8 happen after the run is complete and are fine. Row 1 is the person's own choice.

### 1.5 How the finish pages decide what is "ready"

- Academy: `ok = run.completed.includes(id)` for the eight steps before `sample` (AJ:2113-2115).
  Completed means Continue was pressed, whatever was done. "I'll do it later" on security is a
  completion (AJ:330). Staff with no invite is a completion (AJ:1520). Fees with cards chosen but
  Stripe not connected is a completion (AJ:1732).
- Personal: `run.completed` for four steps; security from `answers.security.later` or `skipped`
  (PJ:706-714).

---

## 2. Problems found

Numbered by how much they hurt a founder walking the journey for the first time. Each names its
backlog id where one exists.

**P1. Security put off shows as ready (R16).** "I'll do it later" calls `ctx.complete` with
`later: true` (AJ:317, 330), and the finish page ticks anything in `completed` (AJ:2113-2115). So
Security is ticked. The same family of fault appears three more times:

- the progress bar ticks every step before the current one, skipped or not (WF:136, 154-160);
- the server's `done` counts skipped steps as done (SVC:270), so the resume card's "4 of 9" includes
  skips (RC:62, 89);
- steps that were "completed" with nothing done are ticked: staff with no invite (AJ:1520), fees
  without Stripe (AJ:1732).

**P2. The founder's security reminder never shows.** The server computes `securityReminder` for the
academy run too (SVC:272-274), but the resume card reads only `personal.securityReminder` (RC:41).
The founder has no personal run in use, so the reminder the step promises ("we'll keep a reminder in
Settings", EN:6002) does not appear. The finish subtitle also says "Anything you skipped is waiting on
the dashboard" (EN:5737), but the resume card hides a complete run (RC:31-32). No backlog id; it is
part of R16.

**P3. Returning does not land on the step left (R10, S16).** The runner resumes on
`run.currentStep`, the first step neither completed nor skipped (JR:89; DOM:183-189, 215, 224). The
step on screen is never recorded. Cases:

- Back from Staff to Profile, then Finish later or a reload: the person comes back on Staff, not
  Profile. A draft typed on Profile is kept, but only shown if Profile is opened again (HOOK:313-318).
- A skipped step is never offered again on resume; only Back reaches it.
- Coming back from Stripe (part two) lands on the first unfinished step, which is usually Fees, but
  only by coincidence.

**P4. A founder can be sent out of the journey mid-way, and possibly bounced back (R10, S16).**

- Personal security sends the person to the dashboard's security page (PJ:682-687) (S14).
- Fees "Edit" goes to Settings (AJ:1893) (R9, part two).
- Likely bounce, not seen in a browser: sign-up enters the journey directly (`sign-up.tsx:313`), so
  `JourneyAutoOpen` never marks the run as opened (JG:46-48). While the run is in progress and not
  deferred, the server says `autoOpen: true` (SVC:269; DOM:267-270). The local `autoOpen: false`
  written on each action (HOOK:361-363) is replaced when the summary refetches after the drain
  (HOOK:239). So a founder who follows the Fees "Edit" link is probably sent back to
  `/onboarding/academy` as soon as the summary refetches on the settings page.

**P5. Structure step asks for what it could assume (M15, M6, T6).**

- The first branch row is called "Main branch" (AJ:1093-1097; sign-up also names the scope node
  "Main branch", `signup.ts:281`), not the academy's name.
- The founder must type a city or meet a red error on Continue (AJ:1199-1204). Nothing is prefilled
  unless a city already exists.
- The plan limit is a loose caption, "Your Pro plan includes 2 branches." (AJ:1377-1384), not an
  allowance. The "Add a branch" button simply greys out at the limit with no reason (AJ:1363).
- Rows beyond the plan limit are dropped silently on save (BR:10).
- Template teams are ticked by default (AJ:1109; DOM:433-463). An academy that brings its own teams
  gets 3 extra teams per sport, which then sit beside the imported ones (T6).
- With AI on, the "Describe it" tab is the default and Continue stays disabled until the founder
  switches tab (AJ:1072, 1245): one extra click that is not explained.
- The step hard-codes the level word "branch" in its strings (EN:6062-6075). AGENTS.md rule 10 and
  `docs/standards/ui.md` §6 say level words come from the scope tree.

**P6. City is free text (M5).** A 10rem `TextField` (AJ:1327-1338). Typos and spelling variants
("Abu Dhabi", "Abudhabi", "أبوظبي") will all be stored. The server requires a city
(`console.ts:1945`; `structure.ts:253`), so "leave it empty" (M15 option) is not possible without a
server change. No geo service exists (owner answer, backlog Q2).

**P7. First season is a name only (M7).** The dates are fixed by `defaultSeason` (AJ:1215-1220) and
shown as raw ISO text, "From 2026-09-01 to 2027-06-30" (AJ:1397-1401). An academy whose season runs
January to December cannot say so. If a live season already exists, the typed name is ignored
without a word (`console.ts:1950-1964`).

**P8. Plan step shows list prices, not the founding offer (L13).** Three plan cards at list price
(AJ:395-410). An invited founder who saw "Pro, AED 249" at sign-up now reads "AED 449" for Pro. The
offer lane (uncommitted, see section 0) adds `offer` to the invite and to `tenant_plans`; the plan
view the step reads (`useAcademyPlan`, `api/src/react/signup.tsx:137-140`) does not carry it yet.

**P9. Personal security leaves the journey (S14).** See P4. The academy journey already enrols in
place with the same cards (AJ:348-349), so the components exist. Layout differs: personal is side by
side from `sm` (PJ:666), academy is stacked (AJ:348-349).

**P10. Theme switches when leaving the personal journey (S15).** Most likely cause, from the code
(not reproduced):

1. `ThemeSync` is the only thing that feeds the academy theme and the member's saved appearance into
   the theme runtime (TSYNC:18-64). It is mounted under `ConsoleGate` (ROOT:165) but not under
   `OnboardingGate` (ROOT:195-209). `MemberConfigSync` is likewise only under `ConsoleGate`
   (ROOT:161).
2. So inside the journey the runtime is unfed. "Academy colours" paints whatever the sign-in page fed
   (brand colour and logo only, `components/auth/auth-frame.tsx:56-63`), or the Academorix baseline
   when nothing was fed. That is the "green then purple".
3. The appearance step saves to the server (PJ:253). The save's optimistic update writes the cached
   Member Config only if it is already loaded (`api/src/react/theming.tsx:112-113`). On onboarding
   routes it usually is not. The browser copy of Member Config is refreshed only by
   `MemberConfigSync` after a fresh fetch (`components/config-gate.tsx:229-236`).
4. On entering the dashboard, `MemberConfigSync` seeds the query from that older browser copy
   (`initialData`, 60 s `staleTime`, `api/src/react/config.tsx:70-80`). `ThemeSync` feeds its
   appearance as `serverAppearance` (TSYNC:43-47). The runtime then overwrites the person's choice in
   state and in `localStorage` (THEME:199-209). The older saved preference (dark + mint) wins until a
   fresh fetch arrives, and if the copy is under 60 s old there is no refetch at all.
5. Going back to the journey keeps whatever `ThemeSync` fed last: its unmount clears only `persist`
   (TSYNC:60).

A second, smaller factor: with no feed, the runtime skips painting while a pre-paint record exists for
the last academy (THEME:149), so a choice made on an onboarding route opened by a fresh page load may
not paint at all. PR 869 added the branding preview path (`setPreview`) but did not change this.

**P11. Quiet hours use a browser time input (S12).** `<Input type="time">` inside a `TextField`
(PJ:483-495), checked with a regex (PJ:373). An invalid value disables Continue with no message
(PJ:377). The installed `@heroui/react` ships a `TimeField`; the installed `@heroui-pro/react`
(1.0.0-beta.10) has no time field (component folders checked in `node_modules`).

**P12. Locked notification rows do not say why (S13).** The lock is decorative and not pressable
(PJ:446). One generic caption covers all rows (PJ:456-459). The domain already has a reason per
category, for example safeguarding: "Safeguarding notices keep children safe and are always
delivered, even in quiet hours." (`domain/src/notifications.ts:93-98`).

**P13. Finish pages are a list, not a moment (R15, S17).** No academy logo or colour (WF:26-29); the
pennant replays on every visit (CEL:30-37; JR:89); "What's ready" is an 8-item grid where skipped
steps are only a hollow circle (AJ:2130-2150); next steps are two links plus large QR codes (FX:40-137);
no "Invite staff" card, no import entry (S2); "Go to the dashboard" is the only, and primary, action
(AJ:2118-2121).

**Smaller findings.**

- Profile forces the member's colour preset to `academy` on save (AJ:493), overwriting a personal
  choice made elsewhere.
- Profile stores the country only as a reporting currency (AJ:481); Fees reads the country back from
  the run's answers or the currency (AJ:1636-1639).
- R8 (VAT number accepts anything) looks addressed in this code: per-country rules (DOM:371-389) and
  Continue blocks an invalid number (AJ:1690, 1695). Verify on staging. Part two.
- The personal journey offers Light and Dark only; the runtime supports "system" (`DEFAULT_APPEARANCE`
  in `packages/figentra/theming/src/core/input.ts:53-57`). Not raised by the owner; noted only.

---

## 3. The ideal map

### 3.1 Rules for both journeys

**Skip and "later".**

- "Skip for now" and "I'll do it later" both record `skip` on the run. Nothing that was not done is
  recorded as `complete`.
- A step is shown as one of four states, from a pure function (`stepState`, see section 5):
  `done` (tick), `to_finish` (hollow ring plus the words "to finish", visible, not only for screen
  readers), `current`, `upcoming`.
- `to_finish` is decided from the run and from live facts, not from the run alone: security is done
  when a passkey or two-step exists now (`useMySecurity`), even if it was put off earlier; staff is
  `to_finish` when no invite was sent; fees (part two) keeps today's rule until part two.
- The progress bar, the resume card ("3 done, 2 to finish") and both finish pages read the same
  function.

**No exits mid-way.**

- Nothing inside a step navigates to a console route. Anything that must open elsewhere opens in a
  sheet or drawer inside the journey, in a new tab, or waits for the finish page.
- "Finish later" stays: it is the person's choice and is labelled as leaving.
- The gate counts a journey as opened when the journey route mounts, not only when the gate opened
  it, so nothing bounces a person who left on purpose.
- Fees (part two) keeps its exits until part two; they are listed in section 4.

**Resume.**

- Record the step on screen each time it changes: in the browser cache at once and on the server
  (new `last_step` on the run). On return: the finish page if the run is complete (no celebration),
  else the recorded step, else today's `currentStep`.

**Theme.**

- The journeys get the same theme feed as the console (`ThemeSync` and `MemberConfigSync` mounted
  for onboarding routes too). What a person picks is what they see, and the dashboard shows the same
  thing.
- A server appearance older than the person's own newer choice never overwrites it (compare
  `updatedAt`, like `pickDraft`).
- Decision to confirm: this lets the academy theme paint the journey frame once branding is saved.
  WF:26-29 says the frame always wears Academorix colours. Recommendation: accept it; before branding
  the academy theme is empty, so the founder still sees Academorix colours until they choose their
  own.

**Controls.** Every value list is a searchable combobox (`EnumCombobox`), per `docs/standards/ui.md`
§"Choosing a value". Two to five view options stay a segmented control. Info is `InlineHelp` only.

### 3.2 Academy journey: target

Order unchanged: `security → plan → profile → sports → branding → structure → staff → fees → sample`.
The dependency reasons in DOM:43-48 still hold. The changes are inside steps.

#### 1. `security`: "Protect your account"

| Order | Field | Default / prefill | Notes |
| --- | --- | --- | --- |
| 1 | Passkey card (`PasskeysCard once`) | shown first | enrols in place |
| 2 | Two-step card (`TwoFactorCard`) | beside it | enrols in place |

- Layout: side by side on desktop, stacked on phones (`grid gap-4 lg:grid-cols-2`).
- Primary: "Continue" once enrolled. Secondary: "I'll do it later", records `skip`; shown as "to
  finish" and the reminder appears on the dashboard (fix RC:41 to read the academy run too).
- Clicks: passkey 3 (add, device prompt, Continue); later 1.

#### 2. `plan`

- When the server says the invite carried an offer: **one confirmation card**. "Pro · AED 249 a
  month · locked for 12 months", the trial line, and the plan's limits. No list price, no other plans,
  no strike-through. Primary "Continue"; no Skip (there is nothing to skip). Records
  `complete { plan, offer }`.
- When there is no offer: today's plan cards, unchanged.
- The card reads the offer from the plan view (`useAcademyPlan`) once the L13 lane exposes it; the
  price is `offerMonthlyPrice` formatted with `formatMoney`, never a literal.
- Clicks: 1.

#### 3. `profile`

| Order | Field | Default / prefill |
| --- | --- | --- |
| 1 | Academy name | sign-up name |
| 2 | Type | sign-up type |
| 3 | Country | sign-up country |
| 4 | How many athletes? | none (optional) |
| 5 | How many staff? | none (optional) |
| 6 | Just for you: language, appearance | current |

- Unchanged except: save the member's mode without forcing `preset: "academy"` (keep their preset).
- Primary "Continue", secondary "Skip for now". Clicks: 1 to 3.

#### 4. `sports`

- Unchanged: prefilled from sign-up. Clicks: 1.

#### 5. `branding`

- Unchanged (L6 to L10 are done in PR 869). Clicks: 2 to 4 (swatch, logo, Continue).

#### 6. `structure`: "Branches, season and teams" (M15, M6, T6, M5, M7)

Three summary rows, each settled and editable on demand.

| Order | Row | Settled view | Edit view | Default / prefill |
| --- | --- | --- | --- | --- |
| 1 | Main branch | "<Academy name> · <City>" with a "Main" chip and an "Edit" button | name `TextField`; City combobox (below) | name: the profile answer, else the tenant name; city: the capital of the academy's country |
| 2 | Allowance | info line "1 of 2 branches on Pro" with a meter (`ProgressBar`) and `InlineHelp` ("Your plan includes 2 branches. You can change plan later in Billing.") | n/a | from `useAcademyPlan()` limits and the rows on screen |
| 3 | Add another branch | secondary button under the allowance; at the limit it is disabled and the allowance line says why | adds an editable row (name empty, city = main branch's city) with Remove | n/a |
| 4 | Season | "2026/27 · 1 Sep 2026 to 30 Jun 2027" with "Edit" | season name `TextField` and a date range picker (`DateRangePicker` from `@heroui/react`) | `defaultSeason(today)`; dates formatted by locale. If a live season already exists, show it read-only with a one-line note |
| 5 | Teams | "No teams yet. Import your own after setup, or add from a template." with "Add from a template" | one `SportTeamsRow` per sport, **nothing ticked**; each has "Use suggested (U8, U10, U12)" as one click | none |
| 6 | Footnote | "Creates 1 branch, the 2026/27 season and no teams." | n/a | n/a |

City combobox (M5):

- `EnumCombobox` of the academy's country's cities from a new built-in list in
  `packages/academorix/domain` (six countries: AE, SA, BH, KW, OM, QA), localised names, capital first.
- Last option "Other": shows a free-text field for the city name (max 80).
- Stored as today: the branch's `city` string. No server change.

AI "Describe it" (when on): a secondary button, "Describe your academy instead", opening the
describe panel in place. A draft fills the summary rows; it never becomes the default view, so
Continue is available from the start.

Primary "Continue", secondary "Skip for now". Clicks: 1 when the capital is right; 4 when not (Edit,
pick city, Done, Continue); plus 1 per sport for suggested teams.

Server: name the main branch after the academy at sign-up (`tenancy/signup.ts:278-282`, today "Main
branch"), so a founder who skips the step still sees their name. The step's apply already renames the
first row (AJ:1212-1213). Coordinate with the L13 lane, which is editing `signup.ts`.

#### 7. `staff`

| Order | Field | Default |
| --- | --- | --- |
| 1 | Email addresses | empty |
| 2 | Role | Coach |
| 3 | Team (optional) | Any team |

- Primary "Send N invites" when addresses are pending. With no address, the primary reads "I'll
  invite later" and records `skip` (shown "to finish"). Clicks: 2.

#### 8. `fees`: part two, unchanged here.

#### 9. `sample`

- Unchanged. "Start empty" is a real choice and counts as done. Clicks: 1 or 2.

#### Finish page: "Your academy is ready" (R15)

| Order | Block | Content |
| --- | --- | --- |
| 1 | Celebration | a confetti burst once, only when the run completes in this session (not when the page is opened again); under reduced motion no movement, a static tick. A new visual pattern: add it to `docs/standards/ui.md` first (AGENTS.md rule 11) |
| 2 | Lead | the academy's logo and name, in the academy's colour, with "by Academorix" as the small lockup (as `LogoHandover`, ui.md §5b) |
| 3 | What's ready | a compact summary: done items with a tick on one line or two; "To finish" items with a hollow ring and the words "to finish", each with "Finish now", which reopens that step inside the journey (`/onboarding/academy?step=<id>`). Sample status line under it |
| 4 | Next steps | three cards, one primary: **Import or add athletes** (primary; to `/people/athletes/import`, with "or add one by one"), **Invite staff** (shows "2 invited" when the staff step sent some), **Invite families** (to `/people/guardians/import`) |
| 5 | Get the apps | a reserved, empty slot. Another branch adds the block. Today's QR list moves out of "Next steps" |
| 6 | Secondary | "Go to the dashboard" (to `/?welcome=1`) |

Clicks: 1.

### 3.3 Personal journey: target

Order unchanged: `language → appearance → notifications → preferences → security → tour`.

| Step | Fields in order (defaults) | Primary / secondary | Clicks |
| --- | --- | --- | --- |
| `language` | Language radio cards (current locale) | Continue / Skip for now | 1 |
| `appearance` | Mode (current), Colour preset (current, else "Academy colours"); both paint at once now that the journey is fed | Continue / Skip for now | 1 to 3 |
| `notifications` | Matrix (DOM defaults); locked rows keep the switch on and disabled, with `InlineHelp` beside the category label giving that category's `mandatoryReason`; Quiet hours switch (on), Start and End as `TimeField` (22:00, 07:00; 12 or 24 hour by locale; the field's own error text, Continue never silently disabled); Daily digest (off); Desktop notifications (off) | Continue / Skip for now | 1 |
| `preferences` | Numbers (current), Use this computer's time zone (on) | Continue / Skip for now | 1 |
| `security` | Passkey card then two-step card, enrolling in place, side by side on desktop, stacked on phones | Continue once enrolled / "I'll do it later" records `skip` | 3 or 1 |
| `tour` | Three items | Continue / Skip for now | 1 |

Notes:

- S13: `InlineHelp` beside the label is the existing pattern (ui.md §5a). A pressable lock that opens
  a popover would be a new pattern and needs ui.md first. Recommendation: `InlineHelp` beside the
  label, the lock stays as a state mark.
- S12: the owner asked for "the HeroUI Pro time field". The installed Pro package has none; the
  HeroUI v3 `TimeField` in `@heroui/react` is the match. Confirm with the owner.

Finish page: "You're all set, {name}" (S17). The same parts as the academy page: celebration once,
the academy's logo and colour leading, the same compact "What's ready" with "to finish" (security
put off shows there), the reserved apps slot, and "Go to the dashboard" as the one action.

### 3.4 Clicks for a typical founder

Founder: adds a passkey, takes the offer, accepts the profile, keeps sign-up sports, picks a swatch
and uploads one logo, one branch in a city that is not the capital, no template teams, invites two
coaches, starts empty. Typing is not counted. Fees are part two and left out of both columns.

| Step | Today | Target |
| --- | --- | --- |
| Security | 3 | 3 |
| Plan | 1 | 1 |
| Profile | 1 to 3 | 1 to 3 |
| Sports | 1 | 1 |
| Branding | 4 | 4 |
| Structure | 2 to 6 (tab when AI is on; city field; Continue; often a second Continue after the city error; untick teams per sport if they bring their own) | 1 when the capital is right; 4 when not (Edit, pick city, Done, Continue) |
| Staff | 2 | 2 |
| Sample | 1 | 1 |
| Finish | 1 | 1 |
| **Total** | **16 to 22** | **15 to 20** |

The click count barely moves. The gains are elsewhere: no red error on Structure, no extra teams to
untick, no trip out of the journey, a returning founder lands where they left, and the finish page
tells the truth.

---

## 4. Part two: fees and Stripe, as it is today

Items R5, R6, R7, R8, R9, R11, S3. Mapped only. Nothing here is proposed for part one.

`fees`: "Fees and payments" (AJ:1624-1973). Skippable.

| # | Field | Control | Required | Default | Validation | Saved by, when |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Payment methods | four checkbox cards: card, Apple Pay, bank transfer, cash; card and Apple Pay marked "via Stripe" (AJ:1735-1766) | at least one in use (AJ:1695, 1787-1794) | card, cash (AJ:1643) | n/a | settings `tenant:payments` on Continue (AJ:1710-1716) |
| 2 | Collect offline | `Switch`; disables card and Apple Pay (AJ:1767-1786) | no | off (AJ:1644) | n/a | same |
| 3 | Stripe Connect | alert with "Connect Stripe" / "Continue set-up" and "I already have a Stripe account", when card is chosen and not offline (AJ:1797-1856) | no | status from `useConnectStatus` | both buttons disabled without a passkey or two-step (AJ:1828, 1846) (R5, S3) | full-page redirect to Stripe (AJ:1675-1680; `connect-oauth.ts:15-22`) |
| 4 | Invoicing entity, when one exists | summary line, VAT summary, "Edit" link to `/settings/invoicing` (AJ:1878-1896) (R9) | n/a | n/a | n/a | n/a |
| 5 | Legal name, when no entity | `TextField` (AJ:1899-1908) | no | tenant name (AJ:1645-1647) | n/a | `createBusinessEntity` on Continue, if not empty (AJ:1722-1731) |
| 6 | VAT status, when the country has VAT | radio cards: registered, not registered, exempt (AJ:1909-1923) | always set | not registered (AJ:1648-1650) | n/a | same |
| 7 | VAT number, when registered | `TextField` with the country's format hint (AJ:1924-1939) | yes when registered | empty | per-country rule (DOM:371-389), red after blur or typing (AJ:1689-1691) (R8) | same |
| 8 | Joining mid-cycle | `EnumCombobox` daily, none, next (AJ:1951-1964) (R11) | always set | daily (AJ:1653) | n/a | settings `tenant:memberships` (AJ:1717-1721) |
| 9 | Plans note | "Membership plans and prices are set in Finance → Plans" alert (AJ:1965-1970) (R11) | n/a | n/a | n/a | n/a |

Exits from this step: rows 3, 4 and 5 of the table in 1.4. They stay until part two. The recommended
decision for R5 / S3 ("never disable the Stripe buttons; ask for the passkey in place") belongs to
part two.

---

## 5. Build order for part one

Each item names the files it touches. Pure functions go in `packages/academorix/domain` with unit
tests beside them; screens stay thin.

1. **Pure journey-state functions** (`packages/academorix/domain/src/onboarding.ts`,
   `onboarding.test.ts`):
   - `stepState(run, stepId, facts, current)` returning `done | to_finish | current | upcoming`;
     `facts` carries live truths (security enrolled, invites sent).
   - `resumeStep(run, lastStep)`: finish when complete, else `lastStep` when it is a step of the
     journey, else `currentStep`.
   - `journeyProgress(run, facts)` for the resume card: done and to-finish counts.
   - `branchAllowance(rows, limit)` returning used, limit, `atLimit`, and never dropping rows
     silently (replace the slice in `branch-rows.ts:10`; update `branch-rows.ts` and its test).
   - `defaultStructure({ academyName, country, today })`: main branch name and capital, season, no
     teams.
   - `seasonFromRange(name, start, end)` with the same checks the server's `validateSeason` makes.
   - `pickAppearance(local, server)`: newest `updatedAt` wins (mirror of `pickDraft`).
2. **City list**: done in `packages/academorix/domain/src/cities.ts` (commit b65134347):
   `citiesOf(country, locale)` (capital first), `capitalOf(country)`, `cityByName(country, name)`;
   en / ar / ru names live on each row, the stored value stays the English name.
3. **Resume on the step left** (backend, low risk): migration adding `last_step` to `journey_runs`
   (`services/platform/onboarding/migrations/`), entity in `entities.ts`, a small idempotent
   `PUT /onboarding/runs/:runId/position` in `api.ts`, wire type in
   `packages/academorix/api/src/onboarding.ts`, hook in `api/src/react/onboarding.tsx` (cache first,
   server debounced), runner in `journey-runner.tsx` using `resumeStep`. Tests: `runs.test.ts`
   (position never moves status or sets), isolation test unchanged in shape.
4. **Skips recorded as skips; progress tells the truth (R16, P1, P2)**: `academy-journey.tsx`
   (security "later" and staff "invite later" call `skip`), `personal-journey.tsx` (security),
   `wizard-frame.tsx` (four states from `stepState`), `resume-card.tsx` (read the academy run's
   reminder; "to finish" count), `services/platform/onboarding/api.ts` (summary returns `completed`
   and `skipped` counts separately; keep `done` for the mobile cards until they move).
5. **Gate** (`journey-gate.tsx`, `journey-runner.tsx`): extract `autoOpenTarget(summary, pathname,
   seen)` as a pure function with tests; the runner marks its run as opened on mount.
6. **Theme in the journeys (S15)**: `app/root.tsx` (mount `MemberConfigSync` and `ThemeSync` in
   `OnboardingGate`, or one shared signed-in sync used by both gates), `lib/theme-sync.tsx` (feed
   server appearance through `pickAppearance`), `api/src/react/theming.tsx` (the appearance save also
   refreshes the stored Member Config copy), comment in `wizard-frame.tsx:26-29`. Verify in a browser
   with the S15 steps before closing.
7. **Personal security in place (S14)**: `personal-journey.tsx` uses `PasskeysCard once` and
   `TwoFactorCard`; both journeys use the side-by-side-on-desktop layout; check the two cards at half
   width in `routes/me-security.tsx`. Remove the journey's use of `SECURITY_ROUTES` (`integrations.ts`;
   the resume card may keep it, as it lives on the dashboard).
8. **Notifications (S12, S13)**: `personal-journey.tsx` (`TimeField`, `InlineHelp` with
   `CATEGORY_INFO[c].mandatoryReason`). New i18n keys in `packages/figentra/i18n/locales/{en,ar,ru}.json`.
9. **Structure step (M15, M6, T6, M5, M7)**: move `StructureStep` out of `academy-journey.tsx` into
   `structure-step.tsx` (the big file is shared with other lanes); `sport-teams-row.tsx` (start
   unticked, "Use suggested"); `branch-rows.ts`; the domain functions above. Backend: name the main
   branch after the academy at sign-up (`services/platform/tenancy/signup.ts`, after the L13 lane
   lands). i18n keys.
10. **Plan step offer card (L13)**: `academy-journey.tsx` `PlanStep`. The server half landed in
    commit 523a1a8cc: `GET /tenancy/plan` carries `offer` (`key`, `plan`, `monthly` in minor units,
    `lockMonths`, `applies`). Show the card only when `offer?.applies`. Money: high risk, separate
    review as the triage says.
11. **Finish pages (R15, S17, S2)**: `celebration.tsx` (celebrate once; reduced-motion safe),
    `finish-extras.tsx` (three cards, the apps slot, QR list moved out), `academy-journey.tsx`
    `AcademyFinish`, `personal-journey.tsx` `PersonalCelebration`, both reading `stepState`. The
    confetti pattern goes into `docs/standards/ui.md` first.
12. **Guard against new exits**: a small console test that fails when a step component in
    `components/onboarding/` calls `navigate(` or renders a `Link` to a console route, with the finish
    pages, "Finish later" and the part-two fees exits allow-listed.

Unit tests are required for: `stepState`, `resumeStep`, `journeyProgress`, `branchAllowance` (and the
updated `branchRows`), `defaultStructure`, `seasonFromRange`, `pickAppearance`, `citiesFor` /
`capitalOf` / `cityFromChoice`, and `autoOpenTarget`. Existing `reduceRun` and `nextStep` tests in
`onboarding.test.ts` must keep passing unchanged: runs still move forward only.

---

## 6. Not verified, or for the owner

- The bounce in P4 and the theme sequence in P10 are read from the code. Both need a browser check on
  staging before and after the fix.
- Whether a structure branch row with a city exists before the structure step (sign-up creates the
  "Main branch" scope node; the branch record was not traced).
- Whether another dashboard checklist (go-live readiness, `useReadiness`) already lists skipped
  onboarding steps. Only the resume card was checked.
- "HeroUI Pro time field": the installed Pro package has none; the plan uses `@heroui/react`
  `TimeField`. Same for the season date range.
- Letting the academy theme paint the journey frame (3.1, Theme) reverses the WF:26-29 rule. Needs
  the owner's yes.
- Main branch city "left empty" (M15 option) is not possible while the server requires a city; the
  plan uses the capital.
