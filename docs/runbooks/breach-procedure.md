# Personal-data breach procedure

**DRAFT for adoption by the owner and Qossai (ACA-2191).** Delivers DPA v1.0 section 10. Use with
`incident.md` and `ai-incidents.md`.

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
unreachable, the other decides and tells them later. If neither is, agents keep trying both, finish the drafts
and log each attempt. No agent sends a notice. The clock keeps running.

## 3. The clock

We notify each affected academy without undue delay and **within 48 hours of becoming aware** (DPA section
10). We are aware at the earliest time any of us, or an agent's alert, has a reasonable basis to believe
personal data was compromised. When unsure, use the earlier time; counsel to confirm.

| When | What |
| --- | --- |
| First hour | Contain, preserve, open the record, tell both deciders. |
| Within 24 hours | Assess. Deciders decide: breach or not. Draft the notice. |
| By 48 hours | Notice sent, even if facts are incomplete. |
| After | Updates. Help the academy. Review. |

## 4. First hour

1. **Contain:** revoke access or sessions, switch the feature off, or roll back (`incident.md` section 3). A
   decider runs or approves each production step.
2. **Preserve evidence:** keep logs; save audit-log entries, times and record ids. Never copy the data itself
   into chat, issues or files.
3. **Open the record** (section 8) with the "aware" time.
4. **Tell both deciders** via `[owner to fill: urgent channel for both deciders]`.

## 5. Assessing it

1. What data (categories, not values)?
2. About how many people and records?
3. Which academies?
4. Special category (medical, safeguarding, pickup photos) or children?
5. Ongoing or contained, and since when?
6. Likely consequences?

The deciders record "breach" or "not a breach", with reasons.

## 6. The notice to the academy

A decider sends one notice per affected academy, from `[owner to fill: sending address; DPA section 18 lists
privacy@academorix.com]` to `[owner to fill: academy breach contact, e.g. the signatory and the clause 5.2
coordinator]`. It contains exactly what DPA section 10 lists (template below). No names or personal data.

## 7. Regulators and families

The academy is the controller and decides whether to notify regulators, such as the UAE Data Office or SDAIA,
and the people affected. We don't notify them ourselves. We give facts and draft texts. The DPA notes that the
Saudi PDPL's implementing regulations require notice to the regulator within 72 hours, so for a Saudi academy
we notify as early as we can.

## 8. The record

For every incident, breach or not: aware time and source; what happened; the section 5 answers; containment;
the decision, who and why; each notice and update; what each academy decided; the review. Ids and categories only. Location: `[owner to fill: where incident records live and who can read them]`.

## 9. After

Within **14 days** of containment the deciders review cause, fix, prevention and the 48-hour timing. Update
this procedure, the runbooks, the DPIA and the record of processing; add a test; tell the academy the outcome.

---

## Template: notice to the academy

> **Subject:** Personal data breach notice under DPA section 10: [academy name]
>
> We are writing under section 10 of our Data Processing Agreement. This is what we know at [date, time, time
> zone]. We will update you as we learn more.
>
> **We became aware:** [date, time].
> **Nature of the breach:** [what happened, when it started, whether it has stopped].
> **People and records affected:** [categories of people, e.g. athletes (children), guardians, staff];
> about [number] people and [number] records. **Data involved:** [categories; say if medical, safeguarding or
> pickup photos].
> **Likely consequences:** [plain description].
> **Measures taken or proposed:** [containment so far; next steps].
> **Contact point:** [owner to fill: name or role, address].
>
> You decide whether to notify regulators and the people affected. We will help with facts and draft texts.
> We will send the next update by [date, time].
>
> [Owner or Qossai], for Academorix

## Adoption

| | Owner | Qossai (CEO) |
| --- | --- | --- |
| Adopted by | [owner to fill: name] | [owner to fill: name as signed] |
| Date | | |
| Signature or written confirmation | | |

Version 1.0. Review by `[owner to fill: date, suggest six months after adoption]`, and before production moves
to AWS UAE, whichever comes first.

*Drafted by an AI privacy drafter for counsel to review. This is not legal advice.*
