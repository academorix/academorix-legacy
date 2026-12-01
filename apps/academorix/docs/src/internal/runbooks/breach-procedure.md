# Personal-data breach procedure

**DRAFT for adoption by the owner and Qossai (ACA-2191; version 1.1, ACA-2559).** Delivers DPA v2.2
section 7 (initial notice within 24 hours, update within 48 hours, final report) and, for academies still on
DPA v1.0 or v1.0.1, section 10 (notice within 48 hours): the v2.2 clock meets both, so it applies to every
academy. Use with `incident.md`, `ai-incidents.md` and the drill in `breach-drill.md`.

## 1. Scope and definition

This covers personal data we process for academies (DPA section 1) in: production (interim on
Google Cloud, Doha, me-central1; exit to AWS UAE), backups, exports, support sessions and sub-processors. It
also covers data we may hold for ourselves, such as member accounts (see open questions). No real data is in
production yet; this applies from the first real record.

A **personal-data breach** is personal data seen, copied, changed, lost or made unavailable by someone who
should not have it, or by accident. The legal meaning is in Data Protection Law; counsel to confirm. Examples:

- A coach opens a child's **medical card** outside their on-duty window, or at another academy.
- A **safeguarding case** is readable outside the academy's safeguarding rota.
- A **pickup person's photo** opens from a link without sign-in.
- An athlete and guardian export goes to the wrong address.

If unsure, treat it as a breach. A sub-processor reporting a breach to us counts.

## 2. Who decides, who does what

| Who | Does |
| --- | --- |
| **Owner** (on-call) | Decider. Declares, contains, approves and sends the notice. |
| **Qossai (CEO)** | Decider. Declares, approves and sends the notice. |
| **Head of Engineering session** (AI) | Gathers technical facts. Prepares containment; no production action without a decider's go. |
| **Privacy drafter** (AI) | Drafts the assessment, notice, updates and record. |

Agents gather facts and draft; a person decides and sends. Either decider can act alone. If one is
unreachable, the other decides and tells them later. If neither is, agents keep trying both (section 2a),
finish the drafts and log each attempt. No agent sends a notice. The clock keeps running.

## 2a. Escalation, 24/7

A suspected breach is never left waiting for office hours. The clock (section 3) starts at awareness, at any
hour, on any day.

| Step | When | Who, how |
| --- | --- | --- |
| 1. Page | At once | Better Stack pages the on-call by phone call and email (`incident.md` §1). Anyone else who suspects a breach calls the on-call directly. |
| 2. Acknowledge | Within 15 minutes | The on-call acknowledges in Better Stack and opens the record (section 8) with the "aware" time. |
| 3. Second decider | No acknowledgement after 15 minutes, or at once for any suspected breach | Phone call to the other decider (Qossai, or the owner), then a direct Slack message with the record's link. |
| 4. Keep trying | Every 15 minutes until one decider answers | Agents call or message both deciders again and log each attempt (time, channel, result) in the record. |
| 5. Hand-off | Before a decider is out of reach (flight, leave) | They name the other decider as acting on-call in Better Stack and say so in the record or in Slack. |

On-call today is one person (the owner, interim until the senior engineer hire, FIG-83). A second person on
the Better Stack rota and an escalation policy that rings the second decider after 15 minutes are owner
steps (**You**, ACA-2559); until then step 3 is done by hand.

## 3. The clock

We notify each affected academy without undue delay and **within 24 hours of becoming aware**, with the facts
we have, without waiting for the investigation to finish. **Within 48 hours of becoming aware** we send an
update with the information then available: nature, likely impact, affected categories and containment
measures. Further updates follow as facts change, and a final report after the investigation (DPA v2.2
section 7). If a law requires an earlier notice, the earlier time wins. We are aware at the earliest time any
of us, or an agent's alert, has a reasonable basis to believe personal data was compromised. When unsure, use
the earlier time; counsel to confirm. Deadlines by market and role (ACA-2574, L12) may shorten this clock;
they never lengthen it.

| When (from awareness) | What |
| --- | --- |
| First hour | Contain, preserve, open the record, tell both deciders (section 2a). |
| By 12 hours | Assess. Deciders decide: breach or not. Draft the initial notice. |
| **By 24 hours** | **Initial notice sent** to each affected academy, even if facts are incomplete. |
| **By 48 hours** | **Update sent**: nature, likely impact, affected categories, containment measures. |
| After | Further updates as facts change. Help the academy. Final report after the investigation. Review. |

Print the deadlines for a given awareness time, in UTC and Gulf time, with what is due next:
`node packages/academorix/cli/src/core/scripts/deploy/breach-clock.mjs --aware <ISO time with offset> [--contained <ISO>]` (`pnpm academorix deploy breach-clock`).
Paste its output into the record when it is opened. The tool refuses a time without a zone, so the clock is
never read in the wrong zone.

## 4. First hour

1. **Contain:** revoke access or sessions, switch the feature off, or roll back (`incident.md` section 3). A
   decider runs or approves each production step.
2. **Preserve evidence:** keep logs; save audit-log entries, times and record ids. Never copy the data itself
   into chat, issues or files.
3. **Open the record** (section 8) with the "aware" time.
4. **Tell both deciders** by a phone call to each, then a direct Slack message to each with the record's link.

## 5. Assessing it

1. What data (categories, not values)?
2. About how many people and records?
3. Which academies?
4. Special category (medical, safeguarding, pickup photos) or children?
5. Ongoing or contained, and since when?
6. Likely consequences?

The deciders record "breach" or "not a breach", with reasons.

## 6. The notices to the academy

A decider sends each notice per affected academy, from privacy@academorix.com (the address the DPA lists)
to the person who signed the academy's agreement and the coordinator named in its clause 5.2. Three messages,
each from its template below: the **initial notice** (by 24 hours), the **48-hour update**, and the **final
report** after the investigation, with further updates in between when facts change. No names or personal
data. An initial notice is not an admission of liability (DPA v2.2 section 7).

## 7. Regulators and families

The academy is the controller and decides whether to notify regulators, such as the UAE Data Office or SDAIA,
and the people affected. We don't notify them ourselves. We give facts and draft texts. The DPA notes that the
Saudi PDPL's implementing regulations require notice to the regulator within 72 hours, so for a Saudi academy
we notify as early as we can: the 24-hour initial notice and the 48-hour update leave it a day to file.

## 8. The record

For every incident, breach or not: aware time and source; what happened; the section 5 answers; containment;
the decision, who and why; each escalation attempt (section 2a); the clock printout (section 3); each notice,
update and the final report, with the time sent; what each academy decided; the review. Ids and categories only. Location: one private Linear issue per incident, readable by the two deciders only.

## 9. After

Within **14 days** of containment the deciders review cause, fix, prevention and the timing against the
24-hour notice and the 48-hour update. Update
this procedure, the runbooks, the DPIA and the record of processing; add a test; tell the academy the outcome.

---

## Template 1: initial notice to the academy (by 24 hours)

> **Subject:** Personal data breach notice under our DPA: [academy name]
>
> We are writing under the breach notification section of our Data Processing Agreement (section 7 of DPA
> v2.2; section 10 of DPA v1.0 and v1.0.1). This is what we know at [date, time, time zone]. Our investigation
> is not finished; we are telling you now so you can act, and we will update you by [awareness + 48 hours].
>
> **We became aware:** [date, time].
> **Nature of the breach:** [what happened, when it started, whether it has stopped].
> **People and records affected:** [categories of people, e.g. athletes (children), guardians, staff];
> about [number] people and [number] records. **Data involved:** [categories; say if medical, safeguarding or
> pickup photos].
> **Likely consequences:** [plain description].
> **Measures taken or proposed:** [containment so far; next steps].
> **Contact point:** Abdelrhman Kouta, privacy@academorix.com.
>
> You decide whether to notify regulators and the people affected. We will help with facts and draft texts.
> We will send the next update by [date, time; no later than 48 hours after we became aware].
>
> [Owner or Qossai], for Academorix

## Template 2: update to the academy (by 48 hours)

> **Subject:** Update [number] on the personal data breach notice of [date]: [academy name]
>
> This updates our notice of [date, time]. This is what we know at [date, time, time zone].
>
> **Nature of the breach:** [what happened, how, when it started, whether it has stopped; what changed since
> the last message].
> **Likely impact:** [plain description of the likely consequences for the people affected].
> **Affected categories:** [categories of people and of data; about [number] people and [number] records; say
> if medical, safeguarding or pickup photos].
> **Containment measures:** [what we did, when; what is still to do].
> **Still unknown:** [what we are still finding out, and when we expect to know].
> **Contact point:** Abdelrhman Kouta, privacy@academorix.com.
>
> We will send the next update by [date, time], or sooner if facts change, and a final report when the
> investigation is finished.
>
> [Owner or Qossai], for Academorix

## Template 3: final report to the academy

> **Subject:** Final report on the personal data breach notice of [date]: [academy name]
>
> This closes our notices of [dates]. **Timeline:** aware [time]; contained [time]; initial notice [time];
> updates [times]. **Cause:** [plain description]. **People and data affected:** [final categories and
> numbers]. **Consequences known so far:** [description]. **What we fixed and how we prevent it:** [fix,
> test added, procedure or runbook changed]. **Evidence:** we keep [logs, audit entries, record ids] under
> [retention]; ask us if a regulator needs them.
>
> [Owner or Qossai], for Academorix

## Adoption

| | Owner | Qossai (CEO) |
| --- | --- | --- |
| Adopted by | Abdelrhman Kouta | Qossai Alqawasmi |
| Date | | |
| Signature or written confirmation | | |

Version 1.1 (ACA-2559: 24-hour notice, 48-hour update, final report, 24/7 escalation; was 1.0, 48-hour
notice). Adopting 1.1 replaces 1.0. Review by 25 May 2027, or before production moves to AWS UAE, whichever
comes first. Rehearse it with the tabletop drill (`breach-drill.md`) before the pilot and every six months.

*Drafted by an AI privacy drafter for counsel to review. This is not legal advice.*
