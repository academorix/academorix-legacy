# Breach drill: 24-hour notice and 48-hour update (tabletop)

ACA-2559 (Legal v2.2 T12). Rehearses `breach-procedure.md` version 1.1 end to end: 24/7 escalation, the
incident clock, the initial notice by 24 hours, the update by 48 hours and the final report. A tabletop is
talk-through only: **nothing touches production**, no real academy is written to, and no real or fake
personal data is used. Names only; no values.

## When

- Before the pilot opens to real records, then every six months.
- After any change to the breach procedure, the on-call rota or the escalation policy.
- After a real incident, in place of the next scheduled drill, if the review (procedure section 9) found a
  timing gap.

## Who

| Role | Who | In the drill |
| --- | --- | --- |
| Facilitator | Head of Engineering session (AI) or a person the owner names | Runs the clock, reads the injects, keeps the timeline. Never plays a decider. |
| Decider 1 | Owner (on-call) | Acknowledges, declares, approves and "sends" the notices (to a drill address, never an academy). |
| Decider 2 | Qossai (CEO) | Is escalated to under procedure section 2a; decides alone in inject 3. |
| Privacy drafter | AI | Drafts the initial notice, the 48-hour update and the final report from templates 1 to 3. |
| Observer (optional) | Counsel or the senior engineer hire | Notes where the procedure was unclear. |

## Set-up (facilitator, before the day)

1. Pick a drill time window of about 90 minutes. The drill runs on **compressed time**: each inject states
   the clock time it represents.
2. Pick the "aware" time for the scenario, out of hours on purpose (for example a Friday 23:40 Gulf time),
   and print the clock: `node packages/academorix/cli/src/core/scripts/deploy/breach-clock.mjs --aware <that time, with offset>`.
3. Open a private Linear issue titled "DRILL: breach tabletop <date>", readable by the two deciders only, as
   the drill's record (procedure section 8). Mark every message in it **DRILL**.
4. Use a drill mailbox you control as the "academy" address. Never a real academy contact.

## Scenario

A coach at a fictional academy ("Drill Academy") reports, on a Friday night, that a link to an athlete's
**medical card** opened for them from a forwarded message without signing in. Medical cards are special
category data about children. Facts arrive in stages (the injects below); the full picture is not known
until after the 48-hour update.

## Injects

| Clock (from aware) | Inject | Expected action (procedure section) |
| --- | --- | --- |
| T+0 | The report arrives in the support inbox; Better Stack also shows an anomaly alert. | On-call paged; aware time fixed at the earlier of the two (§3). |
| T+0:20 | The on-call has not acknowledged (phone off). | Escalate to the second decider by phone, then Slack (§2a step 3). Attempts logged. |
| T+0:45 | Only Qossai answers. | Qossai decides alone and contains: switch the feature off by flag, revoke sessions (§4). Record opened, evidence preserved, clock printout pasted. |
| T+6 | Logs show 3 cards opened from 2 links, one academy only. | Assess (§5). Deciders record "breach" with reasons by T+12. |
| T+20 | Draft initial notice ready. | Template 1 filled, no personal data, next-update time stated. Sent by T+24 to the drill address. |
| T+30 | A second academy may be affected (shared link format). | Re-assess; a second initial notice is due within 24 hours of **this** awareness, if confirmed. |
| T+44 | Cause found: a signed link outlived its expiry. Fix deployed to staging. | Template 2 filled: nature, likely impact, affected categories, containment. Sent by T+48. |
| T+7 days | Investigation closed. | Template 3 final report; procedure section 9 review booked within 14 days of containment. |

## Pass criteria

- Escalation reached a decider within 30 minutes of the page, with every attempt logged.
- The record holds the aware time, the clock printout and each decision with who and why.
- The initial notice went out by T+24 and the update by T+48 (drill time), each from its template.
- No notice, record entry or message carried a name, a contact detail or a medical detail.
- The second-academy inject started its own 24-hour clock and was not folded into the first.
- Every gap found is a Linear issue with an owner.

## Report

File the result here and in the drill's Linear issue. A drill that misses a pass criterion is still filed;
the gap becomes an issue.

| Date | Facilitator | Deciders present | Escalation (min) | Initial notice (drill h) | Update (drill h) | Passed | Gaps (issues) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| _not yet run_ | | | | | | | First run: owner step on ACA-2559 |
