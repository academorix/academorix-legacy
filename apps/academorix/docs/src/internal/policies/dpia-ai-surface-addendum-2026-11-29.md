# DPIA addendum: the Academorix AI surface (ACA-2752)

**Draft for counsel review. Not legal advice. Signed by the owner, 2 Dec 2026 (FIG-88). Counsel confirms after launch. Not sent or published.**

| | |
| --- | --- |
| Who reviews | 1. Layla (privacy) checks the facts and the control status (section 4). 2. The owner signs section 18 before launch (owner decision, 2 Dec 2026). 3. Outside counsel reviews the law after launch (section 17, phase 2); counsel's review is not a gate before launch. 4. The DPO (FIG-84), once named, adds a row to section 18. |
| What we need back | From the owner: a result for section 18 (approved, approved with changes, or not approved). After launch, from counsel: section 17 answered, question by question, and any change counsel requires (a different channel provider, a consent re-ask, a shorter retention) written as a follow-up for the owner. |
| By when | Owner: before the production go/no-go of Mon 14 Dec 2026. Counsel: phase 2, after launch. |
| Gate | The owner's signature is the privacy gate for turning the surface flags of rows R1 to R9 on for production (with ACA-2753 and ACA-2754). Nothing here switches anything on: each flag stays as its code default says (section 2) until an operator changes it after the signature. |

Drafted 29 Nov 2026 in the role of Layla (Privacy, an AI role of the Figentra team) for the AI day-1 build
(parent ACA-2713). Facts come from the code on branch `feat/ai-day1-w0-threat-model-2026-11-29` (train tip
`ca2f8670be`, with the ACA-2754 threat model on top) and from the Linear records named in each line. Where a fact
is unknown, the text says **TO CONFIRM**. Where the law decides, the text says **for counsel**.

**Completed 2 Dec 2026 (ACA-2752, for the owner's signature).** Every row now also states the processing and its
purpose, the data categories (children's data and special-category data flagged), the lawful basis in the terms
this addendum and the 25 Nov addendum already use, the recipients and processors with their region, the retention
as built, the controls in code with file and line, the flag default per environment, the audit, and the gaps. Two
rows are added: R10 (the in-app Assistant) and R11 (the other AI channels in the code). Every file and line was read
on `development` at `8f4ed9f84c` (2 Dec 2026). Where a control is missing the row says **gap**, and section 16a lists
the gaps for Triage. No control is described that the code at that commit does not hold.

Where this addendum states where AI requests are processed, it uses the one sentence settled for every surface
(29 Nov 2026, CTO, from recorded owner decisions): "Academorix AI requests are processed in the United States or the
European Union, and are not used to train models." The provider rows say which provider runs where.

## 1. What this addendum covers, and what it builds on

It adds the rows for the AI surface that the day-1 build adds around the in-app Assistant:

| Row | Surface | Build issues |
| --- | --- | --- |
| R1 | Staff connectors, and the MCP server calls they carry | ACA-2716, ACA-2725, ACA-2726, ACA-2727 |
| R2 | The OAuth client registry (clients, codes, tokens, consent records) | ACA-2714, ACA-2715 |
| R3 | Generated tools (one tool per eligible catalogue action) | ACA-2719, ACA-2721, ACA-2722 |
| R4 | WhatsApp, through Meta's WhatsApp Cloud API | ACA-2733, ACA-2734, ACA-2735 |
| R5 | Telegram, through the Bot API | ACA-2737 |
| R6 | Apple Messages for Business, through a messaging service provider | ACA-2739 |
| R7 | Email | ACA-2738 |
| R8 | The morning brief | ACA-2736 |
| R9 | Channel transcripts, links and retention (90 days) | ACA-2717, ACA-2718, ACA-2755 |
| R10 | The in-app Assistant (console and phone app), added 2 Dec | the AI day-1 build; ACA-2744, ACA-2747 |
| R11 | Other AI channels in the code: the public help chat, the Help Centre Assistant, the widget channel name, added 2 Dec | ACA-2732; the widget builds in its own lane |

It builds on, and does not replace:

- `apps/academorix/docs/src/internal/policies/dpia-ai-us-inference-addendum-2026-11-25.md` (ACA-2253): the decision to run AI in production, the
  two inference providers, the transfers out of the hosting region, the minors question. Its sign-off (its
  section 12) is separate and stays blank here.
- `apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md`: the in-app Assistant, row by row.
- `apps/academorix/docs/src/internal/policies/legal/v2.2/` (the Legal & Compliance Framework v2.2, approved 27 Nov 2026, not yet served): platform
  storage in Doha, Qatar (Google Cloud `me-central1`); AI inference in Ireland (Amazon Bedrock) and the United
  States (Anthropic), with consent; "only the results are kept, and they're stored in Qatar".
- `apps/academorix/docs/src/internal/security/threat-model-ai-surface.md` (ACA-2754): the threats and the controls this addendum cites.
- `apps/academorix/docs/src/internal/adr/0054-ai-agent-tools-and-approvals-as-built.md`: tools are a closed list; generated tools are off; the
  denylist.
- `apps/academorix/docs/src/internal/policies/sub-processors.md` (ACA-105) and `apps/academorix/docs/src/internal/policies/retention-windows.md`.

**One mismatch carried over, not new.** Legal v2.2 says Bedrock in Ireland. The code pins Bedrock to `eu-north-1`
(Stockholm) (`services/platform/ai/src/modules/ai/functions/bedrock-policy.function.ts`). ACA-2623 aligns the text and the code. Every row below that
names the Bedrock location says "Ireland in the legal text, Stockholm in the code today" until it does.

## 2. The decisions this addendum records

| Date | Who | Decision | Source |
| --- | --- | --- | --- |
| 28 Nov 2026 | Owner | "Approve AI plan full day1 nothing deferred." All 11 recommendations of the plan are approved: channels (in-app, MCP, WhatsApp, Telegram, email, Apple Messages for Business), staff connectors, the morning brief, every eligible catalogue action as an opt-in tool, enterprise controls. | AI surface plan, sections 10 and 11 |
| 28 Nov 2026 | Owner, via the CTO | Every pending privacy review is agreed and done; nothing holds on one. Each feature still ships its PII table row and DPIA note. Layla records the owner's sign-off. | `FIG-88` decision log |
| 28 Nov 2026 | Owner | The safety lines stay: L3 and L4 actions are never tools; medical, safeguarding, message bodies, pickup, documents and signatures, payroll and bank details and exports are never tools; the model never approves its own writes. | AI surface plan, section 11 |
| 28 Nov 2026 | Owner | A separate WhatsApp assistant sender, never the academy messaging number. Retire the pasted connector token once OAuth ships. One grant per academy. | AI surface plan, section 10 (items 2, 4, 6) |
| 27 Nov 2026 | Management, legal v2.2 | Processing in the EU or US with consent; storage in Doha. | `apps/academorix/docs/src/internal/policies/legal/v2.2/README.md` |
| 29 Nov 2026 | CTO, from recorded owner decisions | One sentence for where AI runs, used everywhere: "Academorix AI requests are processed in the United States or the European Union, and are not used to train models." | ACA-2817 (landing wording) |
| 2 Dec 2026, ~18:37Z | Owner | ACA-2752 deferred to phase 2; features that depend on it stay flagged off in production. | ACA-2752 comment |
| 2 Dec 2026, ~19:10Z | Owner ("I sign the AI texts") | Supersedes the 18:37Z deferral. The owner signs this addendum and the AI provider texts (ACA-3058). Counsel reviews after launch (phase 2), in line with the owner's rule that a privacy review never blocks. AI is ON for launch on 14 Dec ("AI day 1, all on"). ACA-2391's "AI flagged off until counsel" is superseded. | `FIG-88` decision log, 2 Dec |

**Flags, as the code sets them at `8f4ed9f84c`.** Every flag in this addendum is OFF in production and out of every all-on list, except the in-app and public-help flags that rows R10 and R11 record as they already run:
`ai.oauth`, `ai.connectors.staff`, `ai.tools.generated`, `ai.mcp.server`, `ai.mcp.apps`, `ai.channels.whatsapp`,
`ai.channels.telegram`, `ai.channels.email`, `ai.channels.apple`, `ai.morningBrief`, `ai.policies`,
`ai.approvals.outside`, `ai.tools.roleSet` and `ai.publicHelp.docs` are `offEverywhere` (development, staging and
production all off; `packages/academorix/api/src/core/flags.ts:645-652`); the flag notes say staging turns them on
for the demo academy only, by tenant override. On top of the flags, the MCP server and the OAuth server are dark in
production in code (`MCP_SERVER_ON.production` and `OAUTH_DISCOVERY_ON.production` are false; R1, R2).
**Correction to the 29 Nov draft:** `ai.publicHelp` is not off. It is `onFromLaunch` (development off, staging and
production on; `packages/academorix/api/src/core/flags.ts:1932`) since the owner's all-on decision of 28 Nov; R11
records it. The in-app Assistant's flags (`ai.engine`, `ai.agent`, `ai.threads`) run in production as R10 records.

**What "AI ON for launch" means here.** The 2 Dec decision keeps the in-app Assistant (R10) running in production as
its code defaults say. It does not change a default of rows R1 to R9: those flags are turned on for production only
by an operator, after the owner signs section 18. The other gates the flag notes in the code name (Oryx live, legal
v1.0.2 in force through ACA-2623, the two role-gate fixes) are not changed by this addendum. Counsel's review is no
longer one of them.

## 3. Controls every row relies on

These hold for every surface. The rows name only what is specific to them.

| Control | Where (built today unless marked) |
| --- | --- |
| **Safety lines.** `toolRowRefusal` refuses, for every catalogue row, any L3 or L4 risk, any `sensitive` row, the services `care/medical`, `care/safety`, `care/documents`, `comms/messaging`, `comms/marketing`, `platform/audit`, `platform/identity`, `platform/support`, and payroll, bank, identity documents, signatures, consents, message sends, exports, video frames, secrets, deletes and pickup wherever they live. A test runs it over all 2,480 rows on every CI run. | `services/academorix/assistant/src/modules/ai_consent/functions/security/safety-lines.ts`, `__tests__/security/safety-lines.test.ts`, `apps/academorix/docs/src/internal/privacy/field-classes.json` |
| **No free text written by others reaches a model.** `guardModelFacts` is the last gate on every tool result: it drops note, comment, body, message, transcript and similar fields at any depth, strips hidden characters, and cuts a list to one page of 50 rows. | `modules/ai_consent/functions/security/tool-output.ts`; applied in `modules/chat/functions/turn.function.ts`, `modules/ai_consent/functions/mcp/billing-tools.ts` and `modules/ai_consent/functions/mcp/agent-tools.ts` |
| **Untrusted content gets no write.** A turn that holds an attachment, a web page, a forwarded message or an email body is offered no write tool (`toolsForSources`). | `modules/ai_consent/functions/security/turn-sources.ts` |
| **The model never approves.** `approvalSourceAccepted` accepts only an in-app press, an MCP elicitation, a channel button or an out-of-band push. Tool input, chat text and typed channel text never approve. `consumeConfirmation` runs a write only with a recorded press, once, within 15 minutes, for the same person and the same arguments. | `modules/ai_consent/functions/security/approval-source.ts`, `modules/chat/functions/confirm-rule.function.ts`, `modules/chat/services/confirmations.service.ts` |
| **Tenant and scope come from the session, grant or channel link, never from input.** A tool argument that names a tenant, academy, organisation or scope is refused. An undeclared argument is refused. | `modules/ai_consent/functions/security/deputy-rules.ts` (`tenantArgumentPaths`, `undeclaredArguments`, `grantAcademyMatches`); `modules/ai_consent/functions/mcp/server.ts`, `modules/ai_consent/functions/mcp/endpoint.ts` |
| **Children.** A child without a current per-child AI "yes" is only counted. With a yes, the first name only: no date of birth, no contact details. An athlete under 18 gets no AI of their own. Medical and safeguarding staff get no AI when those are their only roles. | `modules/ai_consent/functions/security/exfiltration-rules.ts` (`minimiseChildren`), `modules/ai_consent/functions/ai-consent-rule.function.ts`, `modules/ai_consent/functions/minors-rule.function.ts`, `modules/ai_consent/functions/role-rule.function.ts` |
| **No contact details in a channel.** `contactDetailsIn` finds an email address or phone number in text bound for a channel. | `modules/ai_consent/functions/security/exfiltration-rules.ts` |
| **Audit holds ids and counts, never text.** Every grant, tool call, refusal and revoke is audited (`assistant.connector_used`, `assistant.tool_executed`, `assistant.connector_revoked`). | `modules/assistant/functions/audit-publish.function.ts`, `modules/connectors/actions/connectors.action.ts`, `modules/chat/services/confirmations.service.ts` |
| **Owners and admins see the AI activity; members see their own.** The admin activity view and its CSV export (ACA-2745, `audit.view`, behind `ai.policies`) and the member's own view under Connected apps project the audit facts above into ids, words and counts, never message text or tool output; special-category words need `audit.reveal_special`; every export is itself audited. | `services/platform/audit/src/modules/audit/actions/ai-activity.ts`, `services/platform/audit/src/modules/audit/services/ai-activity-rules.ts` |
| **Metering holds counts, never content.** A question on a chat app or in the morning brief is metered in credits as in the app (the channel is a word on the usage row); an outside assistant's MCP calls are counted per member and app, never charged; what a send cost the platform is recorded per academy with the provider's message id and a price, never a number, address or body (ACA-2751). The member sees their own; owners and admins the academy's, with member counts and no names. | `services/platform/ai/src/modules/ai/functions/channel-metering.ts`, `services/platform/ai/src/modules/ai/functions/channel-metering-rule.ts` |
| **Kill switches, top to bottom.** (1) the per-grant revoke; (2) `ai.connectors.consent` or `ai.connectors.staff`; (3) the academy AI switch (`ai.availability`); (4) the platform `ai.engine`. | `apps/academorix/docs/src/internal/security/threat-model-ai-surface.md` R-6 |
| **Redaction before a model call.** Email addresses, IBANs and number runs of 9 or more digits are replaced. **Names are not redacted.** | `services/platform/ai/src/modules/ai/functions/redact.function.ts` |
| **Limits.** At most 50 rows a page; 60 calls a minute and 2,000 a day per grant or link, as policy defaults the academy can tighten and never loosen. Rule built; the counting is built too (ACA-2746, checked 2 Dec): `takeAiLimit` counts every MCP call and every channel message against the grant or link, the academy (600 a minute, 20,000 a day) and the app (3,000 a minute, 100,000 a day), and refuses when any allowance is spent or the counters can't be read. | `modules/ai_consent/functions/security/exfiltration-rules.ts` (`rateVerdict`, `effectiveRateLimits`); `services/academorix/assistant/src/modules/ai_consent/functions/policy/limits-rule.ts:54-57`; `services/academorix/assistant/src/modules/ai_consent/functions/limits.ts:221-247` |
| **One region check.** Each channel and tool call asks the academy's data region through one pure function; an unknown region is refused; channel providers are recorded per academy; the admin page shows where AI data goes. Built (ACA-2747, checked 2 Dec): asked before every in-app turn, every channel turn and delivery, every MCP message and every capability run; a channel whose provider has no row on the processor register, or whose place is unconfirmed, is refused. | `services/academorix/assistant/src/modules/ai_consent/functions/policy/residency-api.ts:137-172`; `services/platform/ai/src/modules/ai/functions/residency-rule.ts:245-258`; `services/academorix/assistant/src/modules/chat/services/chat-agent.service.ts:714-718` |
| **Attack tests.** A red-team corpus (injections in English, Arabic and Russian, redirect and audience attacks, tenant arguments, self-approval, forged signatures, replays, spoofed senders, forbidden rows) runs in CI. | `__tests__/security/red-team.test.ts`, `modules/ai_consent/functions/security/red-team-corpus.ts`, `modules/assistant/evals/cases/red-team.json` |

## 4. How to read a row, and what is built

Each row below has the same lines:

- **What is sent:** the data, and its limits.
- **To whom:** each party that receives it, and where.
- **For how long:** at us, and at each party.
- **Control in code, built today:** controls that exist in the tree now, with their file.
- **Control in code, built by the issue named:** controls that the build had to deliver. On 29 Nov they were not
  in the tree; on 2 Dec each named issue has code in the tree behind its flag (the control status below), and the
  "Controls in code at `8f4ed9f84c`" line of each row says what was read. Where the text proposes a limit (a
  lifetime, a field), it is **proposed by Layla for the build and counsel to confirm**, not a fact about code.
- **Flag:** the switch and its production state.
- **Residual risk:** our view, for counsel to confirm.
- **TO CONFIRM:** open facts.

Since 2 Dec each row also carries these lines, read from the code at `8f4ed9f84c`:

- **Processing and purpose:** what the surface does with the data, and why.
- **Data categories:** the data, with **children's data** and **special-category data** called out.
- **Lawful basis:** in the terms this addendum and the 25 Nov addendum (its sections 6 and 8) already use, and no
  others: (a) the academy's instruction under the DPA, the academy being the controller of its members' and
  athletes' data; (b) explicit consent, the academy's accepted AI notice plus the guardian's per-child AI "yes" (the
  athlete's own from 18), which is the four-layer consent model of the 25 Nov addendum, section 8; (c) the person's
  own per-channel consent (`assistant_channel_consents`, text version `ai-channels-1.0.2`); (d) for a transfer out
  of the hosting region, the 25 Nov addendum's options: processor terms (b) and explicit consent (d) of its section
  6; (e) a disclosure the person directs to their own provider (counsel question 1, open). Where none of these
  covers a surface, the row says so as a gap.
- **Recipients, processors and region:** who receives the data, under which terms, and where.
- **Retention as built:** what the code keeps, how long, and the purge job that deletes it (its schedule in UTC).
- **Controls in code at `8f4ed9f84c`:** each control with its file and line: consent gates, the refusals for
  athletes under 18, scopes, rate limits, purge jobs, the region check.
- **Flag defaults:** each flag as development / staging / production, from `packages/academorix/api/src/core/flags.ts`.
- **Audit:** the audit actions the surface writes (ids, words and counts only).
- **Gaps:** a control the row needs that the code does not hold. Each is listed again in section 16a for Triage.

**Control status (2 Dec 2026).** The 29 Nov draft listed most of this surface as not built. On `8f4ed9f84c` every
build issue the rows name has code in the tree, behind its flag: the OAuth server (identity), connector grants v2
and the staff switch, the MCP server and its cards, outside approvals, generated tools and the role tool set, the
channel adapter, linking and step-up, WhatsApp, Telegram, Apple and email adapters, the morning brief, per-channel
consent, the region check, the AI policies and the call counters. The lines below were re-read against that commit
by the build agent on 2 Dec. Layla's own tick is still open: the "Checked by Layla" column stays "not yet" until she
re-reads them, and no agent fills it. **A row is not ready for the owner's signature while any line in it is
unbuilt.** Section 16a lists what is still missing.

| Row | Built at `8f4ed9f84c` (behind its flag) | Built by | Checked by Layla against the merged code |
| --- | --- | --- | --- |
| R1 | Guardian and staff grants, area scopes, staff switch, hashed tokens, 90 days, revoke, audit; the MCP server, its cards and outside approvals; the counters | ACA-2716, ACA-2725, ACA-2726, ACA-2723, ACA-2746, ACA-2727 | not yet |
| R2 | The OAuth authorization server (PKCE S256, short-lived tokens, rotating refresh, purge); the deputy rules | ACA-2714 (ACA-2715 not re-read) | not yet |
| R3 | The denylist over every row; the generated tool gate; the role tool set | ACA-2719, ACA-2721, ACA-2722 | not yet |
| R4 | The channel rules (signature, linked sender, replay); the assistant sender; linking and step-up; the WhatsApp adapter; approval controls (ACA-2724) | ACA-2717, ACA-2718, ACA-2733, ACA-2734, ACA-2735 | not yet |
| R5 | The Telegram adapter and its secret-token check | ACA-2737 | not yet |
| R6 | The Apple adapter (fake provider only; no MSP chosen) | ACA-2739 | not yet |
| R7 | The email adapter (SES inbound, SPF, DKIM and DMARC, read-only) | ACA-2738 | not yet |
| R8 | The morning brief (email and in-app only) | ACA-2736 | not yet |
| R9 | 90-day thread retention with the channel cap; erasure with the member, the leaver and the academy; channel consent, STOP and unlink; link purge | ACA-2717, ACA-2718, ACA-2755 | not yet |
| R10 | The in-app Assistant, its minors, role and region checks, saved conversations | the AI day-1 build | not yet |
| R11 | The public help chat (on); the Help Centre Assistant (off); the widget (no server path) | ACA-2732 | not yet |

## 5. R1. Staff connectors, and the MCP server calls they carry

An outside assistant (Claude, ChatGPT, Cursor, Codex) connects to `mcp.academorix.com` as a person and calls tools.
Today only a guardian can connect, for five billing tools. The build adds staff roles and area scopes.

- **What is sent:** The results of the tool calls the grant's scopes allow, for the connected person's role.
  Staff reads: today's overview and trends, attendance reports, trials, athlete lookup (first name, team, status),
  venue occupancy, overdue invoices and payment status (amounts, counts), credentials expiring (status only),
  schedules, session details, missed sessions. Staff drafts and approved acts: a report write-up, a booking, an
  attendance mark, a payment reminder, a note, each only after the person's own press. Pages of at most 50 rows.
  First names only, with no date of birth and no contact details. No free text written by others. A child without
  an AI yes is counted only. Never medical, safeguarding, message bodies, pickup, documents, payroll, bank details,
  exports or any `sensitive` row. Scopes (built today): `billing.read`, `bookings.with_confirmation`. Scopes
  (ACA-2716): `family.read`, `family.book`, `schedule.read`, `attendance.write`, `people.read`, `finance.read`,
  `finance.remind`, `reports.read`, `drafts.write`, `help.read`. Paying, refunds, permissions, exports, mass
  messages and deletes are never scopes.
- **To whom:** The person's own assistant host, for the connected person only. The host and its model run
  outside our region and outside our control (Anthropic for Claude, OpenAI for ChatGPT, the tool vendor for Cursor
  or Codex). We do not choose it, pay for it or send it anything the person has not connected it to. Our model
  providers (Bedrock, Anthropic) take no part in an MCP call: the outside assistant's model reads the result.
  Storage stays in Doha. **For counsel:** for a guardian this is a disclosure the person directs to their own
  provider; for staff the academy is the controller, so a staff connection needs the academy's switch and the DPA
  should say connections happen on the academy's instruction (ACA-2753). Counsel question 1.
- **For how long:** Our side: a grant lasts 90 days (`AI_CONNECTOR_GRANT_DAYS`), can be revoked at any time, and
  an expired or revoked grant is kept 30 days for the Connected apps history, then purged
  (`retention.connectors.purgeDays`, bounds 1 to 90). The connector token is stored only as its SHA-256 and shown
  once. Audit rows keep ids and counts, for the academy's audit retention. No tool result is stored by us. The
  outside assistant keeps what it keeps under its own terms. Runbook note R-1 of the threat model.
- **Control in code, built today:** `modules/connectors/actions/connectors.action.ts` (grants, scopes, hashed token, 90 days, revoke, audit; the
  session MCP endpoint refuses a call without a live grant covering the tool); the MCP server, `mcp/` (ACA-2725:
  OAuth bearer tokens for its own resource only, checked by identity's introspection on every request; RFC 9728
  metadata; the academy from the grant, never from input; refuses undeclared and tenant arguments; `guardModelFacts`
  on every result; record ids stay on our side behind sealed handles kept one hour per grant, `modules/ai_consent/functions/mcp/handles.ts`; a
  write needs a recorded press, ACA-2754 F-AI-01; every call audited with the tool and grant only);
  `modules/ai_consent/functions/security/deputy-rules.ts`; `modules/ai_consent/functions/security/approval-source.ts`; `modules/ai_consent/functions/security/exfiltration-rules.ts`;
  `modules/ai_consent/functions/security/safety-lines.ts`; the pasted connector token retired where OAuth is on (ACA-2726,
  `modules/ai_consent/functions/connectors/retirement.ts`: no new token, one minted before only through its live grant until it expires or is
  revoked, never the session alone; the phone app's "Connect an outside assistant" sheet is the OAuth consent
  screen, and only the person's own browser or phone app session may press Allow, identity `consentDecider`;
  Connected apps lists OAuth grants, pasted-token grants and the linked chat channels together, each with Revoke or
  Unlink). No new personal data: the sheet shows what the consent screen already shows, and a channel row shows only
  the link's hint the server already keeps (•••4567), to the member themself.
- **Control in code, built by the issue named:** ACA-2716 (area scopes; a grant bound to one academy chosen on the
  consent screen; staff grants need the academy switch, owner-only and off by default; effective access is the
  overlap of the academy ceiling, the person's role and grants, their own AI permissions, and the grant's scopes;
  existing guardian grants migrate unchanged; a tenant-isolation test). ACA-2723 (the press controls: elicitation, the in-app approval list,
  out-of-band push). ACA-2746 (counts per grant, kill switches, an operator block list per client). ACA-2727
  (MCP Apps cards: they render the same allow-listed facts, no new data).
- **Flag:** `ai.connectors.staff` (academy ceiling, owner-only), `ai.mcp.server`, `ai.mcp.apps`: OFF in
  production. `ai.connectors.consent` (guardians, existing) stays as it is.
- **Residual risk:** Medium. Every result is assumed to leave through the outside assistant's own web and email
  tools. Limits (allow-lists, pages, no exports, rate limits, minimising) shrink what can leave; they cannot
  stop a result the person chose to send.
- **TO CONFIRM:** which assistant hosts keep what (training, retention). The hosts' directory terms.
  Counsel question 9 of the earlier addendum, now owner step ACA-2762.
- **Processing and purpose:** a member's own outside assistant calls Academorix tools over MCP as that member, so
  they can read their academy work, draft, and (with their own press in Academorix) act from the assistant they
  already use. Guardians reach billing and bookings; staff reach the area scopes of their role.
- **Data categories:** identifiers (user, academy, grant and client ids, the client's name); the academy records the
  scopes allow (sessions, attendance, trials, invoices and amounts, venue occupancy, credential status); a staff
  member's display name where a tool returns one. **Children's data:** first name, team, status, attendance and
  balances, only for a child with a current AI "yes", the rest counted. **Special-category data: none.** Medical,
  safeguarding, documents, signatures and every `sensitive` row are never tools (`toolRowRefusal`).
- **Lawful basis:** a guardian's own connection: a disclosure the person directs, basis (e), counsel question 1,
  open. A staff connection: the academy's instruction, basis (a), given by the owner's staff switch. A child's data:
  explicit consent, basis (b).
- **Recipients, processors and region:** the member's chosen assistant host (Anthropic for Claude, OpenAI for
  ChatGPT, the vendor for Cursor or Codex), in the host's own region and under its terms; for a guardian's own
  connection not our processor (counsel question 1). No Academorix model provider takes part in an MCP call. Grants
  and audit stay in the hosting region (Doha in `packages/academorix/domain/src/core/company-facts.ts:135-141` today).
- **Retention as built:** a grant lasts 90 days (`packages/academorix/domain/src/core/site/ai-connector-scopes.ts:30`).
  Expired or revoked grants are deleted 30 days later (`retention.connectors.purgeDays`, bounds 1 to 90,
  `packages/academorix/domain/src/core/platform/retention.ts:46`) by `purgeConnectorGrants`
  (`services/academorix/assistant/src/modules/connectors/actions/connectors.action.ts:633-671`), daily at 03:40
  (`services/academorix/assistant/src/infra/cron.ts:85-88`). The pasted token is kept only as SHA-256
  (`services/academorix/assistant/src/modules/connectors/actions/connectors.action.ts:159-160`). Sealed record handles
  last one hour per grant (`services/academorix/assistant/src/modules/ai_consent/functions/mcp/handles.ts:15`). A
  leaver's grants are erased with their channel links
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels.ts:839-882`).
- **Controls in code at `8f4ed9f84c`:** under 18: `connectorLayers` counts an athlete under 18, or an age that can't
  be read, as excluded (`services/academorix/assistant/src/modules/ai_consent/functions/connectors/layers.ts:95-112`),
  so the consent offers no scope and `aiConnectOptions` shows no button
  (`services/academorix/assistant/src/modules/ai_consent/functions/connectors/connect-options.ts:104-160`); consent,
  minting and Connected apps answer not_found to a minor or a no-AI role
  (`services/academorix/assistant/src/modules/connectors/actions/connectors.action.ts:225-243`); the legacy billing MCP
  refuses a minor (`services/academorix/assistant/src/modules/ai_consent/functions/mcp/legacy.ts:257`). On every MCP
  message the server asks the region check, the academy's AI policy, the operator's client block list, the counters
  and the minors rule (`services/academorix/assistant/src/modules/ai_consent/functions/mcp/server.ts:150-168`). Rate
  limits: 60 a minute and 2,000 a day per grant
  (`services/academorix/assistant/src/modules/ai_consent/functions/security/exfiltration-rules.ts:21-24`), counted in
  `takeAiLimit` (`services/academorix/assistant/src/modules/ai_consent/functions/limits.ts:221-247`). Production is
  dark in code: `MCP_SERVER_ON.production` is false
  (`services/academorix/assistant/src/modules/ai_consent/functions/mcp/resource.ts:35-41`).
- **Flag defaults (development / staging / production):** `ai.connectors.staff` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1862`); `ai.mcp.server` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1824`); `ai.mcp.apps` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1833`); `ai.approvals.outside` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1872`); `ai.connectors.consent`, the guardian consent screen that
  existed before this surface, off / on / on (`packages/academorix/api/src/core/flags.ts:1806`).
- **Audit:** `assistant.connector_granted`
  (`services/academorix/assistant/src/modules/connectors/actions/connectors.action.ts:462`),
  `assistant.connector_revoked`
  (`services/academorix/assistant/src/modules/connectors/actions/connectors.action.ts:539`),
  `assistant.connector_used` with the tool name and the grant kind only
  (`services/academorix/assistant/src/modules/connectors/actions/connectors.action.ts:607-624`),
  `assistant.mcp_tool_called` and `assistant.mcp_tool_refused` with the grant and client ids
  (`services/academorix/assistant/src/modules/ai_consent/functions/mcp/server.ts:212-223`),
  `assistant.connectors_staff_changed`
  (`services/academorix/assistant/src/modules/ai_consent/functions/connectors/staff-switch.ts:119`), and the outside
  approval actions (`services/academorix/assistant/src/modules/ai_consent/functions/approvals/outside-store.ts:122-128`).
- **Gaps:** none found in this row.

## 6. R2. The OAuth client registry

`auth.academorix.com` becomes an OAuth 2.1 authorization server so Claude, ChatGPT, Cursor and Codex connect
without a pasted token (ACA-2714).

- **What is sent:** Stored by us, in the identity service: the client record (client id, name, redirect URIs,
  the client's Client ID Metadata Document address or, for Dynamic Client Registration, the registered fields);
  authorization codes; access tokens; refresh tokens; the consent record (the grant row: client, scopes, academy,
  person, 90 days, last used, revoked). Shown to the person on the consent screen: the client's name and domain,
  the academy and the scopes. Sent to the client: a code, then tokens bound to one audience. No child data and no
  academy record moves in this row. The person's user id and the academy id are the personal data in it.
  **Proposed by Layla:** a registered client's contact email, if its metadata carries one, is not stored.
- **To whom:** The client receives its own code and tokens. We fetch a client's metadata document from the
  client's own address. The registry sits in Doha. No sub-processor.
- **For how long:** Authorization codes: single use, a few minutes. Access tokens: short-lived (minutes). Refresh
  tokens: rotate on use, stored only hashed, never beyond the grant's 90 days. A revoked grant kills its tokens.
  Codes and tokens are **proposed limits, TO CONFIRM against the build** (ACA-2714 sets the numbers; Layla records
  them here). Client records: kept while the client is registered; an unused dynamically registered client is
  removed after a set period, **TO SET by the build**. Consent records: as the grant, then the purge above.
- **Control in code, built today:** `modules/ai_consent/functions/security/deputy-rules.ts`: `audienceMatches` (exactly one audience, our
  canonical https resource), `noTokenPassthrough` (the inbound token never appears in an outbound URL, header or
  body), `redirectUriAllowed` (byte-for-byte match; no wildcard, fragment, user info, or script, data or file
  scheme), `grantAcademyMatches`. Tests: `__tests__/security/deputy-rules.test.ts`, `__tests__/security/red-team.test.ts`.
- **Control in code, built by the issue named:** ACA-2714: PKCE with S256 only; exact redirect allow-lists; client
  registration by Client ID Metadata Document and Dynamic Client Registration; audience-bound (RFC 8707) short-lived
  access tokens; rotating refresh tokens; the consent screen is the grant screen and names the client, its domain,
  the academy and the scopes; every issue, refresh and revoke audited (ids only); tests for PKCE downgrade,
  redirect mismatch, token replay and a cross-tenant token. The fetch of a client's metadata document is limited to
  https and refuses internal addresses (proposed by Layla). ACA-2715: SSO-aware connections and step-up.
- **Flag:** `ai.oauth`: OFF in production.
- **Residual risk:** Low to Medium. A rogue client, or a stolen token, is the main risk; the deputy rules and the
  short lifetimes bound it.
- **TO CONFIRM:** the 29 Nov question (token lifetimes and client-record retention once ACA-2714 is built) is
  answered from the code on 2 Dec, under "Retention as built" below. Still open: ACA-2715 (SSO-aware connections
  and step-up) was not re-read for this row.
- **Processing and purpose:** the identity service registers outside assistant clients and issues codes and
  tokens, so a member connects through a consent screen instead of pasting a token.
- **Data categories:** user id and academy id; the client record (id, name, redirect URIs, metadata address);
  codes and tokens (hashed); the grant row (client, scopes, academy, person, dates). **Children's data: none.
  Special-category data: none.**
- **Lawful basis:** the member's own request for the connection, basis (e) for a guardian and basis (a) for staff,
  as R1.
- **Recipients, processors and region:** the client receives only its own code and tokens; we fetch a client's
  metadata document from the client's own address. The registry is in the identity service, in the hosting region.
  No sub-processor.
- **Retention as built:** a code lives 2 minutes and is used once; an access token 10 minutes; a refresh token 30
  days unused and never longer than its grant; a dynamically registered client with no grant is removed after 30
  days unused; a client's metadata is fetched again after 24 hours; codes and tokens that ended, and revoked grants,
  are deleted 30 days later (`services/id/identity/src/modules/identity/actions/oauth/rules.ts:29-39`), by
  `purgeOAuth` (`services/id/identity/src/modules/identity/actions/oauth/grants.ts:344-348`), daily at 03:27
  (`services/id/identity/src/infra/cron.ts:95-98`).
- **Controls in code at `8f4ed9f84c`:** PKCE with S256 only
  (`services/id/identity/src/modules/identity/actions/oauth/rules.ts:495-498`); production is dark in code,
  `OAUTH_DISCOVERY_ON.production` is false (`services/id/identity/src/modules/identity/actions/oauth/config.ts:26-33`);
  the pasted token is retired wherever OAuth is on, and a failed flag read counts as retired
  (`services/academorix/assistant/src/modules/connectors/actions/connectors.action.ts:203-210`); `audienceMatches`
  (`services/academorix/assistant/src/modules/ai_consent/functions/security/deputy-rules.ts:43`),
  `redirectUriAllowed` (`services/academorix/assistant/src/modules/ai_consent/functions/security/deputy-rules.ts:91`),
  `noTokenPassthrough` (`services/academorix/assistant/src/modules/ai_consent/functions/security/deputy-rules.ts:102`),
  `grantAcademyMatches` (`services/academorix/assistant/src/modules/ai_consent/functions/security/deputy-rules.ts:120`).
- **Flag defaults (development / staging / production):** `ai.oauth` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1815`).
- **Audit:** `oauth.grant_issued`, `oauth.token_issued`, `oauth.token_refreshed`, `oauth.token_revoked`,
  `oauth.grant_revoked` and `oauth.replay_refused`
  (`services/id/identity/src/modules/identity/actions/oauth/standing.ts:196-223`).
- **Gaps:** none found in this row.

## 7. R3. Generated tools

Every catalogue action the risk model allows can become a tool, generated into a manifest (ACA-2719, ACA-2721).
Each stays opt-in per academy, by role. The hand-written tools stay for the privacy-heavy cases (ACA-2722).

- **What is sent:** What each tool's output field allow-list lets through, for the person who called it. Eligible:
  reads at L0 or L1; drafts and approved acts at L2. Never: any L3 or L4 row, any `sensitive` row, any output
  field classed `special` or `secret`, medical, safeguarding, message bodies, pickup, documents and signatures,
  payroll and bank details, exports. A tool sends nothing on its own: its result goes to whoever called it, which
  is the in-app Assistant (and then to the model provider, redacted), an outside assistant through MCP (R1), or a
  channel (R4 to R7).
- **To whom:** As the calling surface says. The owning service answers as the person, so the person's own
  permissions apply and nothing is recomputed.
- **For how long:** A tool result is not stored by the tool. A saved conversation keeps tool names only, never
  arguments or results (90 days, R9). The audit keeps the tool name, the channel and record ids, never the arguments
  or results.
- **Control in code, built today:** the closed tool list (`modules/agent/__tests__/tools.test.ts`); `toolRowRefusal` and the denylist
  test over all 2,480 catalogue rows (`modules/ai_consent/functions/security/safety-lines.ts`, `__tests__/security/safety-lines.test.ts`);
  `apps/academorix/docs/src/internal/privacy/field-classes.json`; `guardModelFacts`; `toolsForSources`; the ADR 0054 rule that every row starts
  with `tool.default: false`.
- **Control in code, built by the issue named:** ACA-2719 (the manifest generator writes only rows the owner
  switched on, plus the hand rows); ACA-2721 (each tool has a description, an output allow-list and an eval case; a
  coverage test fails when a tool has no eval; the denylist test fails on any forbidden row, any L3 or L4 row, any
  `sensitive` row and the named services); ACA-2722 (the role tool sets). The academy's admin policies decide which
  tools are on for which role (ACA-2744, built behind `ai.policies`: only rows the safety lines let through can be
  picked, an organization's ceiling only takes away, the policy is read on every call, and the policy itself is never
  a tool).
- **Flag:** `ai.tools.generated` (existing): OFF in production. The owner switches rows on in batches from the
  pilot table only, after a privacy review of each batch.
- **Residual risk:** Medium. The risk is drift: a field that was a label becomes free text, or a new field is
  added to an allow-list without a classification. Runbook note R-3 puts this on the privacy reviewer for every
  allow-list change.
- **TO CONFIRM:** which rows the owner switches on for the pilot academy, and the reviewer's note for each batch.
- **Processing and purpose:** an academy offers catalogue actions as AI tools to its members, by role, so the
  in-app Assistant, an outside assistant or a chat channel can read for the member or, after the member's own press,
  act for them.
- **Data categories:** the fields each switched-on tool's output allow-list lets through: academy records, amounts,
  times, names of sessions and teams. **Children's data:** first names and counts under the children rule.
  **Special-category data: none.** No output field classed `special` or `secret`, no `sensitive` row, no L3 or L4
  row and none of the never-tool services.
- **Lawful basis:** the academy's instruction, basis (a): the owner or an admin switches each tool on. A child's
  data: explicit consent, basis (b).
- **Recipients, processors and region:** as the calling surface: the model provider of R10 for the in-app
  Assistant, the outside assistant host of R1, the channel provider of R4 to R7.
- **Retention as built:** nothing is stored by the tool. Saved conversations keep tool names only (R9); the audit
  keeps ids and counts.
- **Controls in code at `8f4ed9f84c`:** the gate is read from the session on every use, never cached: the flag, the
  academy's own list (empty by default), the academy's AI policy, the member's permissions and AI permissions, and
  the minors and role rules (`services/academorix/assistant/src/modules/agent/functions/generated-gate.ts:56-66`);
  `toolRowRefusal` runs again on every use (`generatedToolRefusal`,
  `services/academorix/assistant/src/modules/agent/functions/generated.ts:199`); arguments are capped at 32,768
  bytes and checked against the tool's schema
  (`services/academorix/assistant/src/modules/agent/functions/generated.ts:305`); at code generation, a tool marked
  for minors may not be offered on MCP, WhatsApp, Telegram or Apple unless its DPIA note names that channel, else
  the generator refuses it (`packages/academorix/cli/src/core/gen/functions/contributions.function.mjs:646-652`,
  `packages/academorix/api/src/core/contributions.ts:175-180`).
- **Flag defaults (development / staging / production):** `ai.tools.generated` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1883`); `ai.tools.roleSet` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1903`); `ai.agent.writeTools` off / on / off
  (`packages/academorix/api/src/core/flags.ts:1552`).
- **Audit:** an approved write is `assistant.tool_executed`
  (`services/academorix/assistant/src/modules/agent/functions/write-audit.function.ts:13-24`); a call from an outside
  assistant as in R1.
- **Gaps:** none found in this row.

## 8. R4. WhatsApp, through Meta's WhatsApp Cloud API

A person messages the Academorix Assistant on WhatsApp, links their account once, then gives it tasks. The
assistant is a separate sender, never the academy's messaging number (ACA-2733).

- **What is sent:** Inbound: the person's message text, their WhatsApp number (the sender id) and a message id.
  Outbound: replies built from allow-listed facts (counts, first names of AI-consented children, amounts, times,
  session names), reply buttons (Approve, Change, Cancel) whose payload is a server-issued single-use id, list
  messages (an academy pick), and, outside the 24-hour window, an approved Utility template (R8). Never medical,
  safeguarding or a child's sensitive detail; names minimised; no contact details in the text. The turn's text and
  facts also go to the model provider as in-app chat does (the earlier addendum, sections 3 and 6).
- **To whom:** Meta Platforms (the WhatsApp Business Platform, Cloud API). Meta is our sub-processor here, because
  we choose and pay for it. Where Meta processes and stores the message: **TO CONFIRM** (Meta's Cloud API data
  centres and any local-storage option; ACA-1088 reads Meta's published page). Meta is already in the draft
  sub-processor list as optional and off; this row extends it to the assistant. The model provider is as for the
  in-app chat: Bedrock (Ireland in the legal text, Stockholm in the code today) or the Claude API (United States).
- **For how long:** Ours: the transcript 90 days (R9); the link 90 days, revocable; the sender's number only as a
  hash (see the note below); replay marks a few minutes; an approval set's preview until it is used or expires
  (15 minutes at most), the set's hashes 30 days after expiry. Meta's: **TO CONFIRM**; Meta keeps message content under
  its own terms, which go in the notice (R-2 of the threat model). Our purge does not reach Meta's copy.
  Existing: a STOP is kept as a keyed hash on `text_suppressions` and honoured on every send.
- **Control in code, built today:** `modules/ai_consent/functions/security/channel-rules.ts`: `verifyHmacSha256` (HMAC-SHA256 over the raw body,
  constant-time; a missing or malformed signature fails), `linkedSender` (one live, verified, unexpired, unrevoked
  link for exactly this channel and sender id; two live links are ambiguous and refused), `replayVerdict` (a message
  is processed once, within five minutes). `modules/ai_consent/functions/security/approval-source.ts` (`channel_button` is the only way a
  channel approves; typed "yes" never does). `services/platform/notifications/src/modules/whatsapp/actions/whatsapp.action.ts` and
  `services/platform/notifications/src/modules/notifications/services/text-suppressions.service.ts` (the sender, the 24-hour window, STOP). The old inbound relay
  (`services/academorix/messaging/src/modules/messaging/listeners/whatsapp-inbound.listener.ts`) routes a reply to the person last messaged on a number; the
  assistant never uses it (threat model F-AI-08). The assistant sender, kept apart from academy messaging threads
  (ACA-2733): its own Phone Number ID per environment (`services/platform/service-kit/env-config.ts`, set by the owner; production is
  owner step ACA-2758), its own token (`WhatsAppAssistantAccessToken`, a name only), and `whatsappSenderFor`
  (`modules/ai_consent/functions/security/channel-rules.ts`) routing each event of the shared signed webhook by the number it was sent to, so a
  message to the assistant reaches only the assistant channel adapter and a reply to the academy never reaches the
  assistant (`services/platform/notifications/src/modules/notifications/actions/whatsapp-interactive.ts`). The assistant number's STOP list and
  24-hour window keep only the keyed HMAC of the number, with no person or academy. Approval controls (ACA-2724,
  `services/academorix/assistant/src/modules/ai_consent/functions/approvals/control-rule.ts`, `services/academorix/assistant/src/modules/ai_consent/functions/approvals/redeem.ts`): every
  write proposed on WhatsApp ends with Approve, Change and Cancel reply buttons whose ids are server-issued, single
  use, bound to the person, the sender, the question and the preview, and stored only as SHA-256
  (`assistant_approval_sets`); typed text, even the exact id, never approves; a preview carrying a contact detail or
  a special-category term is never sent (the person approves in the app); every approve, change and cancel is
  audited with ids only.
- **Control in code, built by the issue named:** ACA-2718 (linking: the person messages first; a sign-in
  link on `auth.academorix.com` and a 6-digit code typed back; the sender's number must match the verified
  `user.phoneNumber`; an owner of several academies picks one; unlinked senders get one fixed reply and no data;
  the number stored only as a hash; step-up before writes and after 12 idle hours); ACA-2734 (interactive messages,
  the 24-hour window, templates); ACA-2735 (the adapter: per-person and per-academy switches honoured on every
  message; guardians under the connector-consent model and the child's AI consent); ACA-2724 (approval controls per
  channel); ACA-2747 (the region check and the provider recorded per academy); ACA-2755 (consent per channel).
  **Note for the build, by Layla:** the existing delivery hashes in `services/platform/notifications` are unsalted
  SHA-256 and so linkable to a number; a phone number space is small enough to enumerate. Store the link's number
  as the keyed hash `text_suppressions` already uses (`PhoneHashKey`), not as a plain hash.
- **Flag:** `ai.channels.whatsapp`: OFF in production. The production assistant number is owner step ACA-2758;
  until then only the WhatsApp test number, in staging, for the demo academy.
- **Residual risk:** Medium. Message content passes through Meta outside Qatar, and our purge cannot reach it.
  The content is limited by the safety lines to first names, counts, amounts and times.
- **TO CONFIRM:** Meta's data location and retention for the Cloud API; whether Meta's business data processing
  terms are in place on our account; whether the profile name in Meta's webhook is dropped (it must be).
- **Processing and purpose:** a linked member asks the Assistant on WhatsApp and gets answers and approval buttons
  there, without opening the app.
- **Data categories:** the member's WhatsApp number (the sender id; stored only as a hash, see the gap below);
  message text the member types, which can contain anything they choose to write; replies built from allow-listed
  facts. **Children's data:** first names of children with a current AI "yes", the rest counted. **Special-category
  data:** never in a reply by the safety lines, and a preview with a special-category term or a contact detail is
  never sent; what the member types is theirs and is not filtered on the way in.
- **Lawful basis:** the member's per-channel consent, basis (c), inside the academy's channel ceiling, basis (a); a
  child's data: basis (b); the transfer to Meta: basis (d), counsel question 3.
- **Recipients, processors and region:** Meta Platforms (WhatsApp Cloud API). The processor register keeps its place
  as `unconfirmed` (`packages/academorix/domain/src/core/platform/processors.ts:252-265`), and the region check
  refuses a channel whose place is unconfirmed
  (`services/platform/ai/src/modules/ai/functions/residency-rule.ts:245-258`), so no WhatsApp turn is carried in any
  environment until the register row is confirmed. The model provider is as in R10.
- **Retention as built:** a link lasts 90 days
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels-rule.ts:378`); expired or revoked
  links are deleted 30 days later by `purgeChannelLinks`
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels.ts:896-930`), daily at 03:44
  (`services/academorix/assistant/src/infra/cron.ts:105-108`); the transcript as R9; replay marks 5 minutes
  (`services/academorix/assistant/src/modules/ai_consent/functions/security/channel-rules.ts:19`); approval sets
  purged 30 days after they expire, by an hourly sweep (`services/academorix/assistant/src/infra/cron.ts:95-98`).
- **Controls in code at `8f4ed9f84c`:** `verifyHmacSha256`
  (`services/academorix/assistant/src/modules/ai_consent/functions/security/channel-rules.ts:28`), `replayVerdict`
  (`services/academorix/assistant/src/modules/ai_consent/functions/security/channel-rules.ts:62`), `linkedSender`
  (`services/academorix/assistant/src/modules/ai_consent/functions/security/channel-rules.ts:93`),
  `whatsappSenderFor` (`services/academorix/assistant/src/modules/ai_consent/functions/security/channel-rules.ts:151`);
  the inbound handler (`services/academorix/assistant/src/modules/ai_consent/functions/channels/whatsapp-rule.ts:360`).
  THE delivery gate, before every inbound turn and every reply: the platform kill switch, the academy's AI switch,
  the channel ceiling, the person's eligibility, a live link, the person's current consent
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels-rule.ts:229-243`); eligibility
  refuses an athlete under 18, an unreadable age and a no-AI role
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels.ts:197-200`); then the AI
  policy, the children rule, the region check and the per-link counters
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels.ts:676-751`); children kept
  only with the academy's switch and the guardian's yes
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels-rule.ts:270-278`). Linking:
  the sender must be the member's verified phone
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/link-rule.ts:244-260`), with a step-up
  after 12 idle hours and a step-up no older than 10 minutes before a write
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/link-rule.ts:55-57`). STOP and UNLINK
  words in English, Arabic and Russian
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels-rule.ts:287-310`); a withdrawal is
  never refused (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels-rule.ts:263`).
- **Flag defaults (development / staging / production):** `ai.channels.whatsapp` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1849`).
- **Audit:** `assistant.channel_linked`
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/link.ts:682`),
  `assistant.channel_unlinked` (`services/academorix/assistant/src/modules/ai_consent/functions/channels/link.ts:632`),
  `assistant.channel_link_moved`
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/link.ts:1122`),
  `assistant.channel_stepped_up`
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/link.ts:1207`),
  `assistant.channel_consent_changed`
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels.ts:385`),
  `assistant.channels_erased`
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels.ts:869`), the approval actions
  (`services/academorix/assistant/src/modules/ai_consent/functions/approvals/store.ts:111-118`); one log line per turn
  with the channel and how it ended, never text, a person or a sender id
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/turn-log.ts:14-16`).
- **Gaps:** **gap G1.** The link's sender hash is plain SHA-256 over the channel and the number
  (`senderHash`, `services/academorix/assistant/src/modules/ai_consent/functions/consent-channels-rule.ts:393-397`),
  not the keyed hash the 29 Nov note above asked for. A phone number space is small enough to enumerate, so the
  stored hash can be matched back to a number. **Gap G2** (a launch item, fails closed): Meta's place is
  unconfirmed on the processor register, so the channel cannot carry a turn even with its flag on.

## 9. R5. Telegram, through the Bot API

- **What is sent:** Inbound: message text, the Telegram user id and chat id, a message id. Outbound: replies and
  inline-keyboard approvals, built as in R4. Same limits: never special-category data, names minimised, no contact
  details. The turn also goes to the model provider as in R4.
- **To whom:** Telegram, as the operator of the Bot API and the chat. Telegram bot chats are cloud chats and are
  not end-to-end encrypted (**TO CONFIRM** against Telegram's current terms). Where Telegram stores and processes:
  **TO CONFIRM**. Whether Telegram offers a data processing agreement for the Bot API: **TO CONFIRM**; if it does
  not, whether Telegram is our sub-processor or a channel the person chooses and directs is **for counsel**
  (question 2). The plan notes Telegram is little used in the Gulf and "Telegram as a processor needs review".
  This row is that listing, as ACA-2737 requires before production.
- **For how long:** Ours: as R4 (transcript 90 days, link 90 days). Telegram's: **TO CONFIRM**; under its own
  terms; our purge does not reach it.
- **Control in code, built today:** `modules/ai_consent/functions/security/channel-rules.ts` (`secretTokenMatches` for Telegram's
  secret-token header, `linkedSender`, `replayVerdict`); `modules/ai_consent/functions/security/approval-source.ts`; the inline-keyboard approval
  controls of ACA-2724 (`services/academorix/assistant/src/modules/ai_consent/functions/approvals/render.ts`; a key's callback data is the server's
  single-use id, as in R4).
- **Control in code, built by the issue named:** ACA-2737 (a webhook with the secret-token header check; inline
  keyboards for approvals; the shared linking flow of ACA-2718; the bot token is a `secret()` set by the owner and
  read only through `readAppSecret()`; a fake provider for tests). ACA-2755, ACA-2747 as in R4.
- **Built (ACA-2737, 30 Nov 2026, behind the flag):** `services/academorix/assistant/src/modules/ai_consent/functions/channels/telegram.ts` and
  `modules/ai_consent/functions/channels/telegram-rule.ts`: the webhook refuses any request without the secret-token header (unset secret = every
  request refused); private chats with the person only, text and key presses only (no file is downloaded), a message
  processed once and only while fresh; the sender is the Telegram user id, matched to a live link through the shared
  ACA-2718 flow; approvals are the ACA-2724 inline-keyboard controls, redeemed once as the linked person, Approve after a
  step-up; typed text never approves; the bot token and the webhook secret are `secret()` names
  (`TelegramAssistantBotToken`, `TelegramAssistantWebhookSecret`) read through `readAppSecret()`, values set by the
  owner (ACA-2759); tests use a fake bot. Not a brief channel until the test track passes it.
- **Flag:** `ai.channels.telegram`: OFF in production. The bot and its token are owner step ACA-2759; until then
  a fake provider only.
- **Residual risk:** Medium to High until Telegram's terms and counsel's view are on file. Telegram is the channel
  with the least known about its processing.
- **TO CONFIRM:** the Telegram terms above; whether the channel stays off for any academy without a processor
  agreement (a counsel call).
- **Processing and purpose:** as R4, on Telegram: a linked member asks the Assistant in a private chat.
- **Data categories:** the Telegram user id and chat id (the sender id, stored only as a hash); message text the
  member types; replies from allow-listed facts. **Children's data** and **special-category data** as R4.
- **Lawful basis:** as R4: basis (c) inside basis (a); a child's data basis (b); the transfer basis (d), counsel
  question 2.
- **Recipients, processors and region:** Telegram (Bot API). Telegram has **no row** on the processor register
  (`packages/academorix/domain/src/core/platform/processors.ts`), so the region check refuses every Telegram turn
  as "not on the list of processors" (`services/platform/ai/src/modules/ai/functions/residency-rule.ts:245-258`).
  The model provider is as in R10.
- **Retention as built:** as R4 (link 90 days, purge 30 days later, transcript as R9).
- **Controls in code at `8f4ed9f84c`:** the secret-token header
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/telegram-rule.ts:67`) checked by
  `secretTokenMatches` (`services/academorix/assistant/src/modules/ai_consent/functions/security/channel-rules.ts:46`);
  a body cap of 256 KiB (`services/academorix/assistant/src/modules/ai_consent/functions/channels/telegram-rule.ts:70`);
  private chats only (`services/academorix/assistant/src/modules/ai_consent/functions/channels/telegram-rule.ts:199`);
  the webhook handler (`services/academorix/assistant/src/modules/ai_consent/functions/channels/telegram-rule.ts:383`);
  then the same delivery gate, minors refusal, children rule, region check and counters as R4.
- **Flag defaults (development / staging / production):** `ai.channels.telegram` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1850`).
- **Audit:** as R4 (link, unlink, step-up, consent, erasure, approvals; one log line per turn).
- **Gaps:** **gap G1** applies (the sender hash is unkeyed). **Gap G3** (a launch item, fails closed): Telegram has
  no processor register row, so the channel cannot carry a turn even with its flag on.

## 10. R6. Apple Messages for Business, through a messaging service provider

- **What is sent:** Inbound: the person's message text and Apple's opaque conversation id (not a phone number).
  Outbound: replies and list pickers for approvals, built as in R4. Same limits. A conversation starts only from
  the person, as Apple requires, so the assistant sends nothing proactive on Apple (no morning brief, R8). The turn
  goes to the model provider as in R4.
- **To whom:** Apple, as the carrier of Messages for Business, and the messaging service provider (MSP) between
  Apple and us. The MSP is the owner's choice and a paid service (owner step ACA-2757); **which MSP is not yet
  chosen**, so its name, location and terms are **TO CONFIRM**. The MSP is listed as a sub-processor before
  production (ACA-2739). Unofficial iMessage relays are never used: they break Apple's terms.
- **For how long:** Ours: as R4. The MSP's and Apple's: **TO CONFIRM** against the chosen MSP's terms.
- **Control in code, built today:** `modules/ai_consent/functions/security/channel-rules.ts` (`linkedSender`, `replayVerdict`);
  `modules/ai_consent/functions/security/approval-source.ts`; the list-picker approval controls of ACA-2724
  (`services/academorix/assistant/src/modules/ai_consent/functions/approvals/render.ts`; an item's identifier is the server's single-use id, as in R4).
- **Control in code, built by the issue named:** ACA-2739 (user-initiated conversations only; list pickers for
  approvals; the shared linking flow; built against the MSP's sandbox behind a flag; the MSP's request signature
  verified, **TO CONFIRM** which scheme it uses). ACA-2755, ACA-2747 as in R4.
- **Built (ACA-2739, 30 Nov 2026, behind the flag):** `services/academorix/assistant/src/modules/ai_consent/functions/channels/apple.ts` and
  `modules/ai_consent/functions/channels/apple-rule.ts`: the webhook refuses any request whose MSP signature (HMAC-SHA256 of the raw body, scheme
  **TO CONFIRM** with the chosen MSP) does not verify (unset secret = every request refused); text messages and
  list-picker replies only (an attachment is counted, never fetched), a message processed once and only while fresh;
  the sender is Apple's opaque id, matched to a live link through the shared ACA-2718 flow (Apple's `intent` and
  `group` are never read); replies go only to the conversation the person wrote in (the provider has no other send
  call: nothing proactive, no brief); approvals are the ACA-2724 list-picker controls, redeemed once as the linked
  person, Approve after a step-up; typed text never approves; the webhook secret is a `secret()` name
  (`AppleMessagesWebhookSecret`) read through `readAppSecret()`. No MSP is wired: until the owner chooses one
  (ACA-2757) only a fake provider answers (tests, previews), and the MSP is named in the sub-processor list before
  production.
- **Flag:** `ai.channels.apple`: OFF in production. Until the owner chooses the MSP, a fake provider only.
- **Residual risk:** Medium; unknown until the MSP is named.
- **TO CONFIRM:** the MSP, its data location, its retention, whether its data processing terms cover us.
- **Processing and purpose:** as R4, on Apple Messages for Business, conversations the member starts only.
- **Data categories:** Apple's opaque conversation id (no phone number; stored only as a hash); message text;
  replies from allow-listed facts. **Children's data** and **special-category data** as R4.
- **Lawful basis:** as R4: the member's per-channel consent, basis (c), inside the academy's ceiling, basis (a); a child's data basis (b); the transfer basis (d).
- **Recipients, processors and region:** Apple and the messaging service provider, not yet chosen. The processor
  register key for the channel, `appleMessagesForBusiness`, has **no row**
  (`services/platform/ai/src/modules/ai/functions/residency-rule.ts:194-218`), so the region check refuses every
  Apple turn. Only a fake provider exists. The model provider is as in R10.
- **Retention as built:** as R4: a link 90 days, deleted 30 days after it expires or is revoked; the transcript as R9.
- **Controls in code at `8f4ed9f84c`:** the MSP signature header
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/apple-rule.ts:79`) verified over the raw
  body, with a 256 KiB cap
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/apple-rule.ts:82`); the webhook handler
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/apple-rule.ts:331`); then the delivery
  gate, minors refusal, children rule, region check and counters as R4.
- **Flag defaults (development / staging / production):** `ai.channels.apple` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1852`).
- **Audit:** as R4: link, unlink, step-up, consent and erasure actions, the approval actions, one log line per turn.
- **Gaps:** **gap G1** applies. **Gap G3** applies (no processor register row; no MSP chosen).

## 11. R7. Email

People email the assistant and get answers by email (ACA-2738).

- **What is sent:** Inbound: the sender's address, subject and the message text. Quoted text from others is
  treated as untrusted. Attachments are ignored. Outbound: a reply in the brand email kit, built as in R4 (first
  names, counts, amounts, times). A write is never approved by email and an email turn is never offered a write
  (ACA-2738, CTO ruling 4, 30 Nov): approvals happen in the app only, a link in an email only opens the app, and a
  reply never approves. The turn goes to the model provider as in R4.
- **To whom:** The inbound mail provider and the outbound one, and the mailboxes between (the person's own mail
  provider, and any relay). ACA-2738 names "the existing SES path" for inbound; the reply-by-email note
  (`apps/academorix/docs/src/internal/policies/reply-by-email-privacy-note.md`) uses Resend. Which provider receives assistant mail is
  **TO CONFIRM**. Outbound: Resend (existing sub-processor). Email is not end-to-end encrypted; the text can sit
  in several mailboxes outside our control.
- **For how long:** Ours: as R4, plus: the raw mail, headers, HTML, quoted history and attachments are not kept
  by us (**proposed by Layla**: only the reply text enters the transcript, the sender's address is compared and
  dropped). The provider holds the whole inbound email until it is deleted; **condition before switch-on**, as in
  the reply-by-email note: engineering shows the provider's API deletes a received email, what the provider still
  keeps afterwards, and a daily sweep that retries failed deletes and alerts on anything older than 24 hours. The
  person's mailbox keeps it as long as the person does.
- **Control in code, built today:** `modules/ai_consent/functions/security/turn-sources.ts` (an email body is an untrusted source: that turn
  is offered no write tool); `modules/ai_consent/functions/security/exfiltration-rules.ts` (`contactDetailsIn`); `modules/ai_consent/functions/security/channel-rules.ts`
  (`linkedSender`, `replayVerdict`); `modules/ai_consent/functions/security/approval-source.ts` (typed text and a reply never approve). Email is
  strict (ACA-2738): every email turn is read-only whatever DMARC says (`READ_ONLY_CHANNELS`), no email carries
  approval controls, and the page an old ACA-2724 link opens only says to approve in the app; its press is refused
  on the server.
- **Control in code, built by the issue named:** ACA-2738 (the sender must be a linked, verified address, and
  DKIM and SPF must pass; the brand email kit; no write by email, approvals in the app only; attachments ignored).
  ACA-2755, ACA-2747 as in R4.
- **Built (ACA-2738, 30 Nov 2026, behind the flag):** `services/academorix/assistant/src/modules/ai_consent/functions/channels/email.ts` and
  `modules/ai_consent/functions/channels/email-rule.ts`. Inbound is Amazon SES (the existing SES path, `email.ses.region`): a receipt rule for the
  assistant's address publishes each email to an SNS topic, the one SES webhook verifies SNS's signature, certificate
  host and topic and hands it to the assistant; with an SNS-only rule SES stores no copy (nothing to delete at the
  provider). An email is answered only when SPF, DKIM **and DMARC** pass (DMARC is where a spoof of a linked address
  stops: it ties the passing domain to the From address) and the spam and virus scans did not fail; an unauthenticated
  email is never answered. One human sender only (no auto-replies, lists, bounces; never the assistant's own address).
  Only the person's own words reach the model: quoted replies and the signature are cut, a forward is kept,
  attachments are counted and never opened. **Email is strict (CTO ruling 4, 30 Nov):** no email turn gets a write
  tool, whatever DMARC says (every email body is untrusted); a reply email never approves; approvals happen in the
  app only, no email carries approval links, and a link already sent can only open the app (its page's press is
  refused on the server). No address is held for an approval. Replies go through
  the existing outbound provider (Resend today) in the brand email kit. Nothing logs, audits or stores an address, a
  subject or a body. The address and topic are configuration (`email.assistantInbound`, empty = off everywhere).
- **Flag:** `ai.channels.email`: OFF in production.
- **Residual risk:** Medium. Email is the easiest channel to spoof and the slowest to purge.
- **TO CONFIRM:** the inbound provider and its deletion; where a spoof of a linked address stops (DKIM and SPF are
  the control; counsel need not decide this).
- **Processing and purpose:** a linked member emails a question to the Assistant and gets a read-only answer by
  email.
- **Data categories:** the sender's address (compared with the link's hash, then dropped); the subject and the
  member's own words (quoted history and signature cut, attachments counted and never opened); replies from
  allow-listed facts. **Children's data** and **special-category data** as R4.
- **Lawful basis:** as R4; the transfer to the mail providers: basis (d).
- **Recipients, processors and region:** inbound, Amazon SES with an SNS-only receipt rule (SES's register row is in
  the UAE cell, `me-central-1`, status off: `packages/academorix/domain/src/core/platform/processors.ts:207-219`);
  outbound, Resend in the United States, live
  (`packages/academorix/domain/src/core/platform/processors.ts:191-205`). The channel's own register key,
  `assistantInboundMail`, has **no row**, so the region check refuses every email turn
  (`services/platform/ai/src/modules/ai/functions/residency-rule.ts:245-258`). The model provider is as in R10.
- **Retention as built:** as R4; nothing logs, audits or stores an address, a subject or a body.
- **Controls in code at `8f4ed9f84c`:** SPF, DKIM **and** DMARC must pass and neither the spam nor the virus scan
  may fail (`emailAuthenticated`,
  `services/academorix/assistant/src/modules/ai_consent/functions/channels/email-rule.ts:191-199`); a 400 KiB
  content cap and a 4,000-character question
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/email-rule.ts:80-83`); every email turn
  is read-only, with no write session, no press and no approval controls
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/email-rule.ts:652`,
  `services/academorix/assistant/src/modules/ai_consent/functions/security/turn-sources.ts:55`); the inbound handler
  (`services/academorix/assistant/src/modules/ai_consent/functions/channels/email-rule.ts:803`); then the delivery
  gate, minors refusal, children rule, region check and counters as R4.
- **Flag defaults (development / staging / production):** `ai.channels.email` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1851`).
- **Audit:** as R4: link, unlink, step-up, consent and erasure actions, one log line per turn; email carries no approvals.
- **Gaps:** **gap G1** applies (an address hashed without a key can be matched against a list of addresses). **Gap
  G3** applies (no register row for the inbound mail provider).

## 12. R8. The morning brief

An opt-in, proactive daily brief per person, at a time they choose, by role (ACA-2736).

- **What is sent:** Built server-side from allow-listed facts: for owners and admins, unpaid invoices, today's
  trials and sessions, absences and expiring credentials, as counts and first names only; for other roles, what
  their role covers. No sensitive detail, no free text written by others, no medical or safeguarding. A child
  appears by first name only with a current AI yes, otherwise as a count. If the brief text is composed by a
  model, the facts go to the model provider as in the in-app chat. Delivery: in-app, by email, on Telegram, and on
  WhatsApp. On WhatsApp, outside the 24-hour window it is sent only as an approved Utility template; a reply opens
  the window for follow-up. Not on Apple (R6). Stored: the person's opt-in, the channel, the time and time zone
  (`assistant_brief_schedules`), and one run row per person and day with ids, a reason word, where it went and the
  SHA-256 of that brief's opt-out token (`assistant_brief_runs`, no text).
- **To whom:** The delivery provider of the chosen channel (R4, R5, R7, or none for in-app), and the model provider
  when a model composes it. A WhatsApp template's variables are seen by Meta. **Option for the owner and counsel:**
  template variables carry counts only, and first names appear only in the follow-up inside the 24-hour window,
  which cuts what Meta sees. Counsel question 5.
- **For how long:** The brief text: in the transcript, 90 days (R9); built today it is the person's AI draft and
  inbox entry (90 days). The schedule: until the person opts out or leaves (a run that finds them gone deletes it).
  Run rows: 90 days. Usage rows (who, capability, tokens, never text): 13 months by default (`retention.ai.usageMonths`).
  Providers: as in their rows.
- **Control in code, built today:** `modules/ai_consent/functions/security/exfiltration-rules.ts` (`minimiseChildren`, `contactDetailsIn`);
  `modules/ai_consent/functions/security/safety-lines.ts`; `modules/ai_consent/functions/security/tool-output.ts`. The brief itself, ACA-2736
  (`services/academorix/assistant/src/modules/ai_consent/functions/brief/`): opt-in per person at a quarter hour they choose in their own time zone;
  by role from their own grants, each fact read as the person; counts and first names only (`briefFacts`,
  `briefChildren`); the text held with a contact detail (`briefTextProblems`) or special-category words
  (`checkDraft`); in-app always; email only through the channel gate (`channelDelivery` with `brief: true`: the
  academy's switches, the person's live, verified email link, their yes for email and for the brief, the children
  rule, residency) and only when no child is withheld; the switch is the person's `morning_brief` consent record
  (ACA-2755), and nothing runs without a current yes; the WhatsApp plan sends only the approved
  Utility template outside the window, the date as its one variable, and the reply opens the follow-up
  (`briefWhatsAppPlan`); an opt-out link on every brief (signed-in, the member's own token); one engine call
  metered in credits (`workflow.morning-brief`). It runs on the scheduled workflow runner pattern
  (`identity.memberAuthData`, purpose `ai.brief.morning`, read-only), so the open security review of member
  AuthData for scheduled jobs (the earlier addendum, risk 7 and section 10 item 5) applies to it, and the brief
  stays off until that review is done.
- **Control in code, built by the issue named:** ACA-2718 (the channel link a WhatsApp, Telegram or email brief is
  addressed through: until a member has one, choosing that channel is refused); ACA-2735 and ACA-2737 send the
  brief's WhatsApp and Telegram forms through the person's link (until then both stay closed, linked or not).
- **Flag:** `ai.morningBrief`: OFF in production.
- **Residual risk:** Medium. A message sent with no one asking is the highest-friction case for consent, and it
  puts names in front of a channel provider.
- **TO CONFIRM:** that Meta accepts a work brief as a Utility template; the time zone rule; whether the brief may
  run in an academy the person has not opened lately.
- **Processing and purpose:** once a day, at a time the member picks, a short brief of their day built from their
  own role's facts, so they start the day without opening each screen.
- **Data categories:** counts (unpaid invoices, sessions, trials, absences, expiring credentials), session names
  and times; the schedule (time and time zone) and run rows (ids, a date, a reason word, the opt-out hash).
  **Children's data:** first names of at most 8 children with a current AI "yes", the rest counted. **Special-category
  data: none** (no medical or safeguarding facts are read; the text is held if it carries a special-category word).
- **Lawful basis:** the member's own `morning_brief` consent, basis (c), inside the academy's ceiling, basis (a); a
  child's data: basis (b).
- **Recipients, processors and region:** the model provider of R10 (one call, capability
  `workflow.morning-brief`); by email, Resend in the United States. In-app needs no provider. WhatsApp and Telegram
  cannot carry a brief in this build: email is the only extra channel that can
  (`services/academorix/assistant/src/modules/ai_consent/functions/brief/rules.ts:72`).
- **Retention as built:** run rows 90 days (`services/academorix/assistant/src/modules/ai_consent/functions/brief/runner.ts:424-461`),
  purged daily at 03:56 (`services/academorix/assistant/src/infra/cron.ts:68-71`); the schedule until the member opts
  out or leaves; the brief text as the member's AI draft and inbox entry, 90 days.
- **Controls in code at `8f4ed9f84c`:** the brief is offered only with its flag on, a role with brief sections, an
  adult or staff member (an unreadable age counts as under 18), the academy's AI policy and the member's AI
  permission `briefs.scheduled` (`services/academorix/assistant/src/modules/ai_consent/functions/brief/api.ts:97-104`);
  the runner skips a minor again (`services/academorix/assistant/src/modules/ai_consent/functions/brief/runner.ts:201`);
  the model's text is checked by `checkDraft` and `briefTextProblems` before it is kept
  (`services/academorix/assistant/src/modules/ai_consent/functions/brief/runner.ts:215-229`); at most 8 children and
  counts of 50 (`services/academorix/assistant/src/modules/ai_consent/functions/brief/rules.ts:356-358`); at most 400
  output tokens and 1,200 characters
  (`services/academorix/assistant/src/modules/ai_consent/functions/brief/rules.ts:538-540`); delivery through the
  channel gate with `brief: true` (R4); the runner runs every 15 minutes
  (`services/academorix/assistant/src/infra/cron.ts:61-64`).
- **Flag defaults (development / staging / production):** `ai.morningBrief` off / off / off
  (`packages/academorix/api/src/core/flags.ts:1853`).
- **Audit:** `assistant.brief_opted_in` and `assistant.brief_changed`
  (`services/academorix/assistant/src/modules/ai_consent/functions/brief/api.ts:282-283`),
  `assistant.brief_opted_out`
  (`services/academorix/assistant/src/modules/ai_consent/functions/brief/api.ts:201-202`); the switch is also an
  append-only `morning_brief` consent record with who and when
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels.ts:776-794`).
- **Gaps:** none found in this row.

## 13. R9. Channel transcripts, links and retention (90 days)

- **What is sent:** Stored by us, in the hosting region (Doha): the **transcript** of a channel conversation (the
  person's messages, the assistant's replies, tool names, and the ids of the drafts and calls; never tool
  arguments or results, never an approval token or id); the **channel link** (channel, the sender id as a hash, the
  person, the academy, when it was verified, when it expires, whether revoked); the **per-channel consent**
  (WhatsApp, Telegram, email, Apple, morning brief: who and when, under the academy ceiling); the **STOP** state;
  message ids kept briefly for the replay check; audit ids. The athletes a turn read are kept as ids only, so a
  withdrawn AI yes can delete those messages.
- **To whom:** The person (their own transcript only). No one else in the academy, administrators included: a
  transcript is theirs. The channel providers hold their own copies (R4 to R7). No sub-processor stores ours.
- **For how long:** The transcript follows the saved conversations: **90 days** after the last message, and each
  message 90 days after it was written (`retention.ai.workingCopyDays`, default 90, bounds 7 to 90: an operator can
  only shorten it, never raise it past 90, since 8f6c23bb16). A link: **90 days** (`AI_CONNECTOR_GRANT_DAYS`), revocable,
  then the purge above. A consent record: as the consent ledger (append-only; it is the proof). Deleted at once
  with the member (`identity.account-erased`) and the academy (tenant erasure). **Not deleted by us:** the channel
  providers' copies and the person's own device and chat history. A withdrawn child AI yes deletes the messages
  that read that child before the conversation is used again.
- **Control in code, built today:** `modules/data_lifecycle/actions/thread-retention.action.ts` (daily purge, 90 days); `modules/threads/actions/threads.action.ts` and
  `modules/threads/functions/thread-turns.function.ts` (tool names only; never an approval token; `forgetWithdrawn`); `modules/data_lifecycle/listeners/member-erasure.listener.ts` and
  `modules/assistant/listeners/erasure.listener.ts` (erase with the member and the academy); `modules/assistant/services/ai-access-log.service.ts` (the family sees each AI read of a child
  by someone else); `modules/ai_consent/functions/ai-consent-rule.function.ts`; `modules/ai_consent/functions/security/channel-rules.ts` (`linkedSender`, `replayVerdict`);
  `services/platform/notifications/src/modules/notifications/services/text-suppressions.service.ts` (STOP kept as a keyed hash). ACA-2755, on the W2 branch:
  `modules/ai_consent/functions/consent-channels-rule.ts` (`channelGate`, `mayGrant`, `channelControl`, `childrenForChannel`,
  `channelTranscriptCutoff`) and `modules/ai_consent/functions/consent-channels.ts` (the switch per channel as `assistant_channel_consents`
  records, append-only, a yes only from the person's own switch; STOP and UNLINK in every channel; the links table
  `assistant_channel_links`, sender as SHA-256; erasure with the member, the leaver and the academy, OAuth grants
  included in identity). The build states where channel transcripts live: the saved-conversation tables
  (`assistant_threads` with a `channel` column, and `assistant_messages`), purged at 90 days at most even if the
  working-copy window is raised.
- **Control in code, built by the issue named:** ACA-2717 (the adapter calls the STOP rule and the delivery gate, and
  writes transcripts as threads with their channel). ACA-2718 (the linking flow on `assistant_channel_links`).
- **Flag:** none of its own; it follows the channel flags in R4 to R7 and `ai.morningBrief` (R8).
- **Residual risk:** Medium. Ours is controlled and short. The providers' copies are outside our purge.
- **TO CONFIRM:** each provider's retention (R4 to R7). The 29 Nov question, whether the 90-day purge covers the
  channel transcripts as built, is answered from the code on 2 Dec (below).
- **Processing and purpose:** we keep the member's channel conversations, their links and their channel consent, so
  the member can continue a conversation, see and revoke their links, and we can prove each consent.
- **Data categories:** the member's messages and the assistant's replies, tool names, ids of drafts and calls,
  ids of the athletes a turn read; the link (channel, hashed sender, member, academy, dates); consent records (who,
  when, the answer, the source). **Children's data:** first names in replies under the children rule, and whatever
  the member typed about a child. **Special-category data:** never written by the assistant, but a member's own
  typed words are stored as typed, so a transcript can hold what the member chose to write; the 90-day limit and
  the erasures below bound it.
- **Lawful basis:** the member's per-channel consent, basis (c), inside the academy's instruction, basis (a); the
  consent records are kept as the proof of consent.
- **Recipients, processors and region:** the member only, in the hosting region; no one else in the academy. No
  sub-processor stores our copy.
- **Retention as built:** a channel transcript is purged at 90 days at most, whatever the working-copy window
  (`channelTranscriptCutoff`,
  `services/academorix/assistant/src/modules/ai_consent/functions/consent-channels-rule.ts:425-436`), by
  `purgeOldThreads` (`services/academorix/assistant/src/modules/data_lifecycle/actions/thread-retention.action.ts:32-87`),
  daily at 03:55 (`services/academorix/assistant/src/infra/cron.ts:34-38`); an academy's AI policy can shorten it to
  as little as 7 days, never lengthen it
  (`services/academorix/assistant/src/modules/data_lifecycle/actions/thread-retention.action.ts:51-54`); the working
  copy window itself is bounded 7 to 90 (`packages/academorix/domain/src/core/platform/retention.ts:44`). Links: 90
  days, then purged 30 days later (R4). Consent records: append-only.
- **Controls in code at `8f4ed9f84c`:** member erasure on `identity.account-erased`
  (`services/academorix/assistant/src/modules/data_lifecycle/listeners/member-erasure.listener.ts:130`); a member's
  links, consent records and outside-assistant grants erased when their last role in the academy is revoked
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels.ts:839-888`); STOP and UNLINK as
  R4.
- **Flag defaults (development / staging / production):** none of its own; it follows the channel flags (R4 to R7)
  and `ai.threads`, off / on / on (`packages/academorix/api/src/core/flags.ts:1567`).
- **Audit:** `assistant.channels_erased` with counts only
  (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels.ts:866-880`); consent and link
  changes as R4.
- **Gaps:** **gap G4** (a wording nit, not a control): the header of
  `services/academorix/assistant/src/modules/data_lifecycle/actions/thread-retention.action.ts:22-24` says the
  working-copy window "may go up to 365 days for in-app threads", while `RETENTION_WINDOWS` caps it at 90. The
  code holds 90; the comment is stale.

## 13a. R10. The in-app Assistant (console and phone app), added 2 Dec

The signed-in member's own chat in the console and the phone app. Rows R1 to R9 build around it; the 25 Nov
addendum covers its switch-on and its transfers, and `dpia-ai-agent-addendum.md` its features. This row states
the same facts in the 2 Dec form so the owner signs one table for every channel.

- **What is sent:** the member's question; the results of the read tools the member may call, as the member
  (allow-listed, at most 50 rows a page, free text written by others dropped by `guardModelFacts`); answer blocks.
  Children appear by first name only with a current AI "yes", otherwise counted. Attachments only where
  `ai.attachments` is on (staging only). Email addresses, IBANs and long number runs are redacted before the model
  call; names are not.
- **To whom:** the platform's AI provider. Academorix AI requests are processed in the United States or the
  European Union, and are not used to train models. By default Amazon Bedrock in `eu-north-1` (Stockholm), and the
  Claude API (Anthropic) in the United States when the academy chooses it, for web search, or as the fallback for a
  request without athlete data. Storage stays in the hosting region.
- **For how long:** saved conversations 90 days (R9); AI drafts 90 days; usage rows (who, capability, tokens, never
  text) 13 months by default (`retention.ai.usageMonths`); at Anthropic, its standard API retention (zero data
  retention was declined on 30 Nov 2026); at Bedrock, per the AWS terms (the 25 Nov addendum, section 6).
- **Control in code, built today:** the minors rule and the region check before every chat
  (`services/academorix/assistant/src/modules/chat/actions/chat.action.ts:185-190`) and again in the agent
  (`services/academorix/assistant/src/modules/chat/services/chat-agent.service.ts:997`); `isMinorAthlete` fails
  closed on an unreadable age (`services/academorix/assistant/src/modules/ai_consent/functions/minors-rule.function.ts:6`);
  medical and safeguarding staff get no AI when those are their only roles
  (`services/academorix/assistant/src/modules/ai_consent/functions/role-rule.function.ts:10-17`); `guardModelFacts`
  (`services/academorix/assistant/src/modules/ai_consent/functions/security/tool-output.ts:133`); the children rule
  (`services/academorix/assistant/src/modules/ai_consent/functions/ai-consent-rule.function.ts:15-48`); redaction in
  the platform engine (`services/platform/ai/src/modules/ai/functions/redact.function.ts:20`, applied at
  `services/platform/ai/src/modules/ai/functions/step-call.function.ts:72` and
  `services/platform/ai/src/modules/ai/actions/api.action.ts:1049-1050`); a conversation is stored only while
  `ai.threads` is on (`services/academorix/assistant/src/modules/chat/services/chat-agent.service.ts:724-725`).
- **Control in code, built by the issue named:** none outstanding for this row; the AI policies (ACA-2744) and the
  region check (ACA-2747) are built.
- **Flag:** `ai.engine` on / on / on (`packages/academorix/api/src/core/flags.ts:1392`); `ai.agent` off / on / on
  (`packages/academorix/api/src/core/flags.ts:1525`); `ai.threads` off / on / on
  (`packages/academorix/api/src/core/flags.ts:1567`); `ai.permissions` off / on / on
  (`packages/academorix/api/src/core/flags.ts:1804`); `ai.agent.writeTools` off / on / off
  (`packages/academorix/api/src/core/flags.ts:1552`); `ai.attachments` off / on / off
  (`packages/academorix/api/src/core/flags.ts:1992`); `ai.provider.default` "bedrock" everywhere
  (`packages/academorix/api/src/core/flags.ts:1439`); `ai.bedrock.region` "eu-north-1" everywhere
  (`packages/academorix/api/src/core/flags.ts:1422`). These run in production by their code defaults; this
  addendum records them and changes none of them.
- **Residual risk:** Medium, as the 25 Nov addendum rates it: names typed in free text are not redacted, and the
  transfer basis is for counsel after launch.
- **TO CONFIRM:** each provider's retention and training terms (the 25 Nov addendum, section 6).
- **Processing and purpose:** a member asks the Assistant about their academy work and gets answers, drafts and,
  with their own press, actions.
- **Data categories:** the member's question; academy records the member may read; **children's data** as above;
  **special-category data:** never from a tool (the safety lines), but the member's own typed words reach the model
  as typed.
- **Lawful basis:** the academy's instruction, basis (a) (the academy's AI switch and accepted notice); a child's
  data: basis (b); the transfer: basis (d).
- **Recipients, processors and region:** Amazon Bedrock, `eu-north-1`; Anthropic, United States
  (`packages/academorix/domain/src/core/platform/processors.ts:111-145`).
- **Retention as built:** saved conversations as R9; usage rows by `retention.ai.usageMonths`
  (`services/platform/ai/src/modules/ai/actions/retention.action.ts:17-23`).
- **Controls in code at `8f4ed9f84c`:** as "Control in code, built today" above.
- **Flag defaults (development / staging / production):** as "Flag" above.
- **Audit:** an approved write is `assistant.tool_executed`
  (`services/academorix/assistant/src/modules/agent/functions/write-audit.function.ts:13-24`); the member's AI
  permissions `assistant.permissions_changed`
  (`services/academorix/assistant/src/modules/sidekick/actions/permissions.action.ts:258`); a family sees each AI
  read of their child by someone else
  (`services/academorix/assistant/src/modules/assistant/services/ai-access-log.service.ts`).
- **Gaps:** none found in this row.

## 13b. R11. Other AI channels in the code, added 2 Dec

The channel list in the contribution contract names seven assistant channels: `in_app`, `widget`, `mcp`,
`whatsapp`, `telegram`, `apple`, `email` (`packages/academorix/api/src/core/contributions.ts:155-172`). Rows R1,
R4 to R7 and R10 cover six. This row covers the seventh, and the two AI chats that answer without a sign-in.

- **What is sent:** the **widget**: nothing. It is a name in the contract only; the assistant service at
  `8f4ed9f84c` has no widget path (a search of `services/academorix/assistant/src` finds none). It needs its own
  row here before it carries data. The **public help chat** on the website: an anonymous visitor's question (at most
  500 characters) and the public marketing corpus; no academy, no tools, no member data. A question with a health or
  safeguarding word is answered locally with no model call. The **Help Centre Assistant**: the same, over the public
  Help Centre articles; off.
- **To whom:** the platform's AI provider, as R10. Academorix AI requests are processed in the United States or the
  European Union, and are not used to train models.
- **For how long:** nothing is stored but a metering row (counts); the per-visitor counter is keyed by a salted,
  day-scoped hash of the visitor's address, never the address. At the provider: as R10.
- **Control in code, built today:** off unless `ai.publicHelp` is on
  (`services/academorix/assistant/src/modules/help/actions/public-help.action.ts:51-56`); 10 questions an hour per
  visitor (`services/academorix/assistant/src/modules/help/functions/public-help-rule.function.ts:17`), keyed by
  `visitorKey` (`services/academorix/assistant/src/modules/help/functions/public-help-rule.function.ts:22`); questions
  of at most 500 characters
  (`services/academorix/assistant/src/modules/help/functions/public-help-rule.function.ts:14`); health and
  safeguarding words answered locally, and an answer that brings one in replaced
  (`services/academorix/assistant/src/modules/help/actions/public-help.action.ts:98-110`); redaction before the model
  (`services/platform/ai/src/modules/ai/actions/platform-generate.action.ts:188-189`); 200 credits a day for all
  visitors together (`packages/academorix/api/src/core/flags.ts:1941`).
- **Control in code, built by the issue named:** the Cloudflare Turnstile check is coded and off until its keys
  are placed (`ai.publicHelp.turnstile`); the widget builds in its own lane and adds its row here first.
- **Flag:** `ai.publicHelp` off / on / on (`packages/academorix/api/src/core/flags.ts:1932`);
  `ai.publicHelp.docs` off / off / off (`packages/academorix/api/src/core/flags.ts:1956`);
  `ai.publicHelp.turnstile` off / off / off (`packages/academorix/api/src/core/flags.ts:1967`).
- **Residual risk:** Low. No academy data is in reach; the visitor's own words reach the model, and the visitor may
  be a child (no sign-in, no age).
- **TO CONFIRM:** counsel confirms the lawful basis (legitimate interest, owner decision 2 Dec 2026, ACA-3153) after
  launch. The notice wording below is the owner's; the chat shows a shorter line today (see gap G5).
- **Processing and purpose:** answer a website visitor's question about Academorix from public pages only.
- **Data categories:** the visitor's typed question, which may contain anything they write; the visitor's address,
  used only as a salted, day-scoped hash for the counter. **Children's data:** possible (a visitor of any age),
  none sought. **Special-category data:** never answered by the model; a question carrying such a word gets a fixed
  local answer.
- **Lawful basis:** legitimate interest (answering visitors' questions about the product), owner decision 2 Dec 2026
  (ACA-3153); counsel confirms after launch. Bases (a) to (e) do not apply: the visitor is not an academy member, so
  there is no academy instruction and no per-child consent. A notice line is shown above the chat before the first
  question: "Please don't share personal details. Answered by Academorix AI, processed in the US or EU, not used to train models."
- **Recipients, processors and region:** the platform AI provider as R10 (Amazon Bedrock in `eu-north-1`, or Anthropic in the United States); no channel provider.
- **Retention as built:** as "For how long" above.
- **Controls in code at `8f4ed9f84c`:** as "Control in code, built today" above.
- **Flag defaults (development / staging / production):** as "Flag" above.
- **Audit:** none of its own (an anonymous visitor has no audit actor); the metering row holds counts.
- **Gaps:** **gap G5** (decided 2 Dec 2026: legitimate interest; the notice wording is still to be built, see
  section 16a). **Gap G6** (a wording nit): the header of
  `services/academorix/assistant/src/modules/help/actions/public-help.action.ts:27-36` says the chat is "off
  everywhere", while `ai.publicHelp` is on in staging and production by its code default. The 29 Nov draft repeated
  the same error (corrected in section 2).

## 14. Transfers and sub-processors added by this surface

Storage does not move: transcripts, links, consent, grants, audit stay in Doha. These movements are new:

> Interim EU hosting (3 Dec 2026, ACA-3137): the owner-signed interim EU hosting package (FIG-88) says the texts signed on 2 Dec need the same location change as its part 4, by its rule (name the current place and say "for now"). Academy data, these records included, is hosted with Amazon Web Services in Milan, Italy (eu-south-1), for now, while the Gulf locations (the UAE, Bahrain and Saudi Arabia) are paused due to current circumstances; it returns to the Gulf when service there resumes (legal v1.0.5). Where this text says Doha, Qatar or AWS UAE (me-central-1) as where data is stored, read that. The signed words above are kept as signed.

| Movement | Data | From to | Basis question |
| --- | --- | --- | --- |
| Outside assistant (R1) | The person's tool results | Doha to the host's region (anywhere) | User-directed disclosure, or a transfer by us: counsel question 1 |
| WhatsApp (R4) | Message text, number, replies | Doha to Meta's region, **TO CONFIRM** | Sub-processor safeguards; consent; counsel question 3 |
| Telegram (R5) | Message text, user id, replies | Doha to Telegram's region, **TO CONFIRM** | As above; counsel question 2 |
| Apple MSP (R6) | Message text, opaque id, replies | Doha to the MSP's and Apple's regions, **TO CONFIRM** | As above |
| Email (R7) | Message text, address, replies | Doha to the mail providers' regions | As above |
| Model providers (R4 to R8, R10, R11, R3 in chat) | The turn's text and facts | Doha to Ireland (Bedrock; Stockholm in the code today) or the United States (Anthropic) | As the earlier addendum, section 6 |

Where AI requests are processed, in the one sentence used everywhere: "Academorix AI requests are processed in the
United States or the European Union, and are not used to train models." The table above names the provider and the
place for each movement.

**Hosting, 2 Dec.** The code still names the hosting place as Qatar (Doha)
(`packages/academorix/domain/src/core/company-facts.ts:135-141`). The `FIG-88` plan of 1 and 2 Dec moves production
to AWS in the UAE (`me-central-1`), starting empty. When the move lands, "Doha" in this addendum reads as the
hosting region then in force; **TO CONFIRM at the cutover**, together with the data-region texts.

Providers to list in the sub-processor annex of legal v1.0.2 (ACA-2753 does the wording; not done here): Meta
(already drafted, optional and off; extend to the assistant), Telegram (new), the Apple MSP (new, named once chosen),
the inbound email provider (named once confirmed). Outside assistant hosts are not sub-processors of ours for a
guardian's own connection (counsel question 1). Notice before an addition stays 30 days (DPA section 7).

## 15. Risks, measures, residual risk

| # | Risk | Measures in the code | Residual (our view, for counsel) |
| --- | --- | --- | --- |
| 1 | A staff or guardian connection pulls more than the task needs | Allow-lists, 50-row pages, no exports, rate limits, minimised children, one academy per grant | Medium |
| 2 | A token or redirect is abused | Audience-bound tokens, no passthrough, exact redirects, PKCE S256, short lives, revoke | Low to Medium |
| 3 | A generated tool exposes special-category data | Denylist over all rows (test), field classes, opt-in per academy and role, owner switches rows on in batches | Medium (drift) |
| 4 | Someone speaks as a linked person on a channel | Signed webhooks, linked verified sender, replay window, link plus code, step-up | Medium |
| 5 | The model or injected text approves a write | Approvals only from a button, elicitation, push or in-app press; typed text never approves | Low |
| 6 | Message content sits at a provider outside Qatar | Safety lines, minimised names, no contact details, per-channel consent, academy switch | Medium to High (Telegram, Apple MSP unknown) |
| 7 | A proactive brief reaches someone who did not want it, or names a child | Opt-in per person, opt-out from any brief, STOP, AI yes per child | Medium |
| 8 | Our 90-day purge leaves provider copies | Disclosed in the notice; nothing special-category in a channel | Medium |
| 9 | The AI consent wording does not name channel providers | New wording and a re-ask, if counsel requires (question 5) | Open |
| 10 | A stored link hash is matched back to a phone number or address (gap G1) | Hash of the channel and the normalised id; the id itself never stored; the hint shows the last four characters only | Medium until G1 is fixed with a keyed hash, then Low |
| 11 | An anonymous visitor's question reaches a model; the basis is legitimate interest (owner decision 2 Dec 2026, gap G5 decided) | Public corpus only, no academy data, redaction, health and safeguarding words answered locally, per-visitor and daily caps, nothing stored, a notice above the chat before the first question | Low; counsel confirms the basis after launch |

**Overall residual risk, our view for counsel to confirm:** Medium. It falls to Low once the channel providers'
terms and locations, the transfer basis, and the consent wording are on file.

## 16. Actions before the surface is switched on

**Must be true first:**

1. The gates the flag notes in the code name (section 2): Oryx live, legal v1.0.2 in force, the role-gate fixes.
2. Layla has ticked every row of the control status table (section 4) against the merged code.
3. Meta, Telegram, the Apple MSP and the inbound email provider: location, retention and data processing terms are
   on file in writing (ACA-1088 reads the published pages). Until then the region check keeps each channel
   refused (gaps G2 and G3), whatever its flag says.
4. The owner has signed section 18. Counsel answers section 17 after launch (phase 2); per the 2 Dec decision,
   counsel's answers no longer hold the switch-on.
5. The two role-gate fixes are shipped, so the roles a tool set names mean what they say.
6. Gap G1 is fixed before any chat channel (R4 to R7) is turned on for production.

## 16a. Gaps found on 2 Dec 2026, for Triage

Each gap was found by reading the code at `8f4ed9f84c`. None is fixed in this change except the two wording nits,
G4 and G6, whose comments are corrected in a follow-up commit on the same branch (ACA-3153), and G5, which the owner
decided on 2 Dec 2026. The rest go to Triage, and only the CTO promotes one.

| # | Row | Gap | Kind | Why it matters |
| --- | --- | --- | --- | --- |
| G1 | R4 to R7, R9 | `senderHash` stores a channel link's sender as plain SHA-256 over the channel and the id (`services/academorix/assistant/src/modules/ai_consent/functions/consent-channels-rule.ts:393-397`), not as a keyed hash (the 29 Nov note in R4 asked for the `PhoneHashKey` keyed hash). | Privacy (personal data of adults: phone numbers, addresses) | A phone number space is small enough to enumerate, so a stored hash can be matched back to the number. Must be fixed before a chat channel is turned on for production; the channels are off and refused today, so nothing is exposed now. |
| G2 | R4 | Meta's place for the WhatsApp Cloud API is `unconfirmed` on the processor register (`packages/academorix/domain/src/core/platform/processors.ts:252-265`). | Launch item; fails closed | The region check refuses every WhatsApp turn until the place is confirmed (ACA-1088). |
| G3 | R5, R6, R7 | Telegram, the Apple messaging service provider and the assistant's inbound mail provider have no row on the processor register (`services/platform/ai/src/modules/ai/functions/residency-rule.ts:194-218` names the keys). | Launch item; fails closed | The region check refuses every turn on those channels until each provider is added with its place. |
| G4 | R9 | The header of `services/academorix/assistant/src/modules/data_lifecycle/actions/thread-retention.action.ts:22-24` says the working-copy window may go up to 365 days; `RETENTION_WINDOWS` caps it at 90. | Wording nit | The code is right; a reader of the comment could think in-app conversations may be kept a year. Comment corrected (ACA-3153). |
| G5 | R11 | No lawful basis was recorded for the anonymous public help chat, which is on in staging and production. **Decided 2 Dec 2026 (ACA-3153).** | Privacy (documentation); decided | Owner decision, 2 Dec 2026: **legitimate interest** (answering visitors' questions about the product); counsel confirms after launch. A notice line is shown above the chat before the first question: "Please don't share personal details. Answered by Academorix AI, processed in the US or EU, not used to train models." The chat's note in the code today is the shorter "Don't share personal details. For anything about a child, contact the academy." (`apps/academorix/landing/src/constants/marketing/content/docs/site.constant.ts:591`); changing it to the owner's wording is a code follow-up, not made here. |
| G6 | R11 | The header of `services/academorix/assistant/src/modules/help/actions/public-help.action.ts:27-36` says the public help chat is off everywhere; its flag is on in staging and production. | Wording nit | Repeated by the 29 Nov draft of this addendum; corrected here. Comment corrected (ACA-3153). |

**Promotion view (for the CTO).** G1 touches personal data but no child data and no consent, and nothing is
exposed while the channels are off and refused, so it does not meet the promotion rule today; it becomes a blocker
for turning any chat channel on for production. G5 was a documentation gap on a running surface that may receive a
child's words; the owner chose the basis on 2 Dec 2026 (legitimate interest, ACA-3153), so it needs no promotion.

**Within 30 days of signing:**

- The privacy policy, the DPA Annex C, the public sub-processor page and the AI notice say what R4 to R8 send, to
  whom, and for how long (ACA-2753 and the ACA-1444 pack).
- The AI consent text for guardians names channel delivery, if counsel requires it.
- The store privacy labels are updated for the channels.
- `apps/academorix/docs/src/internal/policies/sub-processors.md` and `apps/academorix/docs/src/internal/policies/processor-register.md` gain the new providers.

## 17. Questions for counsel

Asked after launch (phase 2), per the owner's 2 Dec decision. The answers can change a row; they do not hold the
switch-on.

1. When a person connects their own outside assistant, is that a transfer by Figentra or a disclosure the person
   directs? For a guardian? For staff, where the academy is the controller and the academy switch is the
   instruction? (This is owner step ACA-2762.)
2. Is Telegram our sub-processor, or a channel the person chooses and directs? What if Telegram offers no data
   processing agreement for the Bot API? May the channel stay off for an academy that wants no unsigned processor?
3. What transfer basis covers message content and the sender's number leaving Qatar through Meta (and the Apple
   MSP and the mail providers), for a UAE or a KSA academy? Is a transfer risk assessment needed for a KSA academy?
4. Is a number held as a keyed hash pseudonymous enough to keep for a link's 90 days, and is the STOP list's
   longer life acceptable? (The link hash is not keyed today: gap G1.)
5. May a child's first name appear in a channel message or a template variable, given the guardian's AI yes? Does
   the guardian's consent text (it names Anthropic and Amazon Bedrock only) cover delivery through Meta, Telegram,
   Apple and email, or must it be re-asked?
6. Are channel transcripts kept 90 days correct, given the setting's bounds of 7 to 90 days? Is the person's own
   copy at the provider an acceptable limit on erasure if the notice says so?
7. Is a work morning brief a Utility message under Meta's rules and the proactive-message rules that apply in the
   Gulf, or does it need opt-in wording of its own?
8. Is a per-academy opt-in, by role, with the owner switching rows on in batches after a privacy review, a
   sufficient basis for generated tools?
9. Are staff data subjects when a tool returns another staff member's display name or a credential's status? What
   notice do they get?
10. Does the academy's accepted AI notice (version `2026-11-23.1`) cover the new surfaces, or is a new version, and
    with it a re-ask under decision D3, needed? (ACA-2753 drafts the wording.)
11. Does legitimate interest, the owner's 2 Dec 2026 choice, hold for the anonymous public help chat (R11, gap G5),
    given that a visitor may be a child and sees only the notice line above the chat? (Counsel confirms after launch.)

## 18. Sign-off

Signed by the owner on 2 Dec 2026 (FIG-88). The other rows are filled by the people named. The owner signs before launch (2 Dec decision);
counsel's review follows after launch (phase 2) and is recorded in its row then. Both happen outside the build
workflow.

| Role | Name | Result (approved / approved with changes / not approved) | Changes required | Date | Signature |
| --- | --- | --- | --- | --- | --- |
| Privacy (Layla), facts checked | | | | | |
| Owner (signs before launch) | | Approved | | 2 Dec 2026 | Signed by the owner, 2 Dec 2026 (FIG-88). |
| Outside counsel (after launch, phase 2) | | | | | |
| DPO (FIG-84) | | | | | |

Follow-ups counsel requires (a different channel provider, a consent re-ask, a shorter retention, other):

| # | Change | Owner decision | Linear row |
| --- | --- | --- | --- |
| 1 | | | |
| 2 | | | |
