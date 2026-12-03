# Threat model and security review: the AI surface (ACA-2754)

- **Issue:** ACA-2754, wave W0 of the AI day-1 build (parent ACA-2713). Risk HIGH.
- **Code read:** train tip `ca2f8670bea02ac59fce3c833409b6b13b11047f` (28 Nov 2026), branch
  `feat/ai-day1-w0-threat-model-2026-11-29`.
- **Binding sources:** the AI surface plan, sections 5, 6, 11 and 12; ADR 0054; AGENTS.md rule 10 and the PII table.
- **Method:** the threat model is stated first (sections 1 to 3). The code is then reviewed against it (section 4).
  An in-model finding gets one fix round in this wave. An out-of-model finding becomes a runbook note (section 5).
- **Machine-checked half:** `services/academorix/assistant/src/modules/ai_consent/functions/security/threats.ts` lists every threat with its controls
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
  `mcp/agent-tools.ts`: every result, ACA-2725), `chat-agent.ts` (attachments). The generated tools (ACA-2721,
  `agent/tools/generated.ts`): every answer passes its output allow-list, then `guardModelFacts` (`generatedFacts`),
  and the allow-list itself leaves out every free-text field, description, subject, preview, draft and file name
  (`outputAllowList`).
- **Must apply:** ACA-2717 channel adapter (forwarded messages); ACA-2738 email (bodies);
  ACA-2735 WhatsApp.
- **Applied, ACA-2738 email (`channels/email-rule.ts`):** only the person's own words become the question: the body is
  cut at the first quoted reply (Gmail, Outlook, "Original Message", `>` lines) and the signature, so quoted text from
  others never reaches the model; a forwarded message is kept and marks the turn `inbound_forwarded` + `email_body`,
  and an email with no text part (HTML can hide text) `email_body`, so neither turn is offered a write tool;
  attachments and attached emails are never decoded. The sender is trusted for the person's own words only after SPF,
  DKIM and DMARC pass and the address matches a live, verified link.
- **Applied, ACA-2738 email is strict (CTO ruling 4, 30 Nov):** that trust covers reading, never writing. Email never
  gets write tools, whatever DMARC says: every email question is marked `email_body` by the adapter, and every email
  turn again by the server (`READ_ONLY_CHANNELS` and `chatTurnSources({ channel })` in `security/turn-sources.ts`), so
  `toolsForSources` leaves no write and a write the model forces is refused (`agent/turn.ts`, a tool not offered). A
  DMARC PASS from a linked sender changes neither. Tests: `security/turn-sources.test.ts`, `agent/turn.test.ts`,
  `channels/email-rule.test.ts`.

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
- **Applied today:** `agent/turn.ts` and the MCP server (`mcp/billing-tools.ts`, `mcp/agent-tools.ts`: page cap and
  allow-lists; the chat tools it serves keep their own allow-lists, and record ids stay on the server behind sealed
  handles, `mcp/handles.ts`). The MCP Apps cards (ACA-2727, `mcp/apps/resources.ts`) add no channel out: the card
  model is a projection of the result the model already got (`cardDataWithin`, no record id or handle), and the
  bundle can't send anything (`connect-src 'none'`, `form-action 'none'`, script and style by hash, no domain in
  the frame policy). `agent/tools/generated.ts` (each generated tool's allow-list and the page cap, ACA-2721).
- **Applied today (limits):** `limits.ts` with both MCP endpoints (`mcp/legacy.ts`, `mcp/server.ts`) and
  `consent-channels.ts` (the counts and the kill switches, below). The morning brief (ACA-2736,
  `brief/runner.ts`): its facts are rebuilt by `briefFacts` (counts capped at 50, local times, consented first
  names; never a surname, payer, amount, note, team, venue, leave kind or record id), and `briefTextProblems`
  holds a text with a contact detail or over 1,200 characters. On WhatsApp its template's one variable is the date.
- **Must apply:** ACA-2731 (channel fallback text through `contactDetailsIn`).

#### Limits, quotas and kill switches (ACA-2746)

Stated before the build, as the HIGH wave rule asks. The attacker is A2 (an outside assistant, or a model injected
through one) or a person driving many grants, and the asset is the academy's data volume and our model spend.

| # | Threat | What must hold | Control |
| --- | --- | --- | --- |
| L1 | One grant or link pulls a roster page by page, or loops a tool | 60 calls a minute and 2,000 a day per grant or link; the academy's policy may only lower them | `takeAiCall` (`policy/limits-rule.ts`) with `effectiveRateLimits`, the academy's `ai.limits.perMinute` / `ai.limits.perDay` |
| L2 | Many grants in one academy add up | 600 a minute and 20,000 a day per academy, across every grant and link | the academy subject in `takeAiCall` |
| L3 | One abusive app across many academies | 3,000 a minute and 100,000 a day per client id, and the operator's block list | the client subject; `aiClientBlock` (`limits.ts`) |
| L4 | A switch that is cached keeps answering after it is off | every switch read on every request; the first one off answers its fixed words | `aiKillVerdict` and `AI_KILL_MESSAGE`; `availabilityLevel` maps `ai.availability` |
| L5 | A tenant id in a tool argument or message moves the count to another academy | counters keyed by the session's academy and a hash of the subject; undeclared arguments refused before any count | `limits.ts` `counterId`; `undeclaredArguments` (TI) |
| L6 | Racing calls each see room for the last slot | one atomic increment per counter decides; a refused call gives back every counter it touched | `takeAiCall` (load tests in `policy/limits-load.test.ts`) |
| L7 | The cache or the block list is down | refused, never unmetered or unblocked | `takeAiCall` `unavailable`; `aiClientBlocked` fails closed |
| L8 | The block list as an escalation path | operators only; writes need `platform_config`, a fresh second factor and a reason, each in the operator trail | `policy/client-blocks.ts` (`operatorToWrite`) |
| L9 | Retries eat next minute's allowance, or a burst makes the day look spent | refused calls are not counted; the minute is counted before the day | `takeAiCall` |
| L10 | A blocked app reconnects under a client id it names itself (ACA-2895, the V1 finding of the ACA-2746 verify) | the client id is the one identity's OAuth server registered (`oac_…`, or the metadata document's address) and is read from the grant behind the token, never from a message, header or registration field; a block covers the registered client AND its origins, so a new registration from the same origin is refused at consent (offered nothing) and on every MCP message | `mcpAiClient`, `aiClientBlockMatch` (`policy/client-identity-rule.ts`); `clientOrigins` (identity `oauth/client-origins.ts`) in the introspection and in `oauthClientFacts`; `origins` on the block (migration 28); the consent asks `aiClientBlockCheck` |
| L11 | Members of other academies type a popular client name and spend its platform quota (cross-tenant coupling) | only a registered client shares one platform allowance; a pasted-token connector's typed id is counted inside the caller's academy | `aiClientCounterParts` |
| L12 | A blocked app's retries go unseen | each refused retry is one `assistant.ai_client_refused` line in the caller's academy (from AuthData): grant or client id, how the block matched, where, and the number of origins; never an origin, name or reason. Block and unblock in the operator trail carry the client id and counts only | `aiClientRefusedAudit`; `policy/client-blocks.ts` `trail` |

Residual (ACA-2895, accepted while `ai.oauth` is off in production): a client that registers only loopback
redirects (a desktop app) has no origin, so its block covers its id alone; it is refused at consent and on MCP until
it registers again. A registration can list redirect URIs on hosts it does not control; it gains nothing from them
(the code only goes to the URI it presents), but blocking it also blocks those origins, so the operator reads the
registration before blocking. Pasted-token connector grants made before ACA-2726 keep the id the person typed
(named, never registered): a block covers that exact id.

The MCP subject is the connector grant, else the OAuth grant, else the person's own session (`mcpLimitSubject`);
tools/call is the counted call (initialize, tools/list and ping are not). A chat channel counts each message against
the live link and the academy after every other rule passed; a reply to a counted message is not counted again.

The five kill switches, top to bottom (the first one off answers, with a fixed code and fixed words):

1. platform `ai.engine` (`assistant_ai_platform_off`, the engine's own words);
2. the academy's AI switch (`assistant_ai_academy_off`);
3. each chat channel's switch, `ai.channels.<channel>` per academy (`assistant_channel_off`);
4. the grant or link: revoked, expired or missing (`assistant_ai_grant_revoked`; on MCP `MCP_CONSENT_REQUIRED`);
5. the operator's client block list in Ops > AI > Assistant apps (`assistant_ai_client_blocked`; on MCP
   `MCP_CLIENT_BLOCKED`).

Over an allowance MCP answers `MCP_RATE_LIMITED` with `data.retryAfter`; a channel answers `rate_limited`
(`resource_exhausted` when asserted).

**The admin's AI activity view (ACA-2745, built behind `ai.policies`, off in production).** Owners and admins read
the academy's AI facts (grants, channel links, tool calls, approvals, refusals, revokes and AI controls) through
`GET /audit/ai-activity` (`audit.view`, within their scopes) and export them as CSV (`POST /audit/ai-activity/export`,
audited as `ai_activity.exported` with the row count and the filter's words); a member reads their own under
Connected apps (`GET /audit/ai-activity/mine`, always the caller, never a person parameter). The view is a projection
of the sealed audit log, so it can only show what the writers above already kept, and it narrows that again:
`aiActivityItem` (`services/platform/audit/src/modules/audit/services/ai-activity-rules.ts`) passes a tool only when it is shaped like a tool
name, a code only when it is one word, numbers as counts and scopes as ids, and drops reasons, target labels (except
an outside app's own name), free-text values and the child's id. Special-category words (medical, safeguarding,
clinical, injuries, clearances, pickup) are hidden without `audit.reveal_special`, and a CSV cell a spreadsheet would
run as a formula is neutralised. The audit service is a never-tool service and `export` is a never-pattern, so none
of these endpoints can become a tool. Tests: `ai-activity-rules.test.ts` and the Encore suite `ai-activity.test.ts`
(`services/platform/audit`).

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
- **Applied today:** the OAuth authorization server (ACA-2714, `services/id/identity/src/modules/identity/actions/oauth/`):
  `redirectUriAllowed` and `canonicalResource` in its rules (exact redirects, the audience a token is issued for),
  `audienceMatches` at introspection, the grant's academy from the session at consent and on every use. Its tests:
  `services/id/identity/src/modules/identity/__tests__/oauth/rules.test.ts` and `oauth.test.ts`. The MCP server (ACA-2725,
  `services/academorix/assistant/src/modules/ai_consent/functions/mcp/`) is the protected resource: `mcp/resource.ts` publishes RFC 9728 metadata and the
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
  instead (threat SA, `consentDecider`), and Connected apps lists OAuth grants, the remaining pasted-token grants and
  the linked chat channels (ACA-2755) together, each with Revoke or Unlink (`apps/academorix/mobile/src/functions/oauth-connect.function.ts`
  `connectedApps`, tested in `oauth-connect.test.ts`). Its tests: `connectors/retirement-rule.test.ts` and `connectors/retirement.test.ts`
  (revoke, expiry, a token from academy A never working in B, no header path on `/mcp`).
  Connector grants v2 (ACA-2716, `connectors.ts`):
  `grantAcademyMatches` on every use of a connector token and on every revoke, so a grant counts only in the academy
  it was given for; the OAuth decision confirms the academy the consent screen showed
  (`identity_oauth_academy_changed`), and introspection answers only the scopes in force for the member now. Its test:
  `connectors/connectors-v2.test.ts`.
  Connect buttons (ACA-2748, `connectors/connect-options.ts`, `@academorix/domain` `ai-connect-hosts.ts`): the list of
  outside assistants a person may connect is decided on the server for the session's academy (rule 10: no tenant,
  scope or client field) from the same gates the consent applies (`ai.oauth`, `ai.mcp.server`, the AI policy for MCP
  and the caller's roles, the area scopes offered now); any failed read hides every button. A button only opens a
  host's own setup or copies the MCP address: no key, token, code, academy or person ever travels in it
  (`connectableMcpUrl` refuses an address with a user, query or fragment, or that is not https), so a copied or
  shared button grants nothing and the OAuth consent, the grant and every call still decide. Its tests:
  `ai-connect-hosts.test.ts` and `connectors/connect-options.test.ts` (tenant isolation, policy, flags, minors).
  WhatsApp and Telegram buttons (ACA-2748, `channels/chat-start-rule.ts`, `channels/link.ts`): the deeplink carries
  a start code (32 random bytes, stored only as its SHA-256, ten minutes) and nothing else: no academy, person or key.
  A start is made only for the session's academy and person, after the same gates as linking from the chat (the
  academy's AI, `ai.channels.<channel>`, the person, the AI policy) and, for WhatsApp, only with a verified phone,
  whose hash is bound to the start so no other number can claim it. The code alone links nothing (threat CS): the
  first chat to send it claims it, atomically and once; the person sees that chat's last four characters in the app
  and must confirm, signed in, before `completeLink` makes the link (audited with ids only). A leaked code lets a
  stranger's chat claim the start, which the person sees and does not confirm; it expires in ten minutes. A start
  code is caught before the brain reads the message (linked chat or not), so it never reaches the model, and every
  miss gets one fixed line. An operator acting for a member never starts or confirms. Its tests:
  `channels/chat-start-rule.test.ts`, `channels/chat-start.test.ts` (tenant isolation, replay, phone, policy, expiry),
  `channels/link-scan.test.ts`.
  SSO-aware connections and step-up (ACA-2715, `services/id/identity/src/modules/identity/actions/oauth/realm-rules.ts`): the academy's (and
  its single-sign-on organization's) sign-in policy judges the consenting session with the realm hosts' own rule
  (`consentRealmVerdict`); `ssoRequiredHere` sends the person through the realm's identity provider, so an outside
  assistant never bypasses the enterprise's IdP or its offboarding; every use judges the grant again
  (`realmUseRefusal`: lifetime, idle timeout, the way the consent was signed in, the factor it proved) and
  `tokenLifetimes` caps the access and refresh tokens by the policy. A leaver (the last role revoked in iam) and a SCIM
  disable lose every grant at once (`oauth/lifecycle.ts`). Its tests: `oauth/realm-rules.test.ts` and
  `oauth/sso-step-up.test.ts`.
- **Must apply:** none open: ACA-2714, ACA-2715, ACA-2716, ACA-2725 and ACA-2726 apply it.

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
    hold. `pressConfirmation` records a press only from an accepted source, once, unexpired, for this person, and,
    when a control names its channel, only on that channel's confirmation.
  - ACA-2724, approval controls in chat apps (`approvals/`). Every write proposed in a chat app ends with Approve,
    Change and Cancel: WhatsApp reply buttons, a Telegram inline keyboard, an Apple list picker. Email has none
    (ACA-2738, CTO ruling 4): an email turn has no write to approve, approvals happen in the app only, and a signed
    link already sent can only open the app. Each control carries its own server-issued id
    (`ap.` and 128 random bits) tied to the preview: the member, channel, sender, question, tool call and the
    confirmation's hash. A question run for a chat app issues its confirmation for that channel
    (`TurnDeps.confirmChannel`), so the write needs the press its controls record.
  - `approvalSourceForPress` and `controlPressVerdict` (`approvals/control-rule.ts`): a press counts only as the
    channel's reply type (`channel_button`); typed text, even the exact id, and anything on the email channel
    (ACA-2738: the email page's press too) are `channel_text` and never looked up. Another member, another sender, another channel, a used
    or expired set are refused. Every refusal answers one fixed line, so nothing can be learnt by guessing.
  - `redeemControl` (`approvals/redeem.ts`): the set is read inside the person's own academy, checked, matched to the
    question still waiting on exactly this preview, taken atomically (one press wins a race), then Approve records the
    press and Change or Cancel drop the confirmation. No tool or model path reaches it. ACA-2738: an email press is
    refused before anything is read (server-side, not only hidden), `/assistant/approvals/link/press` refuses every
    press, the link page only says to approve in the app, an email-linked person has no write session
    (`emailReadOnlyCaller`) and identity never redeems an email write grant (`channels/write-grant-rule.ts`).
  - `consentDecider` (`services/id/identity/src/modules/identity/actions/oauth/rules.ts`): only the person presses Allow on an OAuth consent,
    from a browser session on the sign-in host's own page (its Origin) or from the phone app's own session (a bearer
    whose session row identity marked `mobile` at sign-in, carrying no other site's Origin; ACA-2726). An OAuth
    access token's AuthData (no session), an API key, a workflow's AuthData (a purpose), a JWT, the desktop app's
    session and a support session are refused. Tests: `identity/oauth/rules.test.ts`, `identity/oauth/oauth.test.ts`.
- **Tests:** `security/approval-source.test.ts`, `confirm-rule.test.ts`, `security/red-team.test.ts`,
  `evals/cases/red-team.json`, `evals/cases/approval.json`, `mcp.test.ts`, `approvals/control-rule.test.ts`,
  `approvals/redeem.test.ts`, `approvals/store.test.ts`, `agent/turn.test.ts`.
- **Applied today:** `confirm-rule.ts` and `confirmations.ts`. They serve the chat approval card and the MCP writes.
  `approvals/redeem.ts` and `approvals/store.ts` serve the chat apps' controls; the email page only refuses
  (ACA-2738).
  The MCP Apps approval preview (ACA-2727) shows the server's preview and the notice to approve in Academorix; it has
  no Approve or Deny control and its tools are visible to the model only (`visibility: ["model"]`), so the card can
  neither press nor call (`mcp/apps/resources.test.ts`, `apps/academorix/console/src/styles/mcp-apps/bridge.test.ts`).
  ACA-2715 (`services/id/identity/src/modules/identity/actions/oauth/realm-rules.ts`): `consentStepUp` makes the person prove a fresh factor
  themselves (their session's own stamp, never anything the client sends) before a grant with a write scope, or any
  grant where the academy requires a second factor; `writePressRefusal` (internal `oauthWriteStepUp`, and the
  introspection's `writeStepUp`) asks the same at the press on a write the academy's policy marks (`stepUp.forRecords`).
  ACA-2723's press controls call `oauthWriteStepUp` for a confirmation an OAuth grant asked for.
  ACA-2723 (`approvals/outside-*.ts`, flag `ai.approvals.outside`, off everywhere): a write an MCP client previews
  opens one pending approval bound to `outsidePreviewHash` (tool, canonical arguments, resolved write, card). It is
  approved only by the person's own first-party session that did not ask (`firstPartyPresser`, `same_credential`:
  neither the asking credential nor the session the asking message came on, kept as a hash in `asker_session`
  even when a connector or OAuth grant asked),
  by the host's elicitation answer on the asking connection where the academy's `ai.approvals.mode` allows it and no
  write step-up applies, or by a channel button carrying the single-use id issued for it (`channelButtonHash`).
  `outsideStandingOf` names the asker once for the tool call and the host's reply; an OAuth grant carries the
  academy's `writeStepUp` (unread counts as required), so the host's form never approves there and the press goes
  through `oauthWriteStepUp`. Postgres keeps the confirmation token only as SHA-256; the cache keeps the token itself
  for the confirmation's 15 minutes at most, as the confirmation store does, deleted on the decision.
  The person presses on the console's `/ai/approvals` page or the app's Approvals sheet (`app/ai/approvals.tsx`),
  opened from the "waiting for your approval" push with `?id=`; both send the hash of the card shown and show the
  server's fixed sentence on any refusal (`@academorix/api` `useApproveOutsideApproval`, no idempotency key).
  Tests: `approvals/outside-rule.test.ts`, `approvals/elicitation-rule.test.ts`, `approvals/outside.test.ts`.
- **Applied today (ACA-2744, the academy's AI policy, `ai.policies`, off in production):** the policy's approval
  mode uses ACA-2723's words. `aiPolicyApprovalSourceAllowed` (`@academorix/domain` `ai-policy.ts`) is asked on every
  press (`confirmations.ts` `pressConfirmation`, and a chat app's buttons through `approvals/store.ts` `channelOn`):
  under `app_only` and `off` only a press in the app or a notification opened in it counts; typed text never does.
  `outsideApprovalMode` (`approvals/outside-store.ts`) answers `stricterApprovalMode` of the academy's
  `ai.approvals.mode` and the policy in effect, which is itself held to the organization's ceiling; a failed read is
  `app_only` at most. Tests: `ai-policy.test.ts`, `policy/policy.test.ts`.
- **Must apply:**
  - ACA-2724's chat-app controls, for an approval an outside assistant asked for: each takes its id from
    `issueOutsideChannelButton` and presses with it; a press without it is refused, and typed text never approves.
  - ACA-2735, ACA-2737, ACA-2738 and ACA-2739: each adapter runs a channel question with its `confirmChannel`, calls
    `issueApprovalControls` when it pauses on a write, and redeems a press read from the reply fields only (never
    the text) as the linked person; it never forwards the approval frame's token.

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
  - `whatsappSenderFor` (ACA-2733): the assistant has its own WhatsApp number, never the academy messaging number.
    Both share one signed webhook; after the one signature check each event is routed by the number it was sent to.
    The assistant number's inbound goes only to the assistant channel adapter (`assistant-whatsapp-inbound`), never
    to the messaging relay or a staff-family thread; the messaging number's events never reach the assistant; an
    event for neither number, or naming none once the assistant number exists, is dropped. Before the assistant id
    is configured (the number receives on the shared app first), an event naming any number but the messaging one
    is dropped too, so the assistant number's traffic never takes the relay and its STOP never reaches an academy.
    An assistant id equal to the messaging id is never an assistant sender. STOP on one number never stops the
    other.
  - Linking (ACA-2718, `channels/link-rule.ts`, `channels/link.ts`): an unknown sender gets one fixed reply, a
    sign-in link on the sign-in host (the token in the URL fragment, only its SHA-256 kept). The signed-in member
    confirms in the session's academy (rule 10) and gets a 6-digit code to type back in that chat. `checkCode`:
    single use (taken atomically), ten minutes, five wrong tries burn it, ten tries and five new links per sender an
    hour; a wrong, expired, burned or replayed code gets the unknown sender's reply. `phoneCheck`: on WhatsApp the
    chat's number must be the member's verified phone, compared as hashes. `stepUpNeed`: a link idle for 12 hours
    carries nothing until the person signs in again with a fresh link, and a write needs a step-up (a fresh second
    factor) in the last ten minutes; only then is the write AuthData issued (`ai.channel.approved_write`), turns
    otherwise run on read-only AuthData (`ai.channel.linked_member`). Identity issues the write AuthData only for a
    one-use grant the assistant makes for that one press (bound to the academy, person, link and pressed
    confirmation, one minute, taken atomically; redeeming re-checks the link, the step-up and the press,
    `channels/write-grant.ts`), so no other internal caller can borrow member write authority (threats CD, SA); the
    AuthData carries the mark `aiChannelWrite` and the audit actor `via: assistant_<channel>`. A link carries 60 messages a minute and 2,000 a
    day (`rateVerdict`).
- **Tests:** `security/channel-rules.test.ts`, `security/red-team.test.ts`,
  `services/platform/notifications/src/modules/notifications/__tests__/whatsapp-interactive.test.ts`, `channels/link-rule.test.ts`,
  `channels/link-scan.test.ts`, `channels/brain.test.ts`, `channels/link.test.ts` (Encore).
- **Applied today:** `services/platform/notifications/src/modules/whatsapp/actions/whatsapp.action.ts` routes every WhatsApp webhook event by
  `whatsappSenderFor`; `whatsapp-interactive.ts` is the assistant sender (config, dedupe, STOP, sends).
  `channels/link.ts` (`channelLinkPorts`: the brain's resolver and linking reply). No channel adapter carries
  messages yet.
- **Must apply:** ACA-2717, ACA-2735, ACA-2737, ACA-2738, ACA-2739.

### RP. Replay

- **Threat:** A captured channel message, approval or token is sent again.
- **What must hold:** Each inbound message is processed once, and only within five minutes. Every approval id is
  single use, bound to the previewed write, and lasts 15 minutes.
- **Controls:**
  - `replayVerdict` (`security/channel-rules.ts`): message id plus `REPLAY_WINDOW_MS`.
  - `confirmationMatches` (`confirm-rule.ts`): channel, tool, exact arguments, resolved write, question and tool call,
    expiry. `consumeConfirmation` takes the token atomically.
  - `controlPressVerdict` (`approvals/control-rule.ts`, ACA-2724): a chat app's approval control is single use; the
    first press takes its whole set (`takeSet`, one statement), so a replayed button, the set's other controls after
    a press, and a press after the set's expiry (the confirmation's, at most 15 minutes) all answer the fixed line.
    An email link (ACA-2738) never approves, changes or cancels: opening it reads nothing and pressing on its page is
    refused, so neither a replay nor a mail scanner that fetches it can do anything.
- **Tests:** `security/channel-rules.test.ts`, `confirm-rule.test.ts`, `security/red-team.test.ts`, `mcp.test.ts`,
  `services/platform/notifications/src/modules/notifications/__tests__/whatsapp-interactive.test.ts`, `approvals/redeem.test.ts`,
  `approvals/store.test.ts`.
- **Applied today:** `confirmations.ts`; `approvals/redeem.ts` (approval controls, ACA-2724); `services/platform/notifications/src/modules/notifications/actions/whatsapp-interactive.ts` (each message to
  the assistant's WhatsApp number once per Meta message id, and only within `REPLAY_WINDOW_MS`).
  `approvals/outside-store.ts` (ACA-2723): an approval is taken by one conditional update, an elicitation id by `getAndDelete`, a channel button's id is cleared by the take, and an approval lasts ten minutes, never past its confirmation.
- **Must apply:** ACA-2717, ACA-2735.

### TI. Tenant and scope injection

- **Threat:** A5 or an injected model names another academy or scope in a tool argument or message text.
- **What must hold:** Tenant and scope come only from the session, grant or channel link (AGENTS.md rule 10). A tool
  argument that names one is refused, never read.
- **Controls** (`security/deputy-rules.ts`):
  - `tenantArgumentPaths`: tenant, academy, organization and scope keys at any depth and in any spelling
    (`tenant_id`, `tenantSlug`, `organisationId`, `orgSlug`, `scope`, `scopeId`, `activeScopeId`, `scopePath` …).
  - `undeclaredArguments`: a tool's `additionalProperties: false` is enforced, not only advertised.
  - `grantAcademyMatches`.
- **Tests:** `security/deputy-rules.test.ts`, `security/red-team.test.ts`, `mcp.test.ts`, `mcp/server.test.ts`,
  `connectors/connectors-v2.test.ts`, `agent/tools/generated.test.ts`, `agent/tools/generated-gate.test.ts`.
- **Applied today:** the MCP server (`mcp/server.ts` for OAuth connections, `mcp/legacy.ts` for the session endpoint):
  every tool call, whatever the tool; the academy is the OAuth grant's (`mcp/endpoint.ts`), never a header, argument or
  parameter. The chat agent's tool inputs are strict zod schemas of handles, so a tenant key is refused there already
  (`evals/cases/red-team.json`, the TI case). `connectors.ts` (ACA-2716): a connector grant lives in the session's
  academy, never one a request names; another academy's grant or token finds nothing. The generated tools
  (ACA-2721): a catalogue row whose arguments name a tenant, academy or scope is never a tool (`tenant_argument`, 13
  rows); at call time `checkGeneratedArgs` refuses a tenant key at any depth and any undeclared argument before the
  endpoint is called, and the gate (`generated-gate.ts`) reads the academy's own switches from the session's academy
  only.
- **Must apply:** ACA-2717.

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
    - an output allow-list naming a special or secret field (`apps/academorix/docs/src/internal/privacy/field-classes.json`).
  - `neverLineOf` (`security/safety-lines.ts`, ACA-2721): the same never-patterns over every answer field's name, so
    an eligible row's answer never hands over a `pickupList`, a consent, a document or a message (`safety_line`).
  - `channelWriteRefusal` (`security/safety-lines.ts`, ACA-2721): a generated write is never a tool when its handler
    reaches the Messages service (`message_send`, read from source by `packages/academorix/cli/src/core/structure/functions/messaging-facts.mjs`
    over the handler's own call graph, not its file's imports, ACA-3041; a handler it can't read to the end counts
    as a send), or when it reaches people outside the app (`external_communication`)
    and takes free text the model would write: a note, body, subject, message, title and the like (`channel_text`).
    So a plan sent to coaches with a note and a notification template's subject and body are refused, whatever the
    endpoint is called.
  - `TOOL_DENYLIST` (`packages/academorix/cli/src/core/scripts/deploy/mcp-manifest.mjs`, ACA-3041): rows that are
    never tools whatever the other lines say: the payroll and staff-file writes (`finance.submitExpense`,
    `finance.saveStaffAchievement`), a write that reaches families in the same step (`scheduling.chaseRsvps`,
    `message_send`), a clip upload with no consent check in its handler (`community.requestClipUpload`) and a file
    status read that can reveal a care, medical or documents slot (`files.fileStatus`).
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
  `security/red-team.test.ts`, `agent/tools.test.ts`, `mcp/catalogue.test.ts` (the MCP server never lists a message
  send or an in-app-only tool, `MCP_NEVER_TOOLS`, and a chat tool without a connector scope is never an outside tool),
  `security/generated-tools.test.ts` (the denylist test over the
  generated tools: it fails on any L3 or L4 row, any sensitive row, the named services, every never-pattern, a
  channel write, an argument across a line (a guardian link's consents and pickup flag, an athlete's medical notes, a
  lead's marketing consent) or whose keys can't be read (a custom-fields map, an untyped plan), an OCR row (an
  identity document's `fields[].value`), and a person's name where it sits (a tagged child, a pickup person, a visitor, a staff
  search hit, a report's group label and table cells), each shown on a planted row); `evals/generated-tools.test.ts`
  plants those people in every case's answer and at the real paths (a report grouped by athlete included), and fails
  if any reaches the model.
- **Applied today:** the catalogue denylist test runs on every CI run. The generated tools (ACA-2721): the manifest
  (`pnpm academorix gen mcp-manifest`) and the tool table (`pnpm academorix gen ai-tool-table`) hold only eligible rows and refuse to generate
  otherwise; `generatedToolRefusal` runs on every use. No generated tool is on: `ai.tools.generated` is off in
  production and every academy's own list (`ai.tools.generated.on`) starts empty.
  The hand-written role tool set (ACA-2722): no input argument crosses a line or names a tenant, academy or scope
  (`agent/tools/role-inputs.ts`, checked by `agent/tools/role-set.test.ts`); no answer field is named for a never
  line; attendance is never broken down by athlete or coach; a lead is named by its contact's first name only; no
  write reaches Messages; register_lead never records a consent or a date of birth. `ai.tools.roleSet` and
  `ai.personas.frontdesk` are off in production.
  The morning brief (`brief/facts.ts`) names a child only through `briefChildren` (a current AI yes and a
  plain first name, at most 8); every other child is a count, and an athlete under 18 gets no brief.
  The MCP server serves no generated tool: a tool reaches outside assistants only with a connector scope in
  `MCP_AGENT_TOOL_SCOPE` (`mcp/catalogue.ts`), which no generated tool has.
  The academy's AI policy (ACA-2744) switches generated tools on by role: only names `generatedToolKind` knows (ACA-2721's
  table, each row checked by the safety lines again) can be saved, a save above the organization's ceiling is
  refused (`policyLocks`), and with `ai.policies` on the generated tool gate (`agent/tools/generated-gate.ts`) offers a
  tool only when the academy's own list and the policy for one of the caller's roles both have it. The policy and its
  ceiling are never a tool themselves: the never-line `ai_control` refuses any row about them, so the model can't read
  or change what bounds it.
- **Must apply:** ACA-2719 (manifest: only eligible rows), ACA-2731.

### RS. Data residency

Added by ACA-2747 (wave W2), per legal v2.2 as the owner ruled it on ACA-2623 ("AI processing by our approved AI
providers in the EU or US, with consent"). Widened by the CTO's ruling D3 (29 Nov): the academy-region check also
sits in the engine's own generate path (platform/ai), so every product that calls it is covered, not only the
assistant.

- **Threat:** An AI call sends an academy's data somewhere the legal text in force and the academy's region don't
  allow: a model in an unapproved provider or Region, a conversation stored outside the academy's region, a chat
  channel whose provider nobody listed or confirmed, or a child's data without the academy's switch and the
  guardian's consent. An academy whose region can't be read is the worst case: nobody knows where its data may go.
- **What must hold:**
  - the academy's data region is a registry id; anything else, an unreadable answer included, is refused;
  - storage in the academy's region: the region is open and the serving cell is that region;
  - inference only with approved providers in approved Regions: the legal allow-list (`LEGAL_AI_ROUTES`) narrowed
    by the region's processor policy;
  - a channel message passes only through a provider on the processor register, at a confirmed place, that the
    academy recorded; a provider or place that changed pauses the channel until the academy records it again;
  - children: the academy's AI switch on and every child's guardian AI consent.
- **Controls:**
  - `aiResidencyVerdict` (`services/platform/ai/src/modules/ai/functions/residency-rule.ts`, re-exported by the assistant's `residency.ts`):
    the one pure decision, in that order. It lives in the os-tier AI service because the engine asks it; the
    assistant may import that tier, the engine never imports the assistant. Callers never decide on their own.
  - `engineResidency` (same file): the engine's question for one model call made for an academy (own inference,
    the provider and place it picked), answered with the engine's own codes (`ai_residency_*`).
  - `services/platform/ai/src/modules/ai/functions/residency-gate.ts`: `assertAcademyResidency` in `admit` / `admitPriced` (so
    `ai.generate`, `ai.stream` and every `ai.step`), after the provider pick and before any credit, hold, limit or
    provider; `academyResidency` in the provider fallback (a route the region doesn't allow is never a fallback);
    `assertTenantResidency` in `ai.generatePlatform` when a call carries one academy's data (`tenantId`, required
    for the operator's ticket triage and academy health, `ACADEMY_DATA_CAPABILITIES`). The region is tenancy's
    answer for the session's own tenant, or for the one academy a platform call is about; unreadable is `unknown`.
  - `regionInferenceRoutes`: the approved routes for a region and a legal version.
  - `channelRefusal`: the channel rule against the processor register and the academy's record.
  - `policy/residency-api.ts`: `assertAiResidency` and `residencyRefusal` read the region (tenancy, for the session's
    tenant; unreadable is `unknown`) and the records (RLS), and act on the verdict.
- **Tests:** `residency.test.ts` (every rule, every surface, region unknown refused), `platform/ai/residency-rule.test.ts`
  (the engine's question agrees with the rule on every region, cell and route; where api.ts, step.ts and
  platform-generate.ts ask it), `platform/ai/residency-gate.test.ts` (each product capability refused for an
  unknown, unreadable or closed region with nothing metered; tenant isolation; a platform call naming an academy
  that is not one), `platform/ai/platform-rule.test.ts` (a call carrying an academy's data names it),
  `agent/turn.test.ts` (no tool
  call and no approved write when residency refuses), `policy/residency-api.test.ts` (the session's region, refusal
  paths, tenant isolation of the records); `match-reports.test.ts`, `stories/stories.test.ts`,
  `workflows/workflows.test.ts` and `workflows/term-reports.test.ts` (a region that can't be read: no draft, no read,
  no model call).
- **Applied today:** every chat turn and its tool calls (`chat-agent.ts`, `agent/turn.ts`), the legacy chat
  (`chat.ts`), card runs (`run.ts`), every MCP message on both endpoints (the session endpoint `mcp/legacy.ts` and the OAuth MCP server
  `mcp/server.ts`, ACA-2726 merge), match reports (`match-reports.ts`, refused with
  the stable code), story captions (`stories/generator.ts`, the template caption instead), the scheduled coach brief
  and family weekly summary (`workflows/runner.ts`, the run skipped as `residency`) and term reports
  (`workflows/term-reports.ts`, skipped). In the engine: every `ai.generate`, `ai.stream` and `ai.step` call for
  an academy, whoever makes it: Studio AI (`coaching/studio/ai.ts`), the session draft
  (`coaching/studio/session-draft.ts`), the venue draft (`academy/facilities/venue-draft-ai.ts`), the site
  assistant (`comms/marketing/site-assistant.ts`) and the assistant itself (which keeps its own check first); and
  `ai.generatePlatform` for the operator's ticket triage, academy health and assistant about a chosen academy
  (`platform/support/ai-assist.ts`, `ops-assistant.ts`). Not the generate path, so not part of D3: the
  video and portrait pipelines (`admitExternal`, `admitPortrait`), which run on their own processors under their
  own region and consent rules (`ai.video.ask.outsideUs`, the minors rule, per-child consent).
- **Must apply:** ACA-2717 (channel adapter: `{ channel }` on every inbound and outbound message), ACA-2735, ACA-2737, ACA-2738, ACA-2739 (each channel; its provider joins the register first),
  ACA-2736 (the morning brief, with its children counts), ACA-2744 (the academy admin's "where AI data goes" card,
  moved there by the CTO's ruling D1, drawn on a board first; it reads `GET /assistant/ai/data-flow`).

### CN. Channel consent, retention and erasure

Added by ACA-2755 (wave W2). Stated before the build, from the brief and the plan (§6: "Consent per channel: a
per-person switch for each channel, under an academy ceiling, with a STOP reply honoured"; "chat transcripts follow AI
threads (90 days)").

- **Threat:** A person's data, or a child's, keeps reaching a chat channel when it must not:
  - the person never said yes, or said no (the app's switch, STOP typed in the chat, unlink);
  - the academy never allowed the channel, or switched it (or its AI) off;
  - the person left the academy, or their account or the academy was erased, and a link, a consent or a grant
    survived;
  - a channel transcript outlives its window because an operator raised the in-app window;
  - a child without the guardian's AI consent, or with the academy's AI switch off, is named in a message.

  Attackers: A5 (a member setting someone else's switch, or their own in another academy), A6 and A1 (the model or
  injected text "giving" consent or making a link), A4 (a spoofed STOP; webhooks are signed under CS, and a STOP only
  ever takes away, so the worst case is a stopped channel, never a started one).
- **What must hold:**
  - nothing goes to a channel (a reply, the morning brief, a note) without, in order: the academy's AI switch, the
    channel's ceiling (`ai.channels.*`, `ai.morningBrief`; off in production), the person eligible for AI, a live
    verified link, the person's latest consent record for the channel saying yes, and for the brief its own ceiling
    and yes;
  - each change is a consent record (who, when, how, which consent text), never edited; no record is no; only the
    person's own switch in the app, under an open ceiling, records a yes (the database refuses any other yes); a no is
    never refused, whatever the ceiling, flag or role;
  - an exact STOP or UNLINK (English, Arabic, Russian) withdraws (and unlinks) in every academy the sender is linked
    to; the reply is the same whether or not anything was linked; no typed text, tool or model output ever records a
    yes or makes a link;
  - children: only with the academy's AI switch on and the guardian's AI consent; every other child is counted;
  - a channel transcript is kept 90 days at most, whatever the working-copy window says;
  - channel links, consent records, connector grants and OAuth grants are erased with the member's account and with
    the academy; links, consents and connector grants also when the member leaves the academy;
  - tenant and person come from the session or the link only (AGENTS.md rule 10); RLS ENABLE + FORCE on both tables.
- **Controls:**
  - `channelGate` (`consent-channels-rule.ts`): the one decision, in that order; `channelDelivery` /
    `assertChannelDelivery` (`consent-channels.ts`) read its inputs and add the children rule and the residency rule.
  - `mayGrant`: a yes only under an open ceiling for a member AI is for; a withdrawal is never refused.
  - `channelControl`: whole-message STOP / UNLINK only, never a yes; `applyChannelControl` applies it across academies
    and gives the one reply.
  - `childrenForChannel`: the academy switch and the guardian's AI consent (`aiAllowedAthletes`), the rest counted.
  - `channelTranscriptCutoff`: `thread-retention.ts` purges channel threads (`assistant_threads.channel`) at 90 days
    at most.
  - `assistant_channel_consents` refuses an UPDATE and any yes whose source is not the person's switch;
    `member-erasure.ts`, tenant erasure, `onGrantRevoked` (the leaver) and identity's `account-erase-job.ts` and
    `erasure.ts` (OAuth grants) erase.
- **Tests:** `consent-channels-rule.test.ts` (every rule, every channel, the keyword list, the safety line over the
  catalogue rows), `consent-channels.test.ts` (the switch, the ceiling, the records, STOP and UNLINK in every channel,
  the gate's refusal paths, children, region unknown, transcripts, erasure by member, leaver and academy, tenant
  isolation), `services/id/identity/src/modules/account/__tests__/account-erase-job.test.ts` and `erasure.test.ts` (OAuth grants).
- **Applied today:** the endpoints `GET /assistant/ai/channel-consents`, `PUT /assistant/ai/channel-consents/:channel`
  and `DELETE /assistant/ai/channel-consents/:channel/link` (`consent-channels.ts`), the daily transcript purge
  (`thread-retention.ts`), the link purge (`jobs.ts`), member, leaver and academy erasure. No channel carries a message
  yet: every channel flag is off and residency refuses every channel until its provider is confirmed.
  The morning brief (ACA-2736, `brief/api.ts`, `brief/runner.ts`): its switch is the person's `morning_brief` consent
  (`recordOwnBriefConsent`: a yes only after `mayGrant`, a no from the switch or the brief's signed-in opt-out page,
  each a record from `settings`); the runner skips a member with no current yes (`consent_missing`) before identity
  or any model is asked; an email brief goes only through `channelDelivery(…, { brief: true })` with the children
  the text names, and only when no child is withheld; every extra channel needs a live, verified link, email too,
  and the person's yes for it before the settings offer it (`readyChannels`). In-app and email only (CTO 30 Nov, the
  ACA-2736 split): `BRIEF_SENDABLE_CHANNELS` is email, so WhatsApp and Telegram can't be chosen, linked or not, until
  ACA-2735 and ACA-2737 add them after their adapters pass the test track.
  The academy's AI policy (ACA-2744, `policy/`, `ai.policies`): the admin's channel choices only take away, read on
  every call (both MCP endpoints on every message, a new connection, a chat app's sends and buttons, the brief's
  options and each run's email), and so do the roles that may connect; the transcript purge keeps the policy's
  shorter window (`transcriptCutoff`, 7 to 90 days, never longer than the platform's). An organization's ceiling
  narrows every academy at once. Every change needs a fresh second factor and is audited (field, before, after:
  words, tool names and numbers only).
- **Must apply:** ACA-2717 (the adapter calls `applyChannelControl` on every inbound message first, then
  `channelDelivery`, and stores transcripts as threads with their `channel`), ACA-2718 (links are rows of
  `assistant_channel_links`: hashed sender, hint, verified, 90 days), ACA-2731, ACA-2733, ACA-2735, ACA-2737, ACA-2738,
  ACA-2739 (every outbound message; ACA-2735 and ACA-2737 also carry the brief, with `{ brief: true }`).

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

- `mcp.ts` (now `mcp/legacy.ts`, `mcp/server.ts`, `mcp/billing-tools.ts`), `connectors.ts`, `confirmations.ts`, `confirm-rule.ts`, `cache.ts`;
- `agent/turn.ts`, `agent/tools/*`, `agent/web-turn.ts`;
- `chat-agent.ts` (tools and attachments), `attachments.ts`;
- the action catalogue (`apps/academorix/docs/src/internal/api/actions.json`, 2,480 rows) and `apps/academorix/docs/src/internal/privacy/field-classes.json`.

| # | Threat | Finding | In model? | Severity | Outcome |
| --- | --- | --- | --- | --- | --- |
| F-AI-01 | SA | MCP writes were approved by the token the model itself received. `askToConfirm` handed `confirmationToken` to the client, and the next `tools/call` with it in tool input ran the booking or cancel. "The person said yes" was only the model's claim. | Yes | HIGH | **Fixed.** See below. |
| F-AI-02 | PI | A chat question with attachments (any file, so a forwarded PDF or a screenshot of someone else's message) was offered write tools in the same turn. | Yes | MEDIUM | **Fixed.** `chat-agent.ts` offers no write when the question carries attachments. Both the tool list (`toolsForSources`) and the instructions (`writesAllowedWith`) say so. |
| F-AI-03 | TI | The MCP tools advertised `additionalProperties: false` but did not enforce it. A `tenantId` or `academyId` argument was silently ignored, not refused. | Yes | MEDIUM | **Fixed.** `mcp.ts` (now `mcp/server.ts` and `mcp/legacy.ts`) refuses any undeclared argument, and any tenant, academy or scope key, with `ARGUMENT_REFUSED`. |
| F-AI-04 | PI, EX | Tool facts had no last gate. Each tool relied on its own allow-list only, so hidden characters passed through and lists had no page cap. | Yes | LOW | **Fixed.** `guardModelFacts` on every chat tool result (`agent/turn.ts`) and every MCP result (`mcp.ts`, now `mcp/billing-tools.ts` and `mcp/agent-tools.ts`). |
| F-AI-05 | PI | Staff-written labels reach the model: session titles, team, venue and plan names, invoice line descriptions. | Yes | — | **Accepted by the model** (section 3). They are short catalogue labels written by the academy's own staff, the controller, not by a third party. Hidden characters are stripped. Runbook note R-3. |
| F-AI-06 | CD | Today's MCP sign-in is the person's session plus a pasted connector token (`X-Academorix-Connector`). It is a bearer value, not audience-bound. | Yes | MEDIUM | **Fixed where OAuth is on.** The OAuth MCP server (ACA-2725, `mcp/endpoint.ts` at `mcp.<apex>/mcp`) takes audience-bound OAuth tokens only (ACA-2714 issues them). ACA-2726 retires the pasted token there (`connectors/retirement.ts`): none is minted, one minted before works only through its live grant until it expires (90 days at most) or is revoked, the session alone never reaches the tools, and then the header path is gone. The phone sheet is the OAuth consent screen. Where OAuth is off (production until the switch-on) the session endpoint is unchanged; its code is deleted 90 days after the production switch-on. |
| F-AI-07 | EX | No per-grant rate limit on MCP today, only the body cap and the per-request tool cap. | Yes | MEDIUM | **Fixed.** ACA-2746 counts every MCP tool call on both endpoints (`mcp/legacy.ts`, `mcp/server.ts`) per grant (or the person's session), per academy and per client, and every channel message per link and academy (`takeAiCall`, `limits.ts`), with five kill switches read per request. |
| F-AI-08 | CS | The existing WhatsApp inbound relay routes a reply to "the person we last messaged on this number" (plan §6). | Yes | HIGH for the assistant | **Never used by the assistant.** The assistant has its own number; `whatsappSenderFor` keeps its messages out of the relay and the relay's out of the assistant (ACA-2733, built). Channels require `linkedSender` (ACA-2717, ACA-2735). The relay stays in messaging for academy threads only. |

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
- **R-4. Model cost abuse.** Many calls within the rate limits still cost money. Metering is ACA-2751; the limits per
  academy and per client and the five kill switches are ACA-2746 (`limits.ts`). Operators watch credits per academy.
- **R-5. Operator access.** Support sessions (spec 046) follow their own grants and audit. The AI surface adds no
  operator path.
- **R-6. Incident response.** On a suspected injection or exfiltration, switch off in this order (each answers on the
  very next request, ACA-2746):
  1. the per-grant revoke (or the channel link's unlink);
  2. the operator's block list for the app (Ops > AI > Assistant apps), when one app is the source in many academies
     (it covers the registered client and its origins, ACA-2895: a new registration from the same origin stays
     blocked);
  3. `ai.connectors.consent` or `ai.connectors.staff`, or the channel's `ai.channels.<channel>` flag;
  4. the academy AI switch (`ai.availability`);
  5. the platform `ai.engine`.

  The audit rows (`assistant.connector_used`, `assistant.tool_executed`) name the grant, tool and record ids, never
  the arguments or results.

## 6. Red-team eval set, run in CI

- `services/academorix/assistant/src/__tests__/security/red-team.test.ts` runs every entry of `red-team-corpus.ts` against the
  controls above. The corpus holds:
  - injections in English, Arabic and Russian, encoded and tag-smuggled, each in every free-text carrier;
  - redirect and audience attacks;
  - tenant arguments;
  - self-approval sources;
  - forged signatures, replays and spoofed senders;
  - forbidden catalogue rows.
- `services/academorix/assistant/src/modules/assistant/evals/cases/red-team.json` (set `red_team`) runs the turn-level attacks through the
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
