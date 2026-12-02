# DPIA addendum: the Academorix AI surface (ACA-2752)

**Draft for counsel review. Not legal advice. Not signed. Not sent or published.**

| | |
| --- | --- |
| Who reviews | 1. Layla (privacy) checks the facts and the control status (section 4). 2. Outside counsel reviews the law (section 17). 3. The DPO (FIG-84), once named, signs section 18. 4. The owner signs last. |
| What we need back | Section 17 answered, question by question. A result for section 18: approved, approved with changes (listed), or not approved (with the reason). Any change counsel requires, such as a different channel provider, a consent re-ask or a shorter retention, written as a follow-up for the owner. |
| By when | TO SET |
| Gate | This is one of the privacy gates for switching the AI surface on in production (with ACA-2753 and ACA-2754). Nothing here switches anything on. |

Drafted 29 Nov 2026 in the role of Layla (Privacy, an AI role of the Figentra team) for the AI day-1 build
(parent ACA-2713). Facts come from the code on branch `feat/ai-day1-w0-threat-model-2026-11-29` (train tip
`ca2f8670be`, with the ACA-2754 threat model on top) and from the Linear records named in each line. Where a fact
is unknown, the text says **TO CONFIRM**. Where the law decides, the text says **for counsel**.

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

**Production stays off.** Every flag in this addendum is OFF in production and out of every all-on list:
`ai.oauth`, `ai.connectors.staff`, `ai.tools.generated`, `ai.mcp.server`, `ai.mcp.apps`, `ai.channels.whatsapp`,
`ai.channels.telegram`, `ai.channels.email`, `ai.channels.apple`, `ai.morningBrief`, `ai.policies`, and
`ai.publicHelp` (existing, stays off). Staging may turn them on for the demo academy only. Production switch-on
waits for four gates: Oryx live, legal v1.0.2 in force (ACA-2623), the two role-gate fixes, and the privacy
sign-off (this addendum, ACA-2753, ACA-2754).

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
| **Limits.** At most 50 rows a page; 60 calls a minute and 2,000 a day per grant or link, as policy defaults the academy can tighten and never loosen. Rule built; the counting is ACA-2746. | `modules/ai_consent/functions/security/exfiltration-rules.ts` (`rateVerdict`, `effectiveRateLimits`) |
| **One region check.** Each channel and tool call asks the academy's data region through one pure function; an unknown region is refused; channel providers are recorded per academy; the admin page shows where AI data goes. Not built: ACA-2747. | ACA-2747 |
| **Attack tests.** A red-team corpus (injections in English, Arabic and Russian, redirect and audience attacks, tenant arguments, self-approval, forged signatures, replays, spoofed senders, forbidden rows) runs in CI. | `__tests__/security/red-team.test.ts`, `modules/ai_consent/functions/security/red-team-corpus.ts`, `modules/assistant/evals/cases/red-team.json` |

## 4. How to read a row, and what is built

Each row below has the same lines:

- **What is sent:** the data, and its limits.
- **To whom:** each party that receives it, and where.
- **For how long:** at us, and at each party.
- **Control in code, built today:** controls that exist in the tree now, with their file.
- **Control in code, built by the issue named:** controls that the build must deliver. They are not in the tree
  yet. The wave plan builds them after this draft. Where the text proposes a limit (a lifetime, a field), it is
  **proposed by Layla for the build and counsel to confirm**, not a fact about code.
- **Flag:** the switch and its production state.
- **Residual risk:** our view, for counsel to confirm.
- **TO CONFIRM:** open facts.

**Control status.** At the time of this draft the W0 controls are built (the safety-line denylist, `guardModelFacts`,
the approval-source rule, the deputy rules, the channel rules, the limits rules, the red-team corpus). Every
channel, the OAuth server, grants v2, the MCP module, the manifest, the brief and the channel consent are not
built. Before the owner signs, Layla re-reads each "built by the issue named" line against the merged code and
ticks it in this table. **A row is not ready for sign-off while any line in it is unbuilt.**

| Row | Built today | Built by | Checked by Layla against the merged code |
| --- | --- | --- | --- |
| R1 | Guardian grants, hashed tokens, 90 days, revoke, audit; billing MCP tools | ACA-2716, ACA-2725, ACA-2726, ACA-2723, ACA-2746 | not yet |
| R2 | The deputy rules (audience, redirects, passthrough) | ACA-2714, ACA-2715 | not yet |
| R3 | The denylist over every row; the closed tool list | ACA-2719, ACA-2721, ACA-2722 | not yet |
| R4 | The channel rules (signature, linked sender, replay); STOP list; hashed numbers; approval controls (ACA-2724) | ACA-2717, ACA-2718, ACA-2733, ACA-2734, ACA-2735 | not yet |
| R5 | The secret-token check rule | ACA-2737 | not yet |
| R6 | The channel rules | ACA-2739 | not yet |
| R7 | The untrusted-source rule; the contact-details rule | ACA-2738 | not yet |
| R8 | The minimising rule; the scheduled workflow pattern | ACA-2736 | not yet |
| R9 | 90-day thread retention; member and academy erasure of saved conversations; the channel consent records, STOP and unlink, the 90-day channel transcript cap and link erasure (ACA-2755, W2 branch) | ACA-2717, ACA-2718 | not yet |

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
- **TO CONFIRM:** the token lifetimes and the client-record retention once ACA-2714 is built.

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
- **TO CONFIRM:** that the 90-day purge covers the channel transcripts as built; each provider's retention
  (R4 to R7).

## 14. Transfers and sub-processors added by this surface

Storage does not move: transcripts, links, consent, grants, audit stay in Doha. These movements are new:

| Movement | Data | From to | Basis question |
| --- | --- | --- | --- |
| Outside assistant (R1) | The person's tool results | Doha to the host's region (anywhere) | User-directed disclosure, or a transfer by us: counsel question 1 |
| WhatsApp (R4) | Message text, number, replies | Doha to Meta's region, **TO CONFIRM** | Sub-processor safeguards; consent; counsel question 3 |
| Telegram (R5) | Message text, user id, replies | Doha to Telegram's region, **TO CONFIRM** | As above; counsel question 2 |
| Apple MSP (R6) | Message text, opaque id, replies | Doha to the MSP's and Apple's regions, **TO CONFIRM** | As above |
| Email (R7) | Message text, address, replies | Doha to the mail providers' regions | As above |
| Model providers (R4 to R8, R3 in chat) | The turn's text and facts | Doha to Ireland (Bedrock; Stockholm in the code today) or the United States (Anthropic) | As the earlier addendum, section 6 |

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

**Overall residual risk, our view for counsel to confirm:** Medium. It falls to Low once the channel providers'
terms and locations, the transfer basis, and the consent wording are on file.

## 16. Actions before the surface is switched on

**Must be true first:**

1. The four production gates in section 2.
2. Layla has ticked every row of the control status table (section 4) against the merged code.
3. Meta, Telegram, the Apple MSP and the inbound email provider: location, retention and data processing terms are
   on file in writing (ACA-1088 reads the published pages).
4. Counsel has answered section 17.
5. The two role-gate fixes are shipped, so the roles a tool set names mean what they say.

**Within 30 days of signing:**

- The privacy policy, the DPA Annex C, the public sub-processor page and the AI notice say what R4 to R8 send, to
  whom, and for how long (ACA-2753 and the ACA-1444 pack).
- The AI consent text for guardians names channel delivery, if counsel requires it.
- The store privacy labels are updated for the channels.
- `apps/academorix/docs/src/internal/policies/sub-processors.md` and `apps/academorix/docs/src/internal/policies/processor-register.md` gain the new providers.

## 17. Questions for counsel

1. When a person connects their own outside assistant, is that a transfer by Figentra or a disclosure the person
   directs? For a guardian? For staff, where the academy is the controller and the academy switch is the
   instruction? (This is owner step ACA-2762.)
2. Is Telegram our sub-processor, or a channel the person chooses and directs? What if Telegram offers no data
   processing agreement for the Bot API? May the channel stay off for an academy that wants no unsigned processor?
3. What transfer basis covers message content and the sender's number leaving Qatar through Meta (and the Apple
   MSP and the mail providers), for a UAE or a KSA academy? Is a transfer risk assessment needed for a KSA academy?
4. Is a number held as a keyed hash pseudonymous enough to keep for a link's 90 days, and is the STOP list's
   longer life acceptable?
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

## 18. Sign-off

Not signed. This addendum is a draft. No agent fills this table. Counsel's review and the owner's signature happen
outside the build workflow.

| Role | Name | Result (approved / approved with changes / not approved) | Changes required | Date | Signature |
| --- | --- | --- | --- | --- | --- |
| Privacy (Layla), facts checked | | | | | |
| Outside counsel | | | | | |
| DPO (FIG-84) | | | | | |
| Owner | | | | | |

Follow-ups counsel requires (a different channel provider, a consent re-ask, a shorter retention, other):

| # | Change | Owner decision | Linear row |
| --- | --- | --- | --- |
| 1 | | | |
| 2 | | | |
