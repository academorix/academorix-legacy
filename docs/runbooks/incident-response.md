# Incident response

How we run an incident, from the first alert to the postmortem. ACA-2933 (the first real postmortem,
30 Nov 2026) asked for this page. Names and roles only; no secret values, card numbers, account ids or
personal data.

Use it with:

- `docs/runbooks/incident.md`: monitors, heartbeats, the status page set-up, rollback commands.
- `docs/runbooks/status-page-templates.md`: the words for every status page post (English and Arabic).
- `docs/runbooks/postmortem-template.md`: the postmortem, written within 48 hours.
- `docs/runbooks/breach-procedure.md`: a suspected personal-data breach (section 2).
- `docs/runbooks/ai-incidents.md`: an incident in an AI feature.

**The first rule:** restore service first, find the cause after. A rollback or the maintenance page needs
no root cause.

## 1. Severity levels

The lead sets the level in step 3 and may change it at any time. When unsure, pick the higher level.

| Level | What it means | Examples | Response time | Status page cadence | Who is alerted |
| --- | --- | --- | --- | --- | --- |
| **SEV1** | Production is down or unusable for every academy, or data is at risk. | The API, sign-in or the app is down everywhere. A billing account is closed and services stop (ACA-2933). A database is unreachable. Data may be lost. | Acknowledge within 5 minutes. Lead working within 15 minutes. | "Investigating" within 10 minutes, then an update at least every 30 minutes. | The on-call (Better Stack), the CTO, the Head of Engineering, the owner. |
| **SEV2** | A major part of production is down for many academies, and there is no good workaround. | Payments fail. Sign-in fails for some academies. The mobile app cannot load sessions. Push notifications or emergency alerts stop sending. | Acknowledge within 5 minutes. Lead working within 30 minutes. | "Investigating" within 30 minutes, then an update at least every hour. | The on-call, the CTO, the Head of Engineering. The owner is told by message. |
| **SEV3** | One feature is degraded, or a few academies are affected, and a workaround exists. Staging is down. | A report or export fails. One academy website is slow. Staging is down, so deploys are blocked. | Acknowledge within 5 minutes. Lead working the same working day. | A post only when academies can see the problem. Then an update once a day. | The CTO and the Head of Engineering. |
| **SEV4** | No academy can see it. | A wrong label in a screen nobody uses yet. A flaky staging monitor. A warning in the logs. | Next working day. | None. | The CTO, through the Linear issue. |

**Alert channels today.** Better Stack alerts by email only (the free plan). Phone and push paging start
when the owner moves Better Stack to the paid plan (an action in ACA-2933). Until then, the CTO watches the
Linear queue for issues with the `incident` label.

**Privacy and safeguarding.** Any incident that may expose personal data, or that touches a child's medical
or safeguarding data, also runs the separate track in section 2. Its level is at least SEV2.

## 2. Privacy and safeguarding track

This track runs **next to** the 5 steps. It never replaces them.

**When it starts:**

- personal data may have been seen, copied, changed or lost by someone who should not have it;
- a medical card, clinical note, pickup photo or safeguarding case was readable outside its rules (the PII
  table in `AGENTS.md`);
- a feature that keeps children safe stopped working (emergency alerts, pickup codes, the safeguarding
  rota);
- a sub-processor tells us about a breach.

If unsure, start it. Stopping it later costs nothing.

**Who:**

| Role | Does |
| --- | --- |
| The owner and the CEO | Deciders. Either one can declare a breach, approve containment and send a notice. |
| DPO assistant (the AI privacy drafter) | Drafts the assessment, the notice to each academy, the updates and the record. Sends nothing. |
| Counsel | Advises on what the law requires and by when. |
| The incident lead | Gathers the technical facts and runs containment, with a decider's approval for any production step. |

**What to do:**

1. Follow `docs/runbooks/breach-procedure.md` from its section 4 ("First hour"). Note the time we became
   aware.
2. Keep the record in a **private** Linear issue, readable by the deciders only. The incident's public
   Linear issue says only "privacy track open" and links nothing.
3. Never put personal data in an issue, a chat, a status post or a commit. Use ids and categories only.
4. A status post never says that data was, or was not, exposed. A decider approves any statement about data.
5. Safeguarding details go to the academy's safeguarding rota only. No child's name or detail goes in a
   notification, a status post or the postmortem.

**Deadlines.** Our notice to each affected academy follows the contract clock in
`docs/runbooks/breach-procedure.md` section 3. Notification timelines to regulators and to the people
affected are set per counsel. This page sets no legal deadline of its own.

## 3. The 5 steps

### Step 1: Detect

- Better Stack confirms a failure (2 failed checks from 2 regions, `incident.md` section 1).
- Better Stack creates a Linear issue automatically, with the label `incident`. This integration went live
  on 30 Nov 2026.
- The status page may open the incident by itself, with the fixed "Investigating" text only
  (`incident.md`, "Status page posts").
- Anything found another way (an academy writes in, a check run fails, an agent sees it) gets a Linear
  issue with the `incident` label by hand. Then go to step 2.

### Step 2: Acknowledge

- **The CTO acknowledges within 5 minutes**, in Better Stack and as a comment on the Linear issue.
- Acknowledging stops the escalation. It does not mean the cause is known.
- If the CTO has not acknowledged in 5 minutes, the Head of Engineering acknowledges, then the owner.

### Step 3: Classify

Write these on the Linear issue, as one comment:

- **Severity:** SEV1, SEV2, SEV3 or SEV4 (section 1).
- **Lead:** one person. Runs the incident, decides the next step, keeps the timeline. Usually the CTO.
- **Fixer(s):** who does the technical work. A production change still needs the owner's approval.
- **Comms:** one person who writes the status posts and academy messages. For SEV1 and SEV2 this is not the
  fixer.
- **Privacy track:** yes or no (section 2).

Set the issue's priority to match: SEV1 Urgent, SEV2 High, SEV3 Medium, SEV4 Low.

### Step 4: Communicate and mitigate

**Communicate.**

- Post on `status.academorix.com` with the templates in `docs/runbooks/status-page-templates.md`. Keep to the
  cadence in section 1. Write the next update time in every post, and keep that promise.
- Add every post, decision and change to the Linear issue's timeline as a comment, with the time in UTC.
- For SEV1, tell the owner by phone as well as by message.

**Mitigate.** Pick the fastest safe option:

| Option | When | How |
| --- | --- | --- |
| Rollback | A deploy in the last hours is the likely cause. | `incident.md` section 3. A rollback needs no root cause. |
| Feature flag off | One feature is the problem. | Turn its flag off in the operator app. AI flags: `ai-incidents.md` section 2. |
| Maintenance mode | Users would see errors or wrong data, and the fix will take a while. | ACA-2928 (being built): a manual switch in Ops shows the branded maintenance page; an automatic mode shows it when the health checks fail. Until it ships, post a maintenance notice on the status page and put the affected monitors in a maintenance window. |
| Fix forward | A rollback is impossible (for example, after a migration) or the cause is outside our code. | A normal fix through CI. |

**Production changes.** Agents deploy to staging through CI without asking. Every production change goes
through the GitHub Environment `production`, and only the owner approves it (`AGENTS.md` rule 9). That
includes a rollback, a maintenance switch that needs a deploy, and a fix forward. In an incident, the lead
asks the owner directly for that approval.

### Step 5: Resolve and review

1. Check that the monitors are green and the affected flow works end to end (sign in, open the screen, do
   the action).
2. Post "Resolved" on the status page by hand. A green monitor never resolves an incident by itself.
3. Clear any maintenance window and turn the maintenance page off.
4. Write the postmortem **within 48 hours**, with `docs/runbooks/postmortem-template.md`. SEV1 and SEV2
   always get one. SEV3 gets one when the lead asks. The privacy track adds the review in
   `breach-procedure.md` section 9.
5. Every action in the postmortem gets an owner and a Linear issue.

## 4. Planned maintenance

Use this list for any planned change that makes part of production unavailable.

- [ ] **Plan.** Linear issue with the window (start and end, with the time zone), the affected services and
      the rollback plan. The owner approves the window.
- [ ] **48 hours before:** post "Scheduled maintenance" on `status.academorix.com` (template in
      `status-page-templates.md`).
- [ ] **48 hours before:** email academy owners and admins. The owner approves the text before it is sent.
- [ ] **At the start:** turn on the maintenance page with the manual switch in Ops (ACA-2928). Put the
      affected monitors in a maintenance window, so nobody is paged.
- [ ] **Do the work.** Production changes go through the GitHub Environment approval.
- [ ] **Check.** Monitors green, the affected flows work end to end.
- [ ] **At the end:** turn the maintenance page off and clear the maintenance window.
- [ ] **Completion notice:** post "Maintenance completed" on the status page.
- [ ] **If it overruns:** post an update before the planned end time, with the new end time.

## 5. External dependencies

ACA-2933 happened because a billing account was closed and nothing watched it. Every account that production
depends on is listed here and checked every month.

| Account | What stops if it fails | Payment on file | Budget alert |
| --- | --- | --- | --- |
| Google Cloud billing | Production (interim) and staging: API, databases, sign-in, academy websites. | A primary and a backup method. | Monthly budget alerts at USD 150 and USD 300 (owner action, ACA-2933). |
| Cloudflare | Websites, the console, DNS, the edge and the maintenance page. | A primary and a backup method. | A usage alert on the paid products. |
| Apple Developer | App Store distribution and TestFlight builds. The membership renews once a year. | A method that is valid on the renewal date. | A reminder 30 days before renewal. |
| Better Stack | Monitors, alerts, the status page and the Linear integration. | A primary and a backup method once on a paid plan. | Not needed on the free plan. |

**Rules:**

- Every account has a backup payment method. A declined charge must never be the last line.
- Budget alerts and billing emails go to the owner and the CTO. Both can see the billing state.
- No card number, account id, invoice or personal detail is ever written in this repository, an issue or a
  chat. Write "set" or "missing", and the date checked.
- The billing account state is part of every hourly check (from 30 Nov 2026). A closed or failing account is
  a SEV1 warning.
- Production should not share a billing account with other projects (owner decision pending, ACA-2933).

**Monthly check** (first working day of the month, the CTO, with the owner for anything in billing):

- [ ] Each account above is open and in good standing.
- [ ] The primary payment method is valid and does not expire in the next 60 days.
- [ ] A backup payment method is on file.
- [ ] The last invoice is paid. No charge was declined.
- [ ] Budget alerts exist and reach the owner and the CTO.
- [ ] Record the result as a comment on that month's ops check issue in Linear: "set" or "missing" per item,
      and the date. Nothing more.
