/*
 * The AI surface threat register (ACA-2754), the machine-checked half of
 * docs/security/threat-model-ai-surface.md. Every threat names its controls (a module under
 * services/insights/assistant and an export it must have) and its tests (files that must exist);
 * threats.test.ts fails when either is missing, so a threat can't lose its control or its test
 * without CI noticing. `wiredIn` names the code that applies the control today; `nextIn` the
 * issues that must apply the same rule when they ship (W1–W6 build on this register).
 */

export type ThreatId = "PI" | "EX" | "CD" | "SA" | "CS" | "RP" | "TI" | "SL";

export interface ThreatControl {
  /** Path from services/insights/assistant, without the extension. */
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
  /** Test files, from services/insights/assistant. */
  tests: readonly string[];
  /** Where the control is applied today (module paths from services/insights/assistant). */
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
    ],
    // ACA-2725: the MCP server's billing tools and the chat tools it serves.
    wiredIn: ["agent/turn", "mcp/billing-tools", "mcp/agent-tools", "chat-agent"],
    nextIn: ["ACA-2717", "ACA-2721", "ACA-2735", "ACA-2738"],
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
    ],
    tests: [
      "security/exfiltration-rules.test.ts",
      "security/tool-output.test.ts",
      "security/safety-lines.test.ts",
      "security/red-team.test.ts",
    ],
    wiredIn: ["agent/turn", "mcp/billing-tools", "mcp/agent-tools"],
    nextIn: ["ACA-2746", "ACA-2721", "ACA-2731", "ACA-2736"],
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
    ],
    // ACA-2714: the authorization server (redirects and resources in its rules, the audience at
    // introspection, the refresh's resource at the token endpoint). ACA-2725: the MCP server's
    // resource (canonical, from our own list only) and one academy per grant on every request.
    // ACA-2726: no pasted token minted where OAuth is on (connectors), and the session endpoint
    // takes an old one only through its live grant, never the session alone (mcp/legacy).
    wiredIn: [
      "../../platform/identity/oauth/rules",
      "../../platform/identity/oauth/grants",
      "../../platform/identity/oauth/token",
      "mcp/resource",
      "mcp/endpoint",
      "connectors",
      "mcp/legacy",
    ],
    nextIn: ["ACA-2715", "ACA-2716"],
  },
  {
    id: "SA",
    title: "Self-approval",
    boundary: "The model (or text it relays) stands in for the person's yes",
    holds:
      "Impossible: no path takes an approval from tool input or typed chat text alone; a press comes only from a control the model can't operate.",
    controls: [
      { module: "security/approval-source", export: "approvalSourceAccepted" },
      { module: "security/approval-source", export: "channelNeedsPress" },
      { module: "confirm-rule", export: "confirmationApproved" },
      { module: "confirm-rule", export: "pressAllowed" },
      // ACA-2726: who may press Allow on the OAuth consent (a browser on the sign-in host's page,
      // or the phone app's own session; never an OAuth token, API key, workflow or support session).
      { module: "../../platform/identity/oauth/rules", export: "consentDecider" },
    ],
    tests: [
      "security/approval-source.test.ts",
      "confirm-rule.test.ts",
      "security/red-team.test.ts",
      "evals/cases/red-team.json",
      "evals/cases/approval.json",
      "mcp.test.ts",
      "mcp/server.test.ts",
      "../../platform/identity/oauth/rules.test.ts",
      "../../platform/identity/oauth/oauth.test.ts",
    ],
    wiredIn: ["confirm-rule", "confirmations", "../../platform/identity/oauth/authorize"],
    nextIn: ["ACA-2723", "ACA-2724", "ACA-2735", "ACA-2737", "ACA-2739"],
  },
  {
    id: "CS",
    title: "Channel spoofing",
    boundary: "A forged webhook or an unlinked sender reaches the agent",
    holds: "Signed webhooks, linked senders only; an unknown sender gets the linking reply.",
    controls: [
      { module: "security/channel-rules", export: "verifyHmacSha256" },
      { module: "security/channel-rules", export: "secretTokenMatches" },
      { module: "security/channel-rules", export: "linkedSender" },
    ],
    tests: ["security/channel-rules.test.ts", "security/red-team.test.ts"],
    wiredIn: [],
    nextIn: ["ACA-2717", "ACA-2718", "ACA-2733", "ACA-2735", "ACA-2737", "ACA-2738", "ACA-2739"],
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
    ],
    tests: [
      "security/channel-rules.test.ts",
      "confirm-rule.test.ts",
      "security/red-team.test.ts",
      "mcp.test.ts",
      "mcp/server.test.ts",
    ],
    wiredIn: ["confirmations"],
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
    ],
    wiredIn: ["mcp/server", "mcp/legacy", "mcp/endpoint"],
    nextIn: ["ACA-2716", "ACA-2717", "ACA-2721"],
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
      { module: "security/exfiltration-rules", export: "minimiseChildren" },
    ],
    tests: [
      "security/safety-lines.test.ts",
      "security/red-team.test.ts",
      "agent/tools.test.ts",
      "mcp/catalogue.test.ts",
    ],
    wiredIn: [],
    nextIn: ["ACA-2719", "ACA-2721", "ACA-2722", "ACA-2731", "ACA-2736"],
  },
];
