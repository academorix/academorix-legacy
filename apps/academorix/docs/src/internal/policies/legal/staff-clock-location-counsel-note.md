# Staff clock and location: notice, privacy assessment rows and questions (W23, ACA-1370)

**Draft for counsel review.** This is not legal advice.

| | |
| --- | --- |
| Who reviews | Counsel or the data protection officer (DPO). The owner only forwards it. |
| What we need back | (1) OK or Fix on the notice line in section 2 (English and Arabic). (2) OK or Fix on each assessment row in section 3. (3) An answer to each question in section 5. (4) The sign-off in section 7. |
| By when | TO SET |
| Prepared | 26 November 2026, by the CTO's drafting agent. Facts come from the Workforce code on branch `feat/workforce-w3-w4-w6-2026-11-19-v2` (commit `88be772b7f`, not yet on `development`) and the W5 phone-binding commit `886df8174d`. Every fact names its file. Where the code does not answer, the text says "TO CONFIRM". |
| Decision behind it | CTO, 26 November 2026 (owner: "apply all recommendations"): staff clock-in reads the location **only at the moment of the clock action, never in the background**; the staff member sees a plain notice **before the first clock-in**; clock records are **kept 12 months, then deleted** (an academy setting, ceiling 24 months). |

Files that go with this note:

- `cbc6fc6270:docs/history/reviews/staff-clock-notice/sheet.md` and `staff-clock-notice.csv`: every notice string in English and Arabic,
  with an OK / Fix column, built by `make.mjs` in that folder from `strings.json` and the catalogues.
- `services/academy/workforce/AGENTS.md` and `README.md` (on the branch above): the service's own PII table and rules.

## 1. What the feature does

A staff member clocks in and out on their own phone. The phone sends one location reading with the clock action. The
server compares it with the venue's map pin and keeps only two things: **at the venue, yes or no**, and **the distance
in whole metres**. The latitude and longitude are dropped there and then.

- Server rule: "Position is read at the clock event only and reduced to `at_venue` (yes / no / null) and `distance_m`;
  the latitude and longitude of a phone are never stored, logged, audited or returned. No trail, no biometrics."
  (`services/academy/workforce/AGENTS.md`)
- The clock endpoint is marked `sensitive: true`, so the request body with the coordinates never reaches a trace
  (`services/academy/workforce/api-clock.ts`, `POST /workforce/clock`).
- The distance is computed in `rules-clock.ts` (`placeVerdict`), which never returns the coordinates.
- A manager can also enter a clock event by hand, with a reason of 10 to 500 characters, up to 31 days back. It is
  audited (`POST /workforce/clock/manual`, `rules-clock.ts` `MANUAL_MAX_AGE_MS`, `REASON_MIN`).
- **Status:** the server side is built and tested on the branch. The mobile Staff clock screen (ACA-1365, W18) is not
  built yet. The mobile app has no location permission today (`apps/mobile/store/APP-PRIVACY.md`: "No `expo-location`,
  no geofence on mobile").

The academy's settings (`services/academy/workforce/settings-definitions.ts`):

| Setting | Default | Range | What it does |
| --- | --- | --- | --- |
| `workforce.clock.placeRadiusMeters` | 150 | 50 to 1,000 | Within this distance of the pin counts as "at the venue" |
| `workforce.clock.graceMinutes` | 15 | 0 to 120 | A clock-in later than this after the shift start is flagged `late` |
| `workforce.clock.earlyMinutes` | 30 | 0 to 240 | A clock-in earlier than this before the start is flagged `early` |
| `workforce.clock.missingLocation` | `flag` | `flag`, `refuse` | No reading at all: record it with the flag `weak_location`, or refuse the clock-in. An academy may only choose the stricter `refuse` |

A phone clock-in away from the venue is **refused** on a normal shift (`workforce_not_at_venue`). On an off-site shift it
is recorded and flagged `off_site`; on a shift that allows remote work it is flagged `remote`
(`rules-clock.ts` `decidePhoneClock`).

## 2. The notice line

The staff member sees this once, before their first clock-in on the phone, and can open it again from the Staff clock
screen. It is a notice, not a consent request (see question 1). The full set of strings, including the location-off
messages and the system permission text, is in `cbc6fc6270:docs/history/reviews/staff-clock-notice/sheet.md`.

**English**

> **Your location when you clock in**
>
> When you clock in or out on your phone, the app reads your location once, at that moment only. It never follows you
> in the background.
>
> {academy} keeps only whether you were at the venue (yes or no) and how far away you were, in metres. Your exact
> position is never saved.
>
> The academy's owners, admins and branch managers see your clock times, the yes or no, and the distance.
>
> Clock records are kept for {months} months, then deleted.
>
> [Got it] · How {academy} uses your data

**Arabic** (for a native reader to check)

<div dir="rtl" lang="ar">

> **موقعك عند تسجيل الحضور**
>
> عند تسجيل الحضور أو الانصراف من هاتفك، يقرأ التطبيق موقعك مرة واحدة، في تلك اللحظة فقط. ولا يتتبّعك أبداً في الخلفية.
>
> تحتفظ {academy} فقط بما إذا كنت في المنشأة (نعم أو لا) وبالمسافة التي كنت تبعد عنها بالأمتار. ولا يُحفظ موقعك الدقيق أبداً.
>
> يرى مالكو الأكاديمية ومسؤولوها ومديرو الفروع أوقات حضورك وانصرافك، والإجابة بنعم أو لا، والمسافة.
>
> تُحفظ سجلات الحضور والانصراف مدة {months} شهراً، ثم تُحذف.
>
> [فهمت] · كيف تستخدم {academy} بياناتك

</div>

`{academy}` is the academy's name. `{months}` is the academy's retention setting (12 by default; section 4, F2). In the
app the retention line uses a plural form for each number (see the sheet).

## 3. Privacy assessment rows

The academy is the controller of its staff data and Figentra Technologies FZ-LLC is its processor (DPA v1.0 §2,
`apps/academorix/docs/src/internal/policies/legal/v1.0/dpa.en.md`). These rows are written for the academy's own record of processing and for our DPIA set
(`apps/academorix/docs/src/internal/policies/`).

| Item | Answer | Source |
| --- | --- | --- |
| Purpose | Record a staff member's working time against their shift, and check they clocked in at the venue of the shift. The hours feed timesheets and, with the Payroll add-on, the pay run. | `services/academy/workforce/README.md`; ACA-1343 (W8 timesheets), ACA-1346 (W9 hours into pay) |
| Lawful basis (proposed) | Performance of the employment contract and the employer's legitimate interest in accurate working-time records. Not consent: an employee's consent is rarely free. TO CONFIRM by counsel (question 1). | — |
| Subjects | The academy's staff with a staff role (coaches, front desk, managers and others). TO CONFIRM: staff under 18 and volunteers (owner decision pending, ACA-1372 W24). | `packages/figentra/iam/src/academorix/roles.ts` (`workforce.self` on every staff role) |
| Data collected | One location reading (latitude, longitude, accuracy) with each phone clock action. | `api-clock.ts` `ClockRequest` |
| Data kept | Per clock event: kind (in / out), method (own phone / manager), server time, the phone's own time, offline marker, at the venue (yes / no / unknown), distance in metres, flags (`late`, `early`, `off_site`, `remote`, `offline`, `no_shift`, `no_venue_pin`, `manual`, `weak_location`, `duplicate_in`, `no_open_in`), the shift, a manager's reason and who entered it. | `migrations/1_workforce.up.sql` (`workforce_clock_events`); `rules.ts` `CLOCK_FLAGS`, `rules-clock.ts` `CLOCK_WORDS` |
| Never kept | Latitude, longitude and accuracy (dropped after the distance is computed; not stored, logged, audited or traced). No location trail. No biometrics. | `AGENTS.md`; `api-clock.ts` (`sensitive: true`) |
| Device data (W5) | When a staff member binds their phone: a label, the platform and the public half of a device key. Reads show a fingerprint, never the key. A manager approves the binding. | commit `886df8174d` (`api-devices.ts`) |
| When location is read | Only at the clock action, while the app is open. Never in the background (CTO rule). The mobile build must ask for "while using the app" permission only. | CTO decision 26 Nov; F4 below |
| Who sees it | The staff member (their own events). Owner, admin and branch manager (`workforce.view`). With `workforce.rota.branchManagersSeeAll` off, a branch manager sees only events at venues in their branch. | `README.md` (permissions table); `AGENTS.md` (Known limits) |
| Audit | `workforce_clock.recorded`: ids, kind, method, flags and at the venue only. Never a coordinate, a distance or an accuracy. | `api-clock.ts` (`auditClock`) |
| Retention (decided) | 12 months, then deleted. An academy setting, ceiling 24 months. **Not built yet** (F2). | CTO decision 26 Nov |
| Retention (today in code) | Kept until the academy is erased. A staff member's account erasure clears their link, the at-the-venue answer, the distance, the phone's time, the manager's reason and the device proof; the time, kind, method, flags and shift stay as the academy's record of hours. | `member-erasure.ts` (AGENTS.md table); `erasure.ts` |
| Where | The academy's database on our hosting: Google Cloud, Doha, Qatar (me-central1), per DPA §8. No sub-processor receives clock data. | DPA §8 |
| Changes to the record | Clock events are append-only: no endpoint updates or deletes a row. A correction is a new manual event with a reason, and it is audited. | `AGENTS.md` |

### Risks and controls

Likelihood and severity: low, medium, high. "Residual" is after the controls in the code, before the fixes in section 4.

| # | Risk | Likelihood | Severity | Controls in the code | Residual |
| --- | --- | --- | --- | --- | --- |
| R1 | Location used to track staff beyond work time | Medium | High | Read only with a clock action; coordinates never stored; no trail | **Medium** until the mobile app asks for "while using the app" only (F4) |
| R2 | Staff not told before their location is used | High | Medium | None yet: the notice is not built | **High** until F1 is built |
| R3 | Clock records kept longer than needed | High | Medium | None yet: no retention setting or purge | **Medium** until F2 is built |
| R4 | Too many people see a staff member's records | Medium | Medium | `workforce.view` holders only; branch reach setting; own records for staff | Low |
| R5 | A refused clock-in leads to unpaid time or a disciplinary step | Medium | Medium | Off-site and remote shifts are never refused; imprecise readings and venues with no pin are never refused; a manager can enter a time by hand with a reason | **Medium**: the staff member has no in-app way to dispute a flag (F5) |
| R6 | Coordinates leak through logs or traces | Low | High | `sensitive: true` on the endpoint; nothing logged or audited | Low |
| R7 | The distance reveals where a person was | Low | Low | Only whole metres from the venue, no direction | Low |
| R8 | A manager's free-text reason holds personal detail | Medium | Low | 10 to 500 characters; kept out of the audit; cleared on account erasure | Low |
| R9 | Store labels and privacy text say "no location" when the app starts to use it | High | Medium | None yet | **Medium** until F3 is done |

## 4. Findings to fix before staff clock goes live on phones

| # | Finding | Proposed fix | Owner of the fix |
| --- | --- | --- | --- |
| F1 | No notice is shown before the first clock-in. | Build the notice in section 2 into the Staff clock screen (ACA-1365): shown once before the first phone clock-in, kept in reach after; record that it was shown (user id and time). | Build lane |
| F2 | No retention for clock events: they stay until the academy is erased. | Add `workforce.clock.retentionMonths` (default 12, range 1 to 24, academy may only shorten below the ceiling) and a daily purge of older events. TO CONFIRM: what happens to timesheets and pay records built from them (question 4). | Build lane |
| F3 | The store labels say the app collects no location (`APP-PRIVACY.md`, `PLAY-CONSOLE.md`). | On the release that adds the clock screen: App Store "Location → Precise Location: Yes, Linked, App Functionality"; Play "Location → Precise location". Privacy policy: a line on staff clock location. TO CONFIRM: precise or approximate (the place check needs precise). | Owner, on the release |
| F4 | The mobile app does not exist yet, so "never in the background" is a promise, not a control. | Ask for "while using the app" only (iOS `NSLocationWhenInUseUsageDescription`, no "Always"; Android foreground location only, no `ACCESS_BACKGROUND_LOCATION`). Add a test that fails if a background location permission appears in the app config. | Build lane |
| F5 | A staff member cannot see why a clock-in was flagged or ask for a correction in the app. | Show the flag and the distance to the staff member on their own record, with "Ask for a correction", which goes to the manager. | Build lane, after the signer agrees |
| F6 | The Arabic words for clock-in and venue overlap with other features (check-in, location). | Settle them in the Arabic glossary (`apps/academorix/docs/src/internal/standards/arabic-glossary.md`) when the Arabic reader answers the sheet. | Arabic reader, then build lane |

## 5. Questions for counsel or the DPO on monitoring employees

1. **Lawful basis.** Is the employment contract (and the employer's legitimate interest) the right basis for reading a
   staff member's location at clock-in under the UAE PDPL (Federal Decree-Law No. 45 of 2021) and the Saudi PDPL? Or
   does either law, or the UAE labour law, require the employee's consent for location data?
2. **Notice.** Is the notice in section 2 enough as the employee notice? Must it also name the academy as controller,
   the legal basis, the staff member's rights and a contact? Must the academy hold its own staff privacy notice, and
   should we give academies a template?
3. **Proportionality.** Is a check at the clock action, kept as yes / no and a distance, proportionate for checking
   working time? Is refusing a clock-in away from the venue on a normal shift acceptable, given that a manager can
   enter the time by hand?
4. **Retention.** Is 12 months (ceiling 24) right for clock events? Does UAE or Saudi labour law require an employer to
   keep working-time records longer, for example for wage claims or Wage Protection System checks? If so, may the
   timesheet and pay records be kept longer while the raw clock events (with the distance) are deleted at 12 months?
5. **Staff under 18 and volunteers.** Are there extra rules for monitoring a worker under 18, or a volunteer who is not
   an employee? (The owner's rule is pending, ACA-1372.)
6. **Disciplinary use.** May an academy use the late / early / not-at-venue flags in a disciplinary process? Should the
   product say so in the notice, or should it limit that use?
7. **Device.** The staff member uses their own phone and binds it to their account (W5). Does using a personal device
   change the analysis? Must the academy offer another way to clock in for staff who will not use their own phone? (The
   manager's manual entry exists today.)
8. **DPIA.** Is a full DPIA required for this processing, or are these rows enough? If required, may it be a short
   annex to an academy-level DPIA template that we provide?
9. **Free zones.** Some academies may sit in a free zone with its own data protection law (for example DIFC or ADGM).
   Does anything change there? TO CONFIRM: whether any customer academy is in such a free zone.

## 6. Owner decisions still open

1. F5: whether to build the in-app correction request (recommended).
2. Staff under 18 and volunteers (ACA-1372).

## 7. Sign-off

| Role | Decision (approve / approve with changes / reject) | Changes required | Date |
| --- | --- | --- | --- |
| Counsel or DPO | | | |
| Owner (forwards only; signs if counsel asks) | | | |
