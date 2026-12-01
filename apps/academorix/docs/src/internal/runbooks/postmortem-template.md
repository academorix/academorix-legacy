# Postmortem template

Step 5 of `apps/academorix/docs/src/internal/runbooks/incident-standard.md`. It serves every Figentra product. Write the postmortem
**within 48 hours** of the incident being resolved, or within 48 hours of the start if it is still open.
The model is ACA-2933, the first real postmortem (30 Nov 2026).

## How to write it

- **Where:** the incident's Linear issue, label `incident`. Title: "Postmortem: {product} <what broke>,
  <date> (<cause in a few words>)". Example: "Postmortem: production and staging down, 30 Nov 2026 (Google
  Cloud billing account closed)" (ACA-2933, before the `{product}` field existed).
- **Who:** the incident lead writes it. Everyone who worked on the incident reads it before it is closed.
- **No blame.** Write about systems, checks and decisions, never about a person's fault. "Nothing watched the
  billing account", not "X forgot to check the billing account".
- **Plain English.** Short sentences. One idea per sentence. Times in UTC.
- **No personal data.** No names of customers, children, families or staff in the impact or timeline. No
  card numbers, account ids, secrets or tokens. A privacy-track incident keeps its facts in the private
  record (the product's breach procedure); the postmortem only links to that issue by id.
- **Facts first.** Write what is known. Mark anything not yet checked as "**Check:**".
- **Actions are real work.** Each one has an owner and a Linear id, or it is not an action.

## Template

Copy everything below the line into the Linear issue. Replace `{product}` with the product's name.

---

**Product:** {product}. **Annex:** <the product's incident annex>.
**Severity:** SEV1 | SEV2 | SEV3 (`incident-standard.md` section 2). One line on who was affected.
**Status:** resolved at <time UTC> | ongoing at the time of writing.
**Lead:** <role or name>. **Fixers:** <roles or names>. **Comms:** <role or name>.
**Privacy track:** no | yes, record in <Linear id> (private).

## Summary

Two to four sentences. What broke in {product}, why, and what users saw. Someone who reads only this
section understands the incident.

## Timeline (UTC)

The first sign, even when nobody noticed it, then every detection, decision, change and status post. One line
each.

- **<date, time>:** <what happened>.
- **<time>:** <alert fires / issue opened automatically / acknowledged>.
- **<time>:** <cause identified>.
- **<time>:** <mitigation: rollback, flag off, maintenance page>.
- **<time>:** <status page posts>.
- **<time>:** <resolved and checked>.
- **Open:** <anything still to do before the incident is closed>.

## Impact

- What did not work in {product}, for whom, and for how long.
- What kept working.
- Knock-on effects: deploys blocked, store review at risk, other products or teams stopped.
- Data: lost or not. If not yet checked, say "**Check:**" and what to check.

## Root cause

One short paragraph. The one thing that, had it not happened, means there is no incident.

## Contributing factors

What made it possible, made it last longer, or made it worse.

- <a missing check, alert or backup>
- <a shared dependency>
- <an alert that reached nobody in time>

## What went well

- <what worked: a fast detection, a clean rollback, a clear status post>

## What went badly

- <what slowed us down or confused users>

## Actions

Each action has an owner and a Linear id. Tick it when the Linear issue is done.

- [ ] **<Owner role or name>:** <action> (<Linear id>).
- [ ] **<Owner role or name>:** <action> (<Linear id>).
- [ ] **<Owner role or name>, decision:** <a decision that someone must take> (<Linear id>).

## Follow-up review

**Date:** <a date, normally 2 weeks after the postmortem>. **Who:** the lead and the action owners. Check
that each action is done, or has a new date, and that the fix worked. Record the outcome as a comment on this
issue. A privacy-track incident also has the review in the product's breach procedure.
