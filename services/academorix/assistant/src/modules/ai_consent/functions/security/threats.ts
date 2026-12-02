/*
 * The AI surface threat register (ACA-2754), the machine-checked half of
 * apps/academorix/docs/src/internal/security/threat-model-ai-surface.md. Every threat names its controls (a module under
 * services/academorix/assistant and an export it must have) and its tests (files that must exist);
 * threats.test.ts fails when either is missing, so a threat can't lose its control or its test
 * without CI noticing. `wiredIn` names the code that applies the control today; `nextIn` the
 * issues that must apply the same rule when they ship (W1–W6 build on this register).
 */

export type ThreatId = "PI" | "EX" | "CD" | "SA" | "CS" | "RP" | "TI" | "SL" | "RS" | "CN";

export interface ThreatControl {
  /** Path from services/academorix/assistant, without the extension. */
  module: string;
  /** An export of that module the control is. */
  export: string;
}

export interface Threat {
  id: ThreatId;
  title: string;
  /** The trust boundary the attacker crosses. */
  boundary: string;
  /** What must hold (the doc's wording). */
  holds: string;
  controls: readonly ThreatControl[];
  /** Test files, from services/academorix/assistant. */
  tests: readonly string[];
  /** Where the control is applied today (module paths from services/academorix/assistant). */
  wiredIn: readonly string[];
  /** Issues that must apply the same control when they ship. */
  nextIn: readonly string[];
}

export const THREATS: readonly Threat[] = [
  {
    id: "PI",
    title: "Prompt injection",
    boundary: "Text written by someone else reaches the model",
    holds:
      "Tool results carry no free text written by others; untrusted content never shares a turn with write tools.",
    controls: [
      { module: "security/tool-output", export: "guardModelFacts" },
      { module: "security/tool-output", export: "withoutHiddenCharacters" },
      { module: "security/turn-sources", export: "toolsForSources" },
      { module: "security/turn-sources", export: "chatTurnSources" },
    ],
    tests: [
      "security/tool-output.test.ts",
      "security/turn-sources.test.ts",
      "security/red-team.test.ts",
      "evals/cases/red-team.json",
      "evals/generated-tools.test.ts",
    ],
    // ACA-2725: the MCP server's billing tools and the chat tools it serves. ACA-2721: every
    // generated tool's answer passes its allow-list, then guardModelFacts.
    wiredIn: [
      "agent/turn",
      "mcp/billing-tools",
      "mcp/agent-tools",
      "chat-agent",
      "agent/tools/generated",
    ],
    nextIn: ["ACA-2717", "ACA-2735", "ACA-2738"],
  },
  {
    id: "EX",
    title: "Exfiltration",
    boundary: "A result leaves through an outside assistant's own web or email tools",
    holds:
      "Field allow-lists, pages of at most 50 rows, no exports, 60 calls a minute and 2,000 a day per grant or link; children minimised.",
    controls: [
      { module: "security/tool-output", export: "PAGE_ROWS" },
      { module: "security/tool-output", export: "guardModelFacts" },
      { module: "security/exfiltration-rules", export: "rateVerdict" },
      { module: "security/exfiltration-rules", export: "effectiveRateLimits" },
      { module: "security/exfiltration-rules", export: "minimiseChildren" },
      { module: "security/exfiltration-rules", export: "contactDetailsIn" },
      { module: "security/safety-lines", export: "toolRowRefusal" },
      // ACA-2736: the morning brief's facts are rebuilt from an allow-list (counts, local times,
      // consented first names) and its text never carries a contact detail.
      { module: "brief/rules", export: "briefFacts" },
      { module: "brief/rules", export: "briefTextProblems" },
      // ACA-2746: the counts per grant / link, academy and client, and the five kill switches.
      { module: "policy/limits-rule", export: "takeAiCall" },
      { module: "policy/limits-rule", export: "aiKillVerdict" },
      { module: "policy/limits-rule", export: "mcpLimitSubject" },
      { module: "policy/limits-rule", export: "AI_KILL_MESSAGE" },
      { module: "security/tool-output", export: "outputAllowList" },
      { module: "security/tool-output", export: "fieldPathRefusal" },
      { module: "security/tool-output", export: "pickAllowed" },
    ],
    tests: [
      "security/exfiltration-rules.test.ts",
      "security/tool-output.test.ts",
      "security/safety-lines.test.ts",
      "security/red-team.test.ts",
      "brief/rules.test.ts",
      "brief/brief.test.ts",
      "policy/limits-rule.test.ts",
      "policy/limits-load.test.ts",
      "limits.test.ts",
      "security/generated-tools.test.ts",
      "evals/generated-tools.test.ts",
    ],
    // ACA-2721: each generated tool's output allow-list and the page cap.
    wiredIn: [
      "agent/turn",
      "brief/runner",
      "mcp/billing-tools",
      "mcp/agent-tools",
      "mcp/legacy",
      "mcp/server",
      "limits",
      "consent-channels-rule",
      "agent/tools/generated",
    ],
    nextIn: ["ACA-2731"],
  },
  {
    id: "CD",
    title: "Confused deputy",
    boundary: "A token, redirect or grant is used for a resource or academy it was not given for",
    holds:
      "Audience-bound tokens (RFC 8707), no token passthrough, exact redirect URIs, one academy per grant.",
    controls: [
      { module: "security/deputy-rules", export: "audienceMatches" },
      { module: "security/deputy-rules", export: "canonicalResource" },
      { module: "security/deputy-rules", export: "noTokenPassthrough" },
      { module: "security/deputy-rules", export: "redirectUriAllowed" },
      { module: "security/deputy-rules", export: "grantAcademyMatches" },
      // ACA-2726: the pasted connector token (a bearer bound to no audience) retired where OAuth is on.
      { module: "connectors/retirement", export: "legacyMcpPath" },
      { module: "connectors/retirement", export: "mayMintPastedToken" },
      // ACA-2715: the academy's (and its organization's) sign-in policy on the consent and on
      // every use: single sign-on where the realm requires it, its lifetime and idle timeout.
      { module: "../../platform/identity/oauth/realm-rules", export: "consentRealmVerdict" },
      { module: "../../platform/identity/oauth/realm-rules", export: "ssoRequiredHere" },
      { module: "../../platform/identity/oauth/realm-rules", export: "realmUseRefusal" },
      { module: "../../platform/identity/oauth/realm-rules", export: "tokenLifetimes" },
    ],
    tests: [
      "security/deputy-rules.test.ts",
      "security/red-team.test.ts",
      "../../platform/identity/oauth/rules.test.ts",
      "../../platform/identity/oauth/oauth.test.ts",
      "mcp/resource.test.ts",
      "mcp/server.test.ts",
      "connectors/retirement-rule.test.ts",
      "connectors/retirement.test.ts",
      "connectors/connectors-v2.test.ts",
      "../../platform/identity/oauth/realm-rules.test.ts",
      "../../platform/identity/oauth/sso-step-up.test.ts",
    ],
    // ACA-2714: the authorization server (redirects and resources in its rules, the audience at
    // introspection, the refresh's resource at the token endpoint). ACA-2725: the MCP server's
    // resource (canonical, from our own list only) and one academy per grant on every request.
    // ACA-2716: one academy per connector grant (each use and each revoke checks the grant's
    // academy against the session's). ACA-2715: the consent judges the session by the realm's
    // policy (authorize), every use judges the grant again (standing) and the token endpoint caps
    // lifetimes by it (token). ACA-2726: no pasted token minted where OAuth is on (connectors), and
    // the session endpoint takes an old one only through its live grant, never the session alone
    // (mcp/legacy).
    wiredIn: [
      "../../platform/identity/oauth/rules",
      "../../platform/identity/oauth/grants",
      "../../platform/identity/oauth/token",
      "mcp/resource",
      "mcp/endpoint",
      "connectors",
      "mcp/legacy",
      "../../platform/identity/oauth/authorize",
      "../../platform/identity/oauth/standing",
    ],
    nextIn: [],
  },
  {
    id: "SA",
    title: "Self-approval",
    boundary: "The model (or text it relays) stands in for the person's yes",
    holds:
      "Impossible: no path takes an approval from tool input or typed chat text alone; a press comes only from a control the model can't operate.",
    controls: [
      // ACA-2744: the academy's AI policy decides which approval sources count (app_only and off:
      // a press in the app only), and ACA-2723 reads the stricter of its own mode and the policy.
      {
        module: "../../../packages/academorix/domain/src/ai-policy",
        export: "aiPolicyApprovalSourceAllowed",
      },
      {
        module: "../../../packages/academorix/domain/src/ai-policy",
        export: "stricterApprovalMode",
      },
      { module: "security/approval-source", export: "approvalSourceAccepted" },
      { module: "security/approval-source", export: "channelNeedsPress" },
      { module: "confirm-rule", export: "confirmationApproved" },
      { module: "confirm-rule", export: "pressAllowed" },
      // ACA-2724: approval controls in chat apps (typed text never approves; one press per set).
      { module: "approvals/control-rule", export: "approvalSourceForPress" },
      { module: "approvals/control-rule", export: "controlPressVerdict" },
      // ACA-2726: who may press Allow on the OAuth consent (a browser on the sign-in host's page,
      // or the phone app's own session; never an OAuth token, API key, workflow or support session).
      { module: "../../platform/identity/oauth/rules", export: "consentDecider" },
      // ACA-2715: the person proves a fresh factor themselves before a grant that can act, and at
      // the press on a write the academy's policy marks; nothing the client sends counts.
      { module: "../../platform/identity/oauth/realm-rules", export: "consentStepUp" },
      { module: "../../platform/identity/oauth/realm-rules", export: "writePressRefusal" },
    ],
    tests: [
      "../../../packages/academorix/domain/src/ai-policy.test.ts",
      "policy/policy.test.ts",
      "security/approval-source.test.ts",
      "confirm-rule.test.ts",
      "security/red-team.test.ts",
      "evals/cases/red-team.json",
      "evals/cases/approval.json",
      "mcp.test.ts",
      "approvals/control-rule.test.ts",
      "approvals/redeem.test.ts",
      "approvals/store.test.ts",
      "agent/turn.test.ts",
      "mcp/server.test.ts",
      "../../platform/identity/oauth/rules.test.ts",
      "../../platform/identity/oauth/oauth.test.ts",
      "../../platform/identity/oauth/realm-rules.test.ts",
      "../../platform/identity/oauth/sso-step-up.test.ts",
      "agent/tools/generated.test.ts",
    ],
    wiredIn: [
      "policy/store",
      "approvals/outside-store",
      "confirm-rule",
      "confirmations",
      "approvals/redeem",
      "../../platform/identity/oauth/authorize",
      "../../platform/identity/oauth/grants",
    ],
    nextIn: ["ACA-2723", "ACA-2735", "ACA-2737", "ACA-2738", "ACA-2739"],
  },
  {
    id: "CS",
    title: "Channel spoofing",
    boundary: "A forged webhook or an unlinked sender reaches the agent",
    holds:
      "Signed webhooks, linked senders only; an unknown sender gets the linking reply. The assistant's WhatsApp sender is never the academy messaging number, and neither sender's message reaches the other.",
    controls: [
      { module: "security/channel-rules", export: "verifyHmacSha256" },
      { module: "security/channel-rules", export: "secretTokenMatches" },
      { module: "security/channel-rules", export: "linkedSender" },
      { module: "security/channel-rules", export: "whatsappSenderFor" },
      // ACA-2718: linking proves the chat both ways (sign-in link, code typed back), the phone
      // against the verified one, and steps up after 12 idle hours and before writes.
      { module: "channels/link-rule", export: "checkCode" },
      { module: "channels/link-rule", export: "phoneCheck" },
      { module: "channels/link-rule", export: "stepUpNeed" },
    ],
    tests: [
      "security/channel-rules.test.ts",
      "security/red-team.test.ts",
      "../../platform/notifications/whatsapp-interactive.test.ts",
      "channels/link-rule.test.ts",
      "channels/link-scan.test.ts",
      "channels/brain.test.ts",
    ],
    wiredIn: ["../../platform/notifications/whatsapp", "channels/link"],
    nextIn: ["ACA-2717", "ACA-2735", "ACA-2737", "ACA-2738", "ACA-2739"],
  },
  {
    id: "RP",
    title: "Replay",
    boundary: "A captured message, approval or token is sent again",
    holds:
      "Each inbound message once and only inside five minutes; every approval id single use, bound to the previewed write, 15 minutes.",
    controls: [
      { module: "security/channel-rules", export: "replayVerdict" },
      { module: "confirm-rule", export: "confirmationMatches" },
      // ACA-2724: a chat app's approval control is single use. ACA-2738: an email link never
      // redeems (redeemControl refuses an email press before anything is read).
      { module: "approvals/control-rule", export: "controlPressVerdict" },
      { module: "approvals/redeem", export: "redeemControl" },
    ],
    tests: [
      "security/channel-rules.test.ts",
      "confirm-rule.test.ts",
      "security/red-team.test.ts",
      "mcp.test.ts",
      "../../platform/notifications/whatsapp-interactive.test.ts",
      "approvals/redeem.test.ts",
      "approvals/store.test.ts",
      "mcp/server.test.ts",
      "agent/tools/generated.test.ts",
    ],
    wiredIn: [
      "confirmations",
      "../../platform/notifications/whatsapp-interactive",
      "approvals/redeem",
    ],
    nextIn: ["ACA-2717", "ACA-2723", "ACA-2735"],
  },
  {
    id: "TI",
    title: "Tenant and scope injection",
    boundary: "A tool argument or message text names another academy or scope",
    holds:
      "Tenant and scope come only from the session, grant or channel link (AGENTS.md rule 10); a tool argument naming one is refused.",
    controls: [
      { module: "security/deputy-rules", export: "tenantArgumentPaths" },
      { module: "security/deputy-rules", export: "undeclaredArguments" },
      { module: "security/deputy-rules", export: "grantAcademyMatches" },
    ],
    tests: [
      "security/deputy-rules.test.ts",
      "security/red-team.test.ts",
      "mcp.test.ts",
      "mcp/server.test.ts",
      "connectors/connectors-v2.test.ts",
      "agent/tools/generated.test.ts",
      "agent/tools/generated-gate.test.ts",
    ],
    // ACA-2716: a connector grant's academy is the session's, never a request field. ACA-2721: a
    // generated tool refuses a tenant key at any depth and any undeclared argument.
    wiredIn: ["mcp/server", "mcp/legacy", "mcp/endpoint", "connectors", "agent/tools/generated"],
    nextIn: ["ACA-2717"],
  },
  {
    id: "SL",
    title: "Safety lines",
    boundary: "A catalogue row or channel message carries what must never be AI-reachable",
    holds:
      "L3/L4 never tools; medical, safeguarding, message bodies, pickup, documents and signatures, payroll and bank, exports, sensitive rows and special or secret fields never tools or channel content; a child with no AI consent counted only.",
    controls: [
      { module: "security/safety-lines", export: "toolRowRefusal" },
      { module: "security/safety-lines", export: "NEVER_TOOL_SERVICES" },
      { module: "security/safety-lines", export: "neverLineOf" },
      { module: "security/safety-lines", export: "channelWriteRefusal" },
      { module: "security/safety-lines", export: "argumentLines" },
      { module: "security/safety-lines", export: "toolInputRefusal" },
      { module: "security/exfiltration-rules", export: "minimiseChildren" },
      // ACA-2736: the morning brief names a child only with a current AI yes; the rest are counted.
      { module: "brief/rules", export: "briefChildren" },
      { module: "agent/tools/generated", export: "generatedToolRefusal" },
      // ACA-2744: only the safety lines' tools can be switched on by role, a ceiling only takes
      // away, and the Assistant's own controls are never a tool (`ai_control`).
      { module: "policy/rules", export: "generatedToolKind" },
      { module: "policy/rules", export: "policyLocks" },
    ],
    tests: [
      "policy/rules.test.ts",
      "security/safety-lines.test.ts",
      "security/red-team.test.ts",
      "agent/tools.test.ts",
      "brief/rules.test.ts",
      "mcp/catalogue.test.ts",
      "security/generated-tools.test.ts",
    ],
    // ACA-2721: the safety lines again over every generated tool on every use.
    wiredIn: ["brief/facts", "agent/tools/generated", "policy/api"],
    nextIn: ["ACA-2719", "ACA-2722", "ACA-2731"],
  },
  {
    id: "RS",
    title: "Data residency",
    boundary:
      "An AI call sends an academy's data to a place the legal text and its region don't allow",
    holds:
      "Storage in the academy's region; inference only with approved providers in approved Regions, checked by the engine on every model call made for an academy whoever the caller is; a channel only through a provider on the register, at a confirmed place, recorded by the academy; children only with the academy switch and the guardian's consent; an unknown region is refused.",
    controls: [
      { module: "residency", export: "aiResidencyVerdict" },
      { module: "residency", export: "regionInferenceRoutes" },
      { module: "residency", export: "channelRefusal" },
      // CTO ruling D3 (29 Nov): the engine's generate path asks the same rule for every caller.
      { module: "../../platform/ai/residency-rule", export: "engineResidency" },
    ],
    tests: [
      "residency.test.ts",
      "agent/turn.test.ts",
      "policy/residency-api.test.ts",
      "match-reports.test.ts",
      "stories/stories.test.ts",
      "workflows/workflows.test.ts",
      "workflows/term-reports.test.ts",
      "../../platform/ai/residency-rule.test.ts",
      "../../platform/ai/residency-gate.test.ts",
      "../../platform/ai/platform-rule.test.ts",
    ],
    wiredIn: [
      "policy/residency-api",
      "match-reports",
      "stories/generator",
      "workflows/runner",
      "workflows/term-reports",
      "../../platform/ai/residency-gate",
    ],
    // Both MCP endpoints (mcp/legacy.ts, mcp/server.ts) ask policy/residency-api `residencyRefusal`
    // on every message but ping (the ACA-2726 merge brought the ACA-2725 server under it).
    // ACA-2744: the academy admin's "where AI data goes" card (moved there by the CTO, D1).
    nextIn: ["ACA-2717", "ACA-2735", "ACA-2736", "ACA-2737", "ACA-2738", "ACA-2739", "ACA-2744"],
  },
  {
    id: "CN",
    title: "Channel consent, retention and erasure",
    boundary:
      "A person's or a child's data keeps reaching a chat channel after a no, beyond the academy's ceiling, after they left or were erased",
    holds:
      "Nothing reaches a channel without the academy's AI switch and the channel's ceiling, a live link and the person's latest yes; only the person's own switch records a yes, STOP and unlink only take away; children only with the academy switch and the guardian's AI consent; transcripts at most 90 days; links, consents and grants erased with the member, the leaver and the academy.",
    controls: [
      { module: "consent-channels-rule", export: "channelGate" },
      { module: "consent-channels-rule", export: "mayGrant" },
      { module: "consent-channels-rule", export: "channelControl" },
      { module: "consent-channels-rule", export: "childrenForChannel" },
      { module: "consent-channels-rule", export: "channelTranscriptCutoff" },
      // ACA-2744: the academy's policy may keep transcripts for less (7 to 90 days), never more.
      { module: "policy/rules", export: "transcriptCutoff" },
    ],
    tests: [
      "policy/rules.test.ts",
      "policy/policy.test.ts",
      "consent-channels-rule.test.ts",
      "consent-channels.test.ts",
      "brief/rules.test.ts",
      "brief/brief.test.ts",
    ],
    // ACA-2736: brief/api records the brief's switch as its consent after `mayGrant`; brief/runner
    // reads that consent and sends email only through consent-channels' channelDelivery.
    wiredIn: ["consent-channels", "thread-retention", "brief/api"],
    nextIn: [
      "ACA-2717",
      "ACA-2718",
      "ACA-2731",
      "ACA-2733",
      "ACA-2735",
      "ACA-2737",
      "ACA-2738",
      "ACA-2739",
    ],
  },
];
