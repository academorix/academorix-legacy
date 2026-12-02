# Incident standard

How every Figentra product runs an incident, from the first alert to the postmortem. This page is
product-neutral. Each product adds an annex with its own monitors, status page, maintenance switch, people
and audiences (section 7). ACA-2933 (the first real postmortem, 30 Nov 2026) asked for this page.

Names and roles only. No secret values, card numbers, account ids or personal data.

Use it with:

- the product's annex (section 7): what is monitored, where to post, who leads, who to tell;
- `apps/academorix/docs/src/internal/runbooks/status-page-templates.md`: the words for every status page post (English and Arabic);
- `apps/academorix/docs/src/internal/runbooks/postmortem-template.md`: the postmortem, written within 48 hours.

**The first rule:** restore service first, find the cause after. A rollback or the maintenance page needs
no root cause.

## 1. Roles

Every incident has these roles. One person may hold more than one, except where this section says no.

| Role | Who | Does |
| --- | --- | --- |
| **Owner** | The company owner. | Has the final say on every decision. Approves every production change (the GitHub Environment `production`). Approves the text of any email to customers about an incident. Is a decider in the privacy track (section 3). |
| **Incident lead** | One person, named in step 3. Usually the product's CTO (the annex names them). | Runs the incident. Decides the next step, within the owner's approvals. Keeps the timeline. Writes the postmortem. |
| **Fixer** | One or more people, named in step 3. | Does the technical work: rollback, flag off, maintenance switch, fix. Asks the lead before any production step. |
| **Comms** | One person, named in step 3. | Writes the status posts and the customer messages, with the templates. Keeps the update cadence. For SEV1 and SEV2, comms is **not** the fixer. |

The lead may change any role at any time. Write the change on the incident's Linear issue.

## 2. Severity levels

The lead sets the level in step 3 and may change it at any time. When unsure, pick the higher level.

| Level | What it means | Examples | Response time | Status page cadence | Who is alerted |
| --- | --- | --- | --- | --- | --- |
| **SEV1** | Production is down or unusable for every customer, or data is at risk. | The API, sign-in or the app is down everywhere. A billing account is closed and services stop (ACA-2933). A database is unreachable. Data may be lost. | Acknowledge within 5 minutes. Lead working within 15 minutes. | "Investigating" within 10 minutes, then an update at least every 30 minutes. | The on-call, the incident lead, the Head of Engineering, the owner. |
| **SEV2** | A major part of production is down for many customers, and there is no good workaround. | Payments fail. Sign-in fails for some customers. The mobile app cannot load its main screen. Notifications or safety alerts stop sending. | Acknowledge within 5 minutes. Lead working within 30 minutes. | "Investigating" within 30 minutes, then an update at least every hour. | The on-call, the incident lead, the Head of Engineering. The owner is told by message. |
| **SEV3** | One feature is degraded, or a few customers are affected, and a workaround exists. Staging is down. | A report or export fails. One customer website is slow. Staging is down, so deploys are blocked. | Acknowledge within 5 minutes. Lead working the same working day. | A post only when customers can see the problem. Then an update once a day. | The incident lead and the Head of Engineering. |
| **SEV4** | No customer can see it. | A wrong label in a screen nobody uses yet. A flaky staging monitor. A warning in the logs. | Next working day. | None. | The incident lead, through the Linear issue. |

**Privacy and safeguarding.** Any incident that may expose personal data, or that touches a child's medical
or safeguarding data, also runs the track in section 3. Its level is at least SEV2.

## 3. Privacy and safeguarding track

This track runs **next to** the 5 steps. It never replaces them.

**When it starts:**

- personal data may have been seen, copied, changed or lost by someone who should not have it;
- special-category data (medical, safeguarding, photos of children) was readable outside its rules;
- a feature that keeps children safe stopped working (for example emergency alerts or pickup codes);
- a sub-processor tells us about a breach.

If unsure, start it. Stopping it later costs nothing.

**Who:**

| Role | Does |
| --- | --- |
| The owner and the CEO | Deciders. Either one can declare a breach, approve containment and send a notice. |
| DPO assistant (the AI privacy drafter) | Drafts the assessment, the notices, the updates and the record. Sends nothing. |
| Counsel | Advises on what the law requires and by when. |
| The incident lead | Gathers the technical facts and runs containment, with a decider's approval for any production step. |

**What to do:**

1. Follow the product's breach procedure (its annex names it). Note the time we became aware.
2. Keep the record in a **private** Linear issue, readable by the deciders only. The incident's public
   Linear issue says only "privacy track open" and links nothing.
3. Never put personal data in an issue, a chat, a status post or a commit. Use ids and categories only.
4. A status post never says that data was, or was not, exposed. A decider approves any statement about data.
5. Safeguarding details go to the customer's safeguarding lead only. No child's name or detail goes in a
   notification, a status post or the postmortem.

**Deadlines.** Notification timelines are set per counsel. This includes notices to customers, to
regulators and to the people affected. A contract may set a clock for the notice to a customer; the
product's breach procedure names it. This page sets no legal deadline of its own.

## 4. The 5 steps

### Step 1: Detect

- The product's monitors (Better Stack) confirm a failure.
- Better Stack creates a Linear issue automatically, with the label `incident`.
- The status page may open the incident by itself, with the fixed "Investigating" text only.
- Anything found another way (a customer writes in, a check run fails, an agent sees it) gets a Linear issue
  with the `incident` label by hand. Then go to step 2.

### Step 2: Acknowledge

- **The incident lead acknowledges within 5 minutes**, in Better Stack and as a comment on the Linear issue.
- Acknowledging stops the escalation. It does not mean the cause is known.
- If the lead has not acknowledged in 5 minutes, the Head of Engineering acknowledges, then the owner.

### Step 3: Classify

Write these on the Linear issue, as one comment:

- **Severity:** SEV1, SEV2, SEV3 or SEV4 (section 2).
- **Lead, fixer(s), comms:** one name each (section 1).
- **Privacy track:** yes or no (section 3).

Set the issue's priority to match: SEV1 Urgent, SEV2 High, SEV3 Medium, SEV4 Low.

### Step 4: Communicate and mitigate

**Communicate.**

- Post on the product's status page with the templates in `apps/academorix/docs/src/internal/runbooks/status-page-templates.md`. Keep to
  the cadence in section 2. Write the next update time in every post, and keep that promise.
- Tell each audience in the product's annex the way the annex says.
- Add every post, decision and change to the Linear issue's timeline as a comment, with the time in UTC.
- For SEV1, tell the owner by phone as well as by message.

**Mitigate.** Pick the fastest safe option:

| Option | When | How |
| --- | --- | --- |
| Rollback | A deploy in the last hours is the likely cause. | The product's rollback runbook (named in its annex). A rollback needs no root cause. |
| Feature flag off | One feature is the problem. | Turn its flag off in the product's operator app. |
| Maintenance mode | Users would see errors or wrong data, and the fix will take a while. | The product's maintenance switch (named in its annex). |
| Fix forward | A rollback is impossible (for example, after a migration) or the cause is outside our code. | A normal fix through CI. |

**Production changes.** Agents deploy to staging through CI without asking. Every production change goes
through the GitHub Environment `production`, and only the owner approves it. That includes a rollback, a
maintenance switch that needs a deploy, and a fix forward. In an incident, the lead asks the owner directly
for that approval.

### Step 5: Resolve and review

1. Check that the monitors are green and the affected flow works end to end (sign in, open the screen, do
   the action).
2. Post "Resolved" on the status page by hand. A green monitor never resolves an incident by itself.
3. Clear any maintenance window and turn the maintenance page off.
4. Write the postmortem **within 48 hours**, with `apps/academorix/docs/src/internal/runbooks/postmortem-template.md`. SEV1 and SEV2
   always get one. SEV3 gets one when the lead asks. The privacy track adds the review in the product's
   breach procedure.
5. Every action in the postmortem gets an owner and a Linear issue.

## 5. Planned maintenance

Use this list for any planned change that makes part of production unavailable.

- [ ] **Plan.** A Linear issue with the window (start and end, with the time zone), the affected services
      and the rollback plan. The owner approves the window.
- [ ] **48 hours before:** post "Scheduled maintenance" on the product's status page (template in
      `status-page-templates.md`).
- [ ] **48 hours before:** email the customers' owners and admins. The owner approves the text before it is
      sent.
- [ ] **At the start:** turn on the maintenance page with the product's manual switch. Put the affected
      monitors in a maintenance window, so nobody is paged.
- [ ] **Do the work.** Production changes go through the GitHub Environment approval.
- [ ] **Check.** Monitors green, the affected flows work end to end.
- [ ] **At the end:** turn the maintenance page off and clear the maintenance window.
- [ ] **Completion notice:** post "Maintenance completed" on the status page.
- [ ] **If it overruns:** post an update before the planned end time, with the new end time.

## 6. External dependencies

ACA-2933 happened because a billing account was closed and nothing watched it. These rules apply to every
account a product's production depends on: cloud, edge and DNS, app stores, monitoring.

**Rules:**

- **Each product's production runs on its own billing account.** It never shares one with another product,
  with staging or with internal projects. One failed account then stops one product's production only.
- **Every account has a backup card** (a second payment method). A declined charge must never be the last
  line.
- **Every paid account has budget alerts.** Budget alerts and billing emails go to the owner and the
  product's CTO. Both can see the billing state.
- No card number, account id, invoice or personal detail is ever written in a repository, an issue or a
  chat. Write "set" or "missing", and the date checked.
- A closed or failing billing account is a SEV1 warning.
- Each product's annex lists its accounts: what stops if each one fails, and its budget alert.

**Monthly check** (first working day of the month, the product's CTO, with the owner for anything in
billing):

- [ ] Each account in the annex is open and in good standing.
- [ ] Production is on its own billing account.
- [ ] The primary payment method is valid and does not expire in the next 60 days.
- [ ] A backup card is on file.
- [ ] The last invoice is paid. No charge was declined.
- [ ] Budget alerts exist and reach the owner and the CTO.
- [ ] Record the result as a comment on that month's ops check issue in Linear: "set" or "missing" per item,
      and the date. Nothing more.

## 7. Product annexes

Each product has one annex. It names its components and monitors, its status page, its maintenance switch,
its incident lead, its audiences and how to reach each, its rollback and breach runbooks, and its external
accounts. Where an annex and this page differ, this page wins, unless the owner approved the difference.

| Product | Annex |
| --- | --- |
| Academorix | `apps/academorix/docs/src/internal/runbooks/incident-annex-academorix.md` |
