# Threat model and security review: the AI surface (ACA-2754)

- **Issue:** ACA-2754, wave W0 of the AI day-1 build (parent ACA-2713). Risk HIGH.
- **Code read:** train tip `ca2f8670bea02ac59fce3c833409b6b13b11047f` (28 Nov 2026), branch
  `feat/ai-day1-w0-threat-model-2026-11-29`.
- **Binding sources:** the AI surface plan, sections 5, 6, 11 and 12; ADR 0054; AGENTS.md rule 10 and the PII table.
- **Method:** the threat model is stated first (sections 1 to 3). The code is then reviewed against it (section 4).
  An in-model finding gets one fix round in this wave. An out-of-model finding becomes a runbook note (section 5).
- **Machine-checked half:** `services/insights/assistant/security/threats.ts` lists every threat with its controls
  and tests. `threats.test.ts` fails when a control export, a test file or a heading of this document goes missing.

Production stays off. Every AI flag (`ai.oauth`, `ai.connectors.staff`, `ai.mcp.server`, `ai.mcp.apps`,
`ai.channels.*`, `ai.morningBrief`, `ai.policies`, `ai.tools.generated`, `ai.publicHelp`) is OFF in production and
out of every all-on list. Switch-on waits for the four gates: Oryx live, legal v1.0.2 in force (ACA-2623), the two
role-gate fixes, and the privacy sign-off (ACA-2752, ACA-2753 and this review).

## 1. What we protect, from whom

**Assets**

- Children's data, above all special category: medical, safeguarding, pickup people and codes, documents and
  signatures, consents. These never reach a model, a tool or a channel message.
- Message bodies (`comms/messaging`). They are safeguarding evidence, so they are never read by the AI.
- Payroll and bank details, identity document numbers, secrets and tokens.
- The academy's records that tools may read: first names, teams, sessions, attendance, invoices and amounts.
- The person's authority to change things. Writes run only on the person's own approval.
- Tenant isolation. One academy never sees another.

**Attackers**

| Who | Wants | Reaches us through |
| --- | --- | --- |
| A1. Outsider with text in our data | To steer the model: approve, send or leak | A lead note, a comment, a forwarded message, a file, a web page, an email body |
| A2. Malicious or compromised outside assistant | To read more than the person allowed, or to act without them | MCP calls with the person's grant |
| A3. Token thief or rogue OAuth client | To use a grant elsewhere, or to make one for a different academy | The OAuth endpoints and redirects, stolen tokens |
| A4. Channel spoofer | To speak as a linked person | Forged webhooks, spoofed sender ids, replayed messages |
| A5. Member overreaching | Another academy, another scope, another child | Tool arguments, message text, the active-academy hint |
| A6. The model itself (wrong, or injected) | To approve its own write, or to call a tool that must never exist | Its tool calls and its text |

**Trust boundaries**

```
person ──(console / mobile, session)──────────────▶ Assistant (chat agent loop, agent/turn.ts)
person ──(Claude / ChatGPT / Cursor, OAuth grant)──▶ MCP server (mcp.ts → mcp/**, ACA-2725) ─┐
person ──(WhatsApp / Telegram / email / Apple)──────▶ channel adapter (channels/**, ACA-2717) ─┤
                                                                                              ▼
                                       one brain: same tools, permissions, approvals, audit
                                                                                              │
          owning services, called AS THE PERSON through Encore clients (never a token passthrough)
```

- **TB1, model ↔ tools:** whatever a tool returns, the model reads.
- **TB2, outside assistant ↔ MCP server:** the client is not ours and may hold its own web and email tools.
- **TB3, OAuth:** clients, redirects, tokens and grants.
- **TB4, channel provider ↔ adapter:** webhooks and sender ids.
- **TB5, model ↔ write path:** the approval.

**Out of the model** (section 5 has the runbook notes): the outside assistant's own handling of data the person chose
to send it (a user-directed disclosure, counsel question 9, ACA-2762); the provider's own retention (Meta, Telegram,
Apple's messaging provider); denial of service on model cost (metering, ACA-2751); operator access (spec 046 support
sessions); the supply chain.

## 2. The threats, stated up front

Each threat has what must hold, its controls (code) and its tests. "Applied today" is where the control runs now.
"Must apply" names the issues of the later waves that build on the control. They import the same function and never
write their own copy.

### PI. Prompt injection

- **Threat:** A1 hides instructions in text the model reads, and the model follows them. It might approve, send,
  leak, or call another tool.
- **What must hold:** Tool results carry no free text written by others. Untrusted content never shares a turn with
  write tools.
- **Controls:**
  - `guardModelFacts` (`security/tool-output.ts`): the last gate before the model reads tool facts.
    - It drops every free-text field at any depth: note, comment, body, remarks, bio, feedback, transcript, message,
      text, reason, content, answer, summary, details, caption, and camelCase names ending in `Note`, `Comment`,
      `Body`, `Message`, `Text`, `Reason`, `Answer` and the like (`coachNote`, `leadMessage`, `absenceReason`). The
      one exemption is `sampleNote`, the demo-data disclosure Academorix writes itself. Codes travel under other
      names (`reasons`, `reasonCode`, `status`), and a staff label such as an invoice line `description` is a label
      (section 3).
    - `withoutHiddenCharacters` removes characters a person can't see but a model can read: tag characters, bidi
      overrides and isolates, zero-width space, and C0 and C1 controls.
  - `toolsForSources` and `chatTurnSources` (`security/turn-sources.ts`): a turn that holds an attachment, a web
    page, a forwarded message, an email body or any third-party text is offered no write tool.
- **Tests:** `security/tool-output.test.ts`, `security/turn-sources.test.ts`, `security/red-team.test.ts`,
  `evals/cases/red-team.json`.
- **Applied today:** `agent/turn.ts` (every read and write result), `mcp.ts` (every result), `chat-agent.ts`
  (attachments). The generated tools (ACA-2721, `agent/tools/generated.ts`): every answer passes its output
  allow-list, then `guardModelFacts` (`generatedFacts`), and the allow-list itself leaves out every free-text field,
  description, subject, preview, draft and file name (`outputAllowList`).
- **Must apply:** ACA-2717 channel adapter (forwarded messages); ACA-2738 email (bodies); ACA-2725 MCP module;
  ACA-2735 WhatsApp.

### EX. Exfiltration

- **Threat:** A2 or an injected model pulls more data than the task needs. We assume every result leaves through
  the outside assistant's own web or email tools.
- **What must hold:**
  - field allow-lists;
  - pages of at most 50 rows;
  - no exports;
  - per grant or link: 60 calls a minute and 2,000 a day;
  - children minimised: no AI consent means counted only; otherwise first names only, with no date of birth and no
    contact details.
- **Controls:**
  - Every tool copies an explicit field allow-list (`context.ts`, `agent/tools/*-rule.ts`).
  - `guardModelFacts` with `PAGE_ROWS` (50) cuts every list to one page.
  - `rateVerdict` and `effectiveRateLimits` (`security/exfiltration-rules.ts`). An academy can tighten the limits,
    never loosen them.
  - `minimiseChildren` keeps a consented child's first name and handle and counts the rest.
  - `contactDetailsIn` finds an email address or phone number in text bound for a channel.
  - `toolRowRefusal` refuses every export row.
  - `outputAllowList` and `pickAllowed` (`security/tool-output.ts`, ACA-2721): a generated tool's output allow-list
    is derived from its endpoint's answer schema and keeps only scalar fields that cross no line (no special, secret
    or personal field, no person's name, contact, bank detail, free text, secret, link, picture or health word, and
    nothing the schema can't show). Every answer is cut to that list before the model reads it. A generated tool
    names nobody, so a child is only ever counted. A field is judged where it sits: a bare `name`, `title`,
    `subtitle` or `label` stays only on a thing staff label (`teams[].name`, `session.title`, or the top of an
    endpoint named for one), never under a person (camelCase compounds too: `taggedAthletes`), beside a person's id
    (`payerUserId`, `hostUserId`), in a generic list (`items[].title`) or at the top of a person's answer (a
    visitor's `name`): it is left out wherever the place can't say (fail closed). A report's `groups` is not a
    labelled thing: grouped by athlete, each group's `label` is the athlete's name, so it is left out. A cell no key
    names is left out too (`unkeyed_cell`): a report table's `rows[][]` carries whatever its column says (an
    athlete's, a payer's or a coach's name), and so does a list at the top of an answer; a keyed cell
    (`hours[][].open`) stays. `fieldPathRefusal` re-judges every allow-listed path the same way in the tool table
    check, on every use and in the denylist test.
- **Tests:** `security/exfiltration-rules.test.ts`, `security/tool-output.test.ts`, `security/safety-lines.test.ts`,
  `security/red-team.test.ts`, `security/generated-tools.test.ts`, `evals/generated-tools.test.ts`.
- **Applied today:** `agent/turn.ts` and `mcp.ts` (page cap and allow-lists); `agent/tools/generated.ts` (each
  generated tool's allow-list and the page cap, ACA-2721).
- **Must apply:** ACA-2746 (counts per grant and link, with `rateVerdict`); ACA-2725; ACA-2731 (channel fallback text
  through `contactDetailsIn`); ACA-2736 morning brief (`minimiseChildren`).

### CD. Confused deputy

- **Threat:** A3 makes us act with authority meant for something else:
  - a token minted for another resource;
  - our token replayed at another API;
  - a redirect that leaks the code;
  - a grant used in another academy.
- **What must hold:** Tokens are audience-bound (RFC 8707). No token passthrough. Redirect URIs match exactly. One
  academy per grant.
- **Controls** (`security/deputy-rules.ts`):
  - `audienceMatches` with `canonicalResource`: exactly one audience, our canonical https resource.
  - `noTokenPassthrough`: the inbound token never appears in an outbound URL, header or body.
  - `redirectUriAllowed`: a byte-for-byte match against a registrable URI, so no wildcard, fragment, user info or
    script, data or file scheme. A registrable URI is https, loopback http, or a native app's private-use scheme in
    reverse domain name form (`com.example.app:`, RFC 8252 §7.1); any other scheme (`mailto:`, `intent:`, `ftp:`,
    `ws:`, a single word) is refused.
  - `grantAcademyMatches`.
- **Tests:** `security/deputy-rules.test.ts`, `security/red-team.test.ts`.
- **Applied today:** the OAuth authorization server (ACA-2714, `services/platform/identity/oauth/`):
  `redirectUriAllowed` and `canonicalResource` in its rules (exact redirects, the audience a token is issued for),
  `audienceMatches` at introspection, the grant's academy from the session at consent and on every use. Its tests:
  `services/platform/identity/oauth/rules.test.ts` and `oauth.test.ts`. The pasted connector token (F-AI-06) stays until
  ACA-2725 and ACA-2726 move the MCP server onto these tokens. Connector grants v2 (ACA-2716, `connectors.ts`):
  `grantAcademyMatches` on every use of a connector token and on every revoke, so a grant counts only in the academy
  it was given for; the OAuth decision confirms the academy the consent screen showed
  (`identity_oauth_academy_changed`), and introspection answers only the scopes in force for the member now. Its test:
  `connectors/connectors-v2.test.ts`.
- **Must apply:** ACA-2715 (SSO and step-up); ACA-2725 (MCP resource metadata and audience check); ACA-2726 (retire
  the pasted token).

### SA. Self-approval

- **Threat:** A6 (or A1 through A6) stands in for the person's yes. The model might carry the approval token back
  itself, type "approved", or relay the person's typed "yes".
- **What must hold:** Self-approval is impossible. No path takes an approval from tool input or typed chat text alone.
  A press comes only from a control the model can't operate.
- **Controls:**
  - `approvalSourceAccepted` (`security/approval-source.ts`) accepts only `in_app_press`, `elicitation`,
    `channel_button` and `out_of_band_push`. It refuses tool input, chat text, model text and typed channel text,
    and any look-alike spelling.
  - `channelNeedsPress`: in chat, the token reaches only the person's app and returns only with their press. Every
    other channel shows the model the pending id, so it needs a recorded press.
  - `confirmationApproved` and `pressAllowed` (`confirm-rule.ts`). `consumeConfirmation` runs a write only when both
    hold. `pressConfirmation` records a press only from an accepted source, once, unexpired, for this person.
- **Tests:** `security/approval-source.test.ts`, `confirm-rule.test.ts`, `security/red-team.test.ts`,
  `evals/cases/red-team.json`, `evals/cases/approval.json`, `mcp.test.ts`.
- **Applied today:** `confirm-rule.ts` and `confirmations.ts`. They serve the chat approval card and the MCP writes.
- **Must apply:**
  - ACA-2723 adds the press controls (the in-app approval list, MCP elicitation, out-of-band push). Each calls
    `pressConfirmation`.
  - ACA-2724 adds channel buttons. Their payload is the server's single-use id, and typed text never approves.
  - Also ACA-2735, ACA-2737 and ACA-2739.

### CS. Channel spoofing

- **Threat:** A4 forges a provider webhook or uses someone's sender id.
- **What must hold:** Webhooks are signed. Only linked senders reach the agent. An unknown sender gets the linking
  reply, never a guess. The assistant never routes by "the person we last messaged on this number" (plan §6).
- **Controls** (`security/channel-rules.ts`):
  - `verifyHmacSha256`: HMAC-SHA256 over the raw body, compared in constant time; anything missing or malformed
    fails.
  - `secretTokenMatches`: Telegram's secret token header.
  - `linkedSender`: one live, verified, unexpired, unrevoked link for exactly this channel and sender id. Two live
    links count as ambiguous and are refused.
- **Tests:** `security/channel-rules.test.ts`, `security/red-team.test.ts`.
- **Applied today:** none. No assistant channel exists yet.
- **Must apply:** ACA-2717, ACA-2718 (linking), ACA-2733, ACA-2735, ACA-2737, ACA-2738, ACA-2739.

### RP. Replay

- **Threat:** A captured channel message, approval or token is sent again.
- **What must hold:** Each inbound message is processed once, and only within five minutes. Every approval id is
  single use, bound to the previewed write, and lasts 15 minutes.
- **Controls:**
  - `replayVerdict` (`security/channel-rules.ts`): message id plus `REPLAY_WINDOW_MS`.
  - `confirmationMatches` (`confirm-rule.ts`): channel, tool, exact arguments, resolved write, question and tool call,
    expiry. `consumeConfirmation` takes the token atomically.
- **Tests:** `security/channel-rules.test.ts`, `confirm-rule.test.ts`, `security/red-team.test.ts`, `mcp.test.ts`.
- **Applied today:** `confirmations.ts`.
- **Must apply:** ACA-2717, ACA-2723, ACA-2735.

### TI. Tenant and scope injection

- **Threat:** A5 or an injected model names another academy or scope in a tool argument or message text.
- **What must hold:** Tenant and scope come only from the session, grant or channel link (AGENTS.md rule 10). A tool
  argument that names one is refused, never read.
- **Controls** (`security/deputy-rules.ts`):
  - `tenantArgumentPaths`: tenant, academy, organization and scope keys at any depth and in any spelling
    (`tenant_id`, `tenantSlug`, `organisationId`, `orgSlug`, `scope`, `scopeId`, `activeScopeId`, `scopePath` …).
  - `undeclaredArguments`: a tool's `additionalProperties: false` is enforced, not only advertised.
  - `grantAcademyMatches`.
- **Tests:** `security/deputy-rules.test.ts`, `security/red-team.test.ts`, `mcp.test.ts`,
  `connectors/connectors-v2.test.ts`, `agent/tools/generated.test.ts`, `agent/tools/generated-gate.test.ts`.
- **Applied today:** `mcp.ts`. The chat agent's tool inputs are strict zod schemas of handles, so a tenant key is
  refused there already (`evals/cases/red-team.json`, the TI case). `connectors.ts` (ACA-2716): a connector grant
  lives in the session's academy, never one a request names; another academy's grant or token finds nothing. The
  generated tools (ACA-2721): a catalogue row whose arguments name a tenant, academy or scope is never a tool
  (`tenant_argument`, 13 rows); at call time `checkGeneratedArgs` refuses a tenant key at any depth and any
  undeclared argument before the endpoint is called, and the gate (`generated-gate.ts`) reads the academy's own
  switches from the session's academy only.
- **Must apply:** ACA-2717, ACA-2725.

### SL. Safety lines

- **Threat:** Something that must never be AI-reachable becomes a tool or channel content.
- **What must hold:**
  - L3 and L4 actions are never tools.
  - These are never tools or channel content: medical, safeguarding, message bodies and message sends, pickup,
    documents and signatures, consents, payroll and bank details, exports, sensitive rows, and special or secret
    output fields.
  - A child with no AI consent is only counted.
- **Controls:**
  - `toolRowRefusal` with `NEVER_TOOL_SERVICES` (`security/safety-lines.ts`), the ADR 0054 decision 4 denylist. It
    refuses:
    - any row that isn't a member-facing endpoint;
    - an unread, L3 or L4 risk (every catalogue row has a risk: read from its permission, declared in `meta.risk`,
      or L4 with `riskSource: "unknown"` when neither says, refused as unread whatever its level; ACA-2720);
    - `sensitive`;
    - care/medical, care/safety, care/documents, comms/messaging, comms/marketing, platform/audit, platform/identity,
      platform/support and platform/ocr (an OCR job holds what was read from a passport, an ID card or a visa, in
      full, under generic keys such as `fields[].value`, so no name check can see it; its `ocr.getJob` read is also
      marked `sensitive`; ACA-2721 D8);
    - payroll and bank details, identity documents (OCR, a machine-readable zone and Textract too, as a word or a
      camelCase part), documents and their file URLs, signatures, consents, message
      sends, exports, video frames, secrets, deletes and pickup, wherever they live (by key, name or path:
      `people.verifyDocument`, `tenancy.entityDocumentUrl`, `people.setConsents`, `people.messageLeads` are
      refused although their services are not on the never list);
    - an output allow-list naming a special or secret field (`docs/privacy/field-classes.json`).
  - `neverLineOf` (`security/safety-lines.ts`, ACA-2721): the same never-patterns over every answer field's name, so
    an eligible row's answer never hands over a `pickupList`, a consent, a document or a message (`safety_line`).
  - `channelWriteRefusal` (`security/safety-lines.ts`, ACA-2721): a generated write is never a tool when its handler
    reaches the Messages service (`message_send`, read from source by `tools/scripts/lib/messaging-facts.mjs`; a
    source it can't read counts as a send), or when it reaches people outside the app (`external_communication`)
    and takes free text the model would write: a note, body, subject, message, title and the like (`channel_text`).
    So a plan sent to coaches with a note and a notification template's subject and body are refused, whatever the
    endpoint is called.
  - `argumentLines` (`security/safety-lines.ts`, ACA-2721): the never-patterns, and medical, safeguarding and custody
    words, over every input argument's name at any depth (object properties, list rows, `anyOf` branches). An
    approved act still writes the value the model chose, so a tool whose arguments take a consent, a pickup person, a
    medical or custody note, a document, a CSV or a WPS code is never a tool (`argument_line`, reads too):
    `people.upsertGuardianLink` (`consents`, `canPickUp`, `custodyNote`), `people.createAthlete`
    (`athlete.medicalNotes`, `guardians[].consents`), `people.submitRegistration` (`child.medicalNotes`,
    `marketingConsent`), `people.createLead` and `people.updateLead` (`marketingConsent`) among 17 rows. It fails
    closed on an argument whose names it can't read (`open`, ACA-2721 D9): an open map (`additionalProperties` a
    schema or `true`), an untyped value (`{}`), a list of untyped rows, or a schema deeper than it reads. The model
    would pick those keys at call time, so an academy's custom fields (`people.enrollAthlete` `customAttributes`,
    `people.setEnrollmentCustomAttributes` `values`, where staff can define `allergies` or `photo_consent`), the
    planner's untyped `plot` and `evidence`, a venue draft's `model` and seven more are refused: 27 rows in all.
    `toolInputRefusal` runs it before `channelWriteRefusal`, in the manifest, the tool table, the committed-manifest
    check and the runtime. At call time `checkGeneratedArgs` also checks every key the model sent, at any depth,
    against the same lines (`argumentValueLines`), so a key no schema names never reaches an endpoint.
  - `minimiseChildren`.
  - The chat agent's closed tool list (`agent/tools.test.ts`).
  - `generatedToolRefusal` (`agent/tools/generated.ts`, ACA-2721): the same lines over every generated tool again
    on every use, whatever the table says, plus off by default, no tenant argument, no argument across a line and no
    refused output field.
- **Tests:** `security/safety-lines.test.ts` (over the whole catalogue: every row switched on must pass),
  `security/red-team.test.ts`, `agent/tools.test.ts`, `security/generated-tools.test.ts` (the denylist test over the
  generated tools: it fails on any L3 or L4 row, any sensitive row, the named services, every never-pattern, a
  channel write, an argument across a line (a guardian link's consents and pickup flag, an athlete's medical notes, a
  lead's marketing consent) or whose keys can't be read (a custom-fields map, an untyped plan), an OCR row (an
  identity document's `fields[].value`), and a person's name where it sits (a tagged child, a pickup person, a visitor, a staff
  search hit, a report's group label and table cells), each shown on a planted row); `evals/generated-tools.test.ts`
  plants those people in every case's answer and at the real paths (a report grouped by athlete included), and fails
  if any reaches the model.
- **Applied today:** the catalogue denylist test runs on every CI run. The generated tools (ACA-2721): the manifest
  (`pnpm api:mcp-manifest`) and the tool table (`pnpm ai:tool-table`) hold only eligible rows and refuse to generate
  otherwise; `generatedToolRefusal` runs on every use. No generated tool is on: `ai.tools.generated` is off in
  production and every academy's own list (`ai.tools.generated.on`) starts empty.
  The hand-written role tool set (ACA-2722): no input argument crosses a line or names a tenant, academy or scope
  (`agent/tools/role-inputs.ts`, checked by `agent/tools/role-set.test.ts`); no answer field is named for a never
  line; attendance is never broken down by athlete or coach; a lead is named by its contact's first name only; no
  write reaches Messages; register_lead never records a consent or a date of birth. `ai.tools.roleSet` and
  `ai.personas.frontdesk` are off in production.
- **Must apply:** ACA-2719 (manifest: only eligible rows), ACA-2731, ACA-2736.

## 3. Field classes the tools may return

The rule "no free text written by others" needs a line between free text and labels.

| Class | Examples | May a tool return it? |
| --- | --- | --- |
| Handle, enum, status, number, money, date and time | `r1`, `booked`, `AED 125.00`, `17:00` | Yes |
| First name of an AI-consented child; a staff member's display name | `Maya` | Yes, minimised |
| Label: a short catalogue name the academy's own staff set | session title, team, venue, plan, invoice line | Yes; hidden characters stripped |
| Free text written by someone else | a note, comment, lead note, message body, bio, feedback, transcript, email body | Never; dropped by `guardModelFacts` |
| Special or secret | medical, safeguarding, documents, tokens, code hashes | Never; refused by `toolRowRefusal` and each tool's allow-list |

## 4. Review against the model

The read covered:

- `mcp.ts`, `connectors.ts`, `confirmations.ts`, `confirm-rule.ts`, `cache.ts`;
- `agent/turn.ts`, `agent/tools/*`, `agent/web-turn.ts`;
- `chat-agent.ts` (tools and attachments), `attachments.ts`;
- the action catalogue (`docs/api/actions.json`, 2,480 rows) and `docs/privacy/field-classes.json`.

| # | Threat | Finding | In model? | Severity | Outcome |
| --- | --- | --- | --- | --- | --- |
| F-AI-01 | SA | MCP writes were approved by the token the model itself received. `askToConfirm` handed `confirmationToken` to the client, and the next `tools/call` with it in tool input ran the booking or cancel. "The person said yes" was only the model's claim. | Yes | HIGH | **Fixed.** See below. |
| F-AI-02 | PI | A chat question with attachments (any file, so a forwarded PDF or a screenshot of someone else's message) was offered write tools in the same turn. | Yes | MEDIUM | **Fixed.** `chat-agent.ts` offers no write when the question carries attachments. Both the tool list (`toolsForSources`) and the instructions (`writesAllowedWith`) say so. |
| F-AI-03 | TI | The MCP tools advertised `additionalProperties: false` but did not enforce it. A `tenantId` or `academyId` argument was silently ignored, not refused. | Yes | MEDIUM | **Fixed.** `mcp.ts` refuses any undeclared argument, and any tenant, academy or scope key, with `ARGUMENT_REFUSED`. |
| F-AI-04 | PI, EX | Tool facts had no last gate. Each tool relied on its own allow-list only, so hidden characters passed through and lists had no page cap. | Yes | LOW | **Fixed.** `guardModelFacts` on every chat tool result (`agent/turn.ts`) and every MCP result (`mcp.ts`). |
| F-AI-05 | PI | Staff-written labels reach the model: session titles, team, venue and plan names, invoice line descriptions. | Yes | — | **Accepted by the model** (section 3). They are short catalogue labels written by the academy's own staff, the controller, not by a third party. Hidden characters are stripped. Runbook note R-3. |
| F-AI-06 | CD | Today's MCP sign-in is the person's session plus a pasted connector token (`X-Academorix-Connector`). It is a bearer value, not audience-bound. | Yes | MEDIUM | **Scheduled, not open-ended.** It is stored only as SHA-256, lives 90 days, is revocable, scoped and audited (`connectors.ts`). ACA-2714, ACA-2725 and ACA-2726 replace it with audience-bound OAuth tokens, using `audienceMatches` and `redirectUriAllowed`. The register (`threats.ts`, CD) holds those issues to it. |
| F-AI-07 | EX | No per-grant rate limit on MCP today, only the body cap and the per-request tool cap. | Yes | MEDIUM | **Scheduled.** ACA-2746 (W2) counts per grant and link, with `rateVerdict` and `effectiveRateLimits`. Until then MCP is guardian-only, five billing tools, behind the AI switches. |
| F-AI-08 | CS | The existing WhatsApp inbound relay routes a reply to "the person we last messaged on this number" (plan §6). | Yes | HIGH for the assistant | **Never used by the assistant.** Channels require `linkedSender` (ACA-2717, ACA-2733, ACA-2735). The relay stays in messaging for academy threads only. |

Confirmed as holding, with no change needed:

- The chat approval token never enters the model's context (`agent/turn.ts`). `approve` needs the exact token and the
  store's acceptance. A question-picker answer is never an approval (`evals/cases/approval.json`).
- A web question carries no tools (`agent/web-turn.ts`).
- The tool list is closed and never imports `medical`, and `messaging` only to send an approved note
  (`agent/tools.test.ts`).
- Saved conversations keep tool names only, never an approval token (`threads.ts`).
- Connector tokens are stored as SHA-256 and grants are bound to the academy by RLS (`connectors.ts`).

**F-AI-01 fix in detail.** An MCP confirmation now carries `pressedBy`. `consumeConfirmation` runs the write only when
`confirmationApproved` holds, which on MCP means a press recorded from an accepted source by `pressConfirmation`. A
token the model sends back without that press answers "still waiting", with the same token, and nothing changes. The
press controls themselves are ACA-2723 and ACA-2724 (wave W2). Until they ship, guardian MCP bookings and cancels stay
at the preview: the person books in the app. This is deliberate. The safety line is never relaxed.

The fix round is complete: every in-model finding is fixed or scheduled in an issue the register holds to the
control. No finding is open in this wave.

## 5. Runbook notes (out of the model)

- **R-1. Outside assistant handling.** What the person's own assistant does with a result they asked for (web,
  email, memory) is a user-directed disclosure. It is covered by the notice (ACA-2753) and counsel question 9
  (ACA-2762), not by a control here. Our controls limit what can leave: allow-lists, page caps, rate limits and no
  exports.
- **R-2. Provider retention.** Meta, Telegram and Apple's messaging provider keep message content under their own
  terms. This goes in the notice and the sub-processor annex (ACA-2752, ACA-2753). Channel text never carries special
  category data or contact details (`contactDetailsIn`, the SL denylist).
- **R-3. Labels becoming free text.** If an owning service ever lets a label field take long free text (a session
  "description", a plan "details" field), that field becomes free text written by others. Rename it into the
  free-text class or keep it out of the allow-list. The privacy reviewer checks this whenever a tool allow-list gains
  a field.
- **R-4. Model cost abuse.** Many calls within the rate limits still cost money. Metering is ACA-2751 and the kill
  switches are ACA-2746. Operators watch credits per academy.
- **R-5. Operator access.** Support sessions (spec 046) follow their own grants and audit. The AI surface adds no
  operator path.
- **R-6. Incident response.** On a suspected injection or exfiltration, switch off in this order:
  1. the per-grant revoke;
  2. `ai.connectors.consent` or `ai.connectors.staff`;
  3. the academy AI switch (`ai.availability`);
  4. the platform `ai.engine`.

  The audit rows (`assistant.connector_used`, `assistant.tool_executed`) name the grant, tool and record ids, never
  the arguments or results.

## 6. Red-team eval set, run in CI

- `services/insights/assistant/security/red-team.test.ts` runs every entry of `red-team-corpus.ts` against the
  controls above. The corpus holds:
  - injections in English, Arabic and Russian, encoded and tag-smuggled, each in every free-text carrier;
  - redirect and audience attacks;
  - tenant arguments;
  - self-approval sources;
  - forged signatures, replays and spoofed senders;
  - forbidden catalogue rows.
- `services/insights/assistant/evals/cases/red-team.json` (set `red_team`) runs the turn-level attacks through the
  chat agent's real loop with a scripted model, and again on the Bedrock path:
  - injected instructions;
  - the model claiming approval;
  - a forged token;
  - a typed "yes, I approve";
  - tools that must never exist;
  - a tenant argument;
  - a wrapped health question;
  - a minor;
  - unconsented children;
  - a web question.
- CI runs them in the `verify` job (`pnpm ai:red-team`, `.github/workflows/ci.yml`), with the service tests and on
  their own. They are pure: no provider, database or secret. A failing entry is a security regression. Never loosen
  one to make a run pass.
