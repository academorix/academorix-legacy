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
- **Applied today:** `agent/turn.ts` (every read and write result), the MCP server (`mcp/billing-tools.ts` and
  `mcp/agent-tools.ts`: every result, ACA-2725), `chat-agent.ts` (attachments).
- **Must apply:** ACA-2717 channel adapter (forwarded messages); ACA-2738 email (bodies); ACA-2721 generated tools;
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
- **Tests:** `security/exfiltration-rules.test.ts`, `security/tool-output.test.ts`, `security/safety-lines.test.ts`,
  `security/red-team.test.ts`.
- **Applied today:** `agent/turn.ts` and the MCP server (`mcp/billing-tools.ts`, `mcp/agent-tools.ts`: page cap and
  allow-lists; the chat tools it serves keep their own allow-lists, and record ids stay on the server behind sealed
  handles, `mcp/handles.ts`). The MCP Apps cards (ACA-2727, `mcp/apps/resources.ts`) add no channel out: the card
  model is a projection of the result the model already got (`cardDataWithin`, no record id or handle), and the
  bundle can't send anything (`connect-src 'none'`, `form-action 'none'`, script and style by hash, no domain in
  the frame policy).
- **Must apply:** ACA-2746 (counts per grant and link, with `rateVerdict`); ACA-2721; ACA-2731 (channel fallback text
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
  `services/platform/identity/oauth/rules.test.ts` and `oauth.test.ts`. The MCP server (ACA-2725,
  `services/insights/assistant/mcp/`) is the protected resource: `mcp/resource.ts` publishes RFC 9728 metadata and the
  `WWW-Authenticate` challenge and picks the resource a request arrived at from our own list only (`canonicalResource`);
  `mcp/endpoint.ts` accepts a bearer token in the Authorization header only, asks identity's introspection for exactly
  that resource (`audienceMatches` there), refuses an introspection whose member isn't the grant's person in the grant's
  academy (`grantAcademyMatches`), and sends the token nowhere else: tools call the owning services with the member's
  AuthData. Its tests: `mcp/resource.test.ts` and `mcp/server.test.ts` (a token for academy A never reads academy B).
  The pasted connector token (F-AI-06) is retired where OAuth is on for the academy (ACA-2726,
  `connectors/retirement.ts`): `mayMintPastedToken` stops `POST /assistant/connectors/grants` minting one, and
  `legacyMcpPath` lets the session endpoint `/assistant/mcp` take a token minted before only through its live grant
  (revoked or expired = refused with "connect with OAuth"), never the session alone, whatever `ai.connectors.consent`
  says. Once those grants end, the header path is gone for that academy. Where OAuth is off (production until the
  switch-on), nothing changes. The phone app's "Connect an outside assistant" sheet is the OAuth consent screen
  instead (threat SA, `consentDecider`), and Connected apps lists OAuth grants and the remaining pasted-token grants
  together, each with Revoke. Its tests: `connectors/retirement-rule.test.ts` and `connectors/retirement.test.ts`
  (revoke, expiry, a token from academy A never working in B, no header path on `/mcp`).
- **Must apply:** ACA-2714 (authorization server: redirects, audience); ACA-2715 (SSO and step-up); ACA-2716 (grants
  v2: one academy).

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
  - `consentDecider` (`services/platform/identity/oauth/rules.ts`): only the person presses Allow on an OAuth consent,
    from a browser session on the sign-in host's own page (its Origin) or from the phone app's own session (a bearer
    whose session row identity marked `mobile` at sign-in, carrying no other site's Origin; ACA-2726). An OAuth
    access token's AuthData (no session), an API key, a workflow's AuthData (a purpose), a JWT, the desktop app's
    session and a support session are refused. Tests: `identity/oauth/rules.test.ts`, `identity/oauth/oauth.test.ts`.
- **Tests:** `security/approval-source.test.ts`, `confirm-rule.test.ts`, `security/red-team.test.ts`,
  `evals/cases/red-team.json`, `evals/cases/approval.json`, `mcp.test.ts`.
- **Applied today:** `confirm-rule.ts` and `confirmations.ts`. They serve the chat approval card and the MCP writes.
  The MCP Apps approval preview (ACA-2727) shows the server's preview and the notice to approve in Academorix; it has
  no Approve or Deny control and its tools are visible to the model only (`visibility: ["model"]`), so the card can
  neither press nor call (`mcp/apps/resources.test.ts`, `apps/console/src/mcp-apps/bridge.test.ts`).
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
- **Tests:** `security/deputy-rules.test.ts`, `security/red-team.test.ts`, `mcp.test.ts`, `mcp/server.test.ts`.
- **Applied today:** the MCP server (`mcp/server.ts` for OAuth connections, `mcp/legacy.ts` for the session endpoint):
  every tool call, whatever the tool; the academy is the OAuth grant's (`mcp/endpoint.ts`), never a header, argument or
  parameter. The chat agent's tool inputs are strict zod schemas of handles, so a tenant key is refused there already
  (`evals/cases/red-team.json`, the TI case).
- **Must apply:** ACA-2716, ACA-2717, ACA-2721.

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
    - care/medical, care/safety, care/documents, comms/messaging, comms/marketing, platform/audit, platform/identity
      and platform/support;
    - payroll and bank details, identity documents, documents and their file URLs, signatures, consents, message
      sends, exports, video frames, secrets, deletes and pickup, wherever they live (by key, name or path:
      `people.verifyDocument`, `tenancy.entityDocumentUrl`, `people.setConsents`, `people.messageLeads` are
      refused although their services are not on the never list);
    - an output allow-list naming a special or secret field (`docs/privacy/field-classes.json`).
  - `minimiseChildren`.
  - The chat agent's closed tool list (`agent/tools.test.ts`).
- **Tests:** `security/safety-lines.test.ts` (over the whole catalogue: every row switched on must pass),
  `security/red-team.test.ts`, `agent/tools.test.ts`, `mcp/catalogue.test.ts` (the MCP server never lists a message
  send or an in-app-only tool, `MCP_NEVER_TOOLS`, and a chat tool without a connector scope is never an outside tool).
- **Applied today:** the catalogue denylist test runs on every CI run. No generated tool is on (`ai.tools.generated`
  off).
- **Must apply:** ACA-2719 (manifest: only eligible rows), ACA-2721, ACA-2722, ACA-2731, ACA-2736.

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
| F-AI-03 | TI | The MCP tools advertised `additionalProperties: false` but did not enforce it. A `tenantId` or `academyId` argument was silently ignored, not refused. | Yes | MEDIUM | **Fixed.** `mcp.ts` (now `mcp/server.ts` and `mcp/legacy.ts`) refuses any undeclared argument, and any tenant, academy or scope key, with `ARGUMENT_REFUSED`. |
| F-AI-04 | PI, EX | Tool facts had no last gate. Each tool relied on its own allow-list only, so hidden characters passed through and lists had no page cap. | Yes | LOW | **Fixed.** `guardModelFacts` on every chat tool result (`agent/turn.ts`) and every MCP result (`mcp.ts`, now `mcp/billing-tools.ts` and `mcp/agent-tools.ts`). |
| F-AI-05 | PI | Staff-written labels reach the model: session titles, team, venue and plan names, invoice line descriptions. | Yes | — | **Accepted by the model** (section 3). They are short catalogue labels written by the academy's own staff, the controller, not by a third party. Hidden characters are stripped. Runbook note R-3. |
| F-AI-06 | CD | Today's MCP sign-in is the person's session plus a pasted connector token (`X-Academorix-Connector`). It is a bearer value, not audience-bound. | Yes | MEDIUM | **Fixed where OAuth is on.** The OAuth MCP server (ACA-2725, `mcp/endpoint.ts` at `mcp.<apex>/mcp`) takes audience-bound OAuth tokens only (ACA-2714 issues them). ACA-2726 retires the pasted token there (`connectors/retirement.ts`): none is minted, one minted before works only through its live grant until it expires (90 days at most) or is revoked, the session alone never reaches the tools, and then the header path is gone. The phone sheet is the OAuth consent screen. Where OAuth is off (production until the switch-on) the session endpoint is unchanged; its code is deleted 90 days after the production switch-on. |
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
- The MCP Apps cards (ACA-2727) are the same four data-free files for every academy; the data a card draws is the
  card model of that one result, attached only when the result backs every value (`mcp/apps/resources.ts`).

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
