import { describe, expect, it } from "vitest";

import {
  AI_POLICY_CHANNELS,
  AI_POLICY_ROLES,
  AI_POLICY_TRANSCRIPT_MAX_DAYS,
  AI_POLICY_TRANSCRIPT_MIN_DAYS,
  AiPolicyUnreadableError,
  DEFAULT_AI_POLICY,
  DEFAULT_AI_POLICY_CEILING,
  aiPolicyAboveCeiling,
  aiPolicyApprovalSourceAllowed,
  aiPolicyBriefFor,
  aiPolicyChannelOn,
  aiPolicyMayConnect,
  aiPolicyPatchEmpty,
  aiPolicyRolesOf,
  aiPolicyToolOn,
  aiPolicyToolsFor,
  applyAiPolicyCeiling,
  applyAiPolicyPatch,
  diffAiPolicy,
  diffAiPolicyCeiling,
  parseAiPolicy,
  parseAiPolicyCeiling,
  stricterApprovalMode,
  validateAiPolicy,
  validateAiPolicyCeiling,
  type AiApprovalMode,
  type AiGeneratedToolKind,
  type AiPolicy,
  type AiPolicyCeiling,
} from "../ai-policy";

/*
 * The academy's AI policy (ACA-2744): the stored shape is checked strictly, a ceiling only ever
 * takes away, a save above the ceiling is listed (never trimmed silently), and each decision the
 * server makes on every call reads the effective policy only.
 */

const KINDS: Record<string, AiGeneratedToolKind> = {
  team_list: "read",
  session_list: "read",
  book_trial: "approved_act",
};
const kindOf = (name: string): AiGeneratedToolKind | null =>
  (Object.hasOwn(KINDS, name) ? KINDS[name] : undefined) ?? null;

const policy = (over: Partial<AiPolicy> = {}): AiPolicy => ({
  ...parseAiPolicy(DEFAULT_AI_POLICY),
  ...over,
});
const ceiling = (over: Partial<AiPolicyCeiling> = {}): AiPolicyCeiling => ({
  ...parseAiPolicyCeiling(DEFAULT_AI_POLICY_CEILING),
  ...over,
});

describe("validateAiPolicy / parseAiPolicy", () => {
  it("accepts the default and keeps it unchanged", () => {
    expect(validateAiPolicy(DEFAULT_AI_POLICY)).toBeNull();
    expect(parseAiPolicy(DEFAULT_AI_POLICY)).toEqual(DEFAULT_AI_POLICY);
  });

  it("the default takes nothing away today's switches allow, except opt-in channels and tools", () => {
    expect(DEFAULT_AI_POLICY.channels).toEqual({
      mcp: true,
      whatsapp: false,
      telegram: false,
      email: false,
      apple: false,
    });
    expect(DEFAULT_AI_POLICY.connectRoles).toEqual([...AI_POLICY_ROLES]);
    expect(DEFAULT_AI_POLICY.tools).toEqual([]);
    expect(DEFAULT_AI_POLICY.approvalMode).toBe("elicitation_or_app");
    expect(DEFAULT_AI_POLICY.brief).toEqual({ enabled: true, roles: [...AI_POLICY_ROLES] });
    expect(DEFAULT_AI_POLICY.transcriptDays).toBe(90);
  });

  it("refuses every malformed part", () => {
    const bad: unknown[] = [
      null,
      [],
      "x",
      { ...DEFAULT_AI_POLICY, extra: true },
      { ...DEFAULT_AI_POLICY, channels: { ...DEFAULT_AI_POLICY.channels, sms: true } },
      { ...DEFAULT_AI_POLICY, channels: { mcp: true } },
      { ...DEFAULT_AI_POLICY, channels: { ...DEFAULT_AI_POLICY.channels, mcp: "yes" } },
      { ...DEFAULT_AI_POLICY, connectRoles: ["medical"] },
      { ...DEFAULT_AI_POLICY, connectRoles: "owner" },
      { ...DEFAULT_AI_POLICY, tools: [{ role: "coach", tools: ["Drop Table"] }] },
      { ...DEFAULT_AI_POLICY, tools: [{ role: "dsl", tools: ["team_list"] }] },
      {
        ...DEFAULT_AI_POLICY,
        tools: [
          { role: "coach", tools: ["team_list"] },
          { role: "coach", tools: ["session_list"] },
        ],
      },
      {
        ...DEFAULT_AI_POLICY,
        tools: [{ role: "coach", tools: Array.from({ length: 201 }, (_, i) => `tool_${i}`) }],
      },
      { ...DEFAULT_AI_POLICY, approvalMode: "model" },
      { ...DEFAULT_AI_POLICY, brief: { enabled: "yes", roles: [] } },
      { ...DEFAULT_AI_POLICY, brief: { enabled: true, roles: ["viewer"] } },
      { ...DEFAULT_AI_POLICY, transcriptDays: 6 },
      { ...DEFAULT_AI_POLICY, transcriptDays: 91 },
      { ...DEFAULT_AI_POLICY, transcriptDays: 30.5 },
      { ...DEFAULT_AI_POLICY, transcriptDays: 365 },
    ];
    for (const v of bad) {
      expect(validateAiPolicy(v)).not.toBeNull();
      expect(() => parseAiPolicy(v)).toThrow(AiPolicyUnreadableError);
    }
  });

  it("a saved closed policy that no longer reads is refused, never the open default", () => {
    // An academy saved MCP off, owners only and approvals off; later the stored shape gains a part
    // and loses a channel (or the row is broken). Reading it must not give MCP on, every role and
    // elicitation approvals back.
    const closed = {
      ...DEFAULT_AI_POLICY,
      channels: { ...DEFAULT_AI_POLICY.channels, mcp: false },
      connectRoles: ["owner"],
      approvalMode: "off",
      brief: { enabled: false, roles: [] },
      transcriptDays: 7,
    };
    expect(parseAiPolicy(closed).channels.mcp).toBe(false);
    const fewerChannels = { mcp: false, whatsapp: false, telegram: false, email: false };
    for (const unreadable of [
      { ...closed, futurePart: { on: true } },
      { ...closed, channels: { ...closed.channels, sms: false } },
      { ...closed, channels: fewerChannels },
      { ...closed, approvalMode: "app_or_push" },
    ]) {
      let thrown: unknown = null;
      try {
        parseAiPolicy(unreadable);
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(AiPolicyUnreadableError);
      expect(thrown instanceof AiPolicyUnreadableError ? thrown.part : null).toBe("policy");
    }
  });

  it("normalises roles and tools: fixed order, no repeats, empty roles dropped", () => {
    const p = parseAiPolicy({
      ...DEFAULT_AI_POLICY,
      connectRoles: ["coach", "owner", "coach"],
      tools: [
        { role: "coach", tools: ["team_list", "book_trial", "team_list"] },
        { role: "admin", tools: [] },
      ],
    });
    expect(p.connectRoles).toEqual(["owner", "coach"]);
    expect(p.tools).toEqual([{ role: "coach", tools: ["book_trial", "team_list"] }]);
  });

  it("the transcript range is 7 to 90 days, both ends allowed", () => {
    expect(AI_POLICY_TRANSCRIPT_MIN_DAYS).toBe(7);
    expect(AI_POLICY_TRANSCRIPT_MAX_DAYS).toBe(90);
    for (const d of [7, 30, 90])
      expect(validateAiPolicy({ ...DEFAULT_AI_POLICY, transcriptDays: d })).toBeNull();
  });
});

describe("validateAiPolicyCeiling / parseAiPolicyCeiling", () => {
  it("no ceiling allows everything", () => {
    expect(validateAiPolicyCeiling(DEFAULT_AI_POLICY_CEILING)).toBeNull();
    expect(DEFAULT_AI_POLICY_CEILING.connectRoles).toEqual([...AI_POLICY_ROLES]);
    for (const c of AI_POLICY_CHANNELS) expect(DEFAULT_AI_POLICY_CEILING.channels[c]).toBe(true);
  });

  it("refuses every malformed part, and never reads one as no ceiling", () => {
    const bad: unknown[] = [
      null,
      { ...DEFAULT_AI_POLICY_CEILING, generatedTools: "all" },
      { ...DEFAULT_AI_POLICY_CEILING, approvalMode: "never" },
      { ...DEFAULT_AI_POLICY_CEILING, brief: "on" },
      { ...DEFAULT_AI_POLICY_CEILING, transcriptDaysMax: 120 },
      { ...DEFAULT_AI_POLICY_CEILING, connectRoles: ["root"] },
      { ...DEFAULT_AI_POLICY_CEILING, other: 1 },
    ];
    for (const v of bad) {
      expect(validateAiPolicyCeiling(v)).not.toBeNull();
      expect(() => parseAiPolicyCeiling(v)).toThrow(AiPolicyUnreadableError);
    }
  });

  it("a saved tight ceiling that no longer reads is refused, never lifted", () => {
    const tight = {
      channels: { mcp: false, whatsapp: false, telegram: false, email: false, apple: false },
      connectRoles: ["owner"],
      generatedTools: "off",
      approvalMode: "off",
      brief: false,
      transcriptDaysMax: 7,
    };
    expect(parseAiPolicyCeiling(tight).channels.mcp).toBe(false);
    const fewerChannels = { mcp: false, whatsapp: false, telegram: false, email: false };
    for (const unreadable of [
      { ...tight, futurePart: "x" },
      { ...tight, channels: { ...tight.channels, sms: false } },
      { ...tight, channels: fewerChannels },
      { ...tight, generatedTools: "everything" },
    ]) {
      let thrown: unknown = null;
      try {
        parseAiPolicyCeiling(unreadable);
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(AiPolicyUnreadableError);
      expect(thrown instanceof AiPolicyUnreadableError ? thrown.part : null).toBe("ceiling");
    }
  });
});

describe("applyAiPolicyPatch", () => {
  it("changes only the parts named and validates the whole", () => {
    const r = applyAiPolicyPatch(DEFAULT_AI_POLICY, {
      channels: { whatsapp: true },
      transcriptDays: 30,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.policy.channels.whatsapp).toBe(true);
    expect(r.policy.channels.mcp).toBe(true);
    expect(r.policy.transcriptDays).toBe(30);
    expect(r.policy.connectRoles).toEqual(DEFAULT_AI_POLICY.connectRoles);
  });

  it("refuses a patch that makes the policy invalid", () => {
    expect(applyAiPolicyPatch(DEFAULT_AI_POLICY, { transcriptDays: 365 }).ok).toBe(false);
    expect(applyAiPolicyPatch(DEFAULT_AI_POLICY, { approvalMode: "model_says_yes" }).ok).toBe(
      false,
    );
    expect(applyAiPolicyPatch(DEFAULT_AI_POLICY, { connectRoles: ["medical"] }).ok).toBe(false);
  });

  it("an empty patch is noticed", () => {
    expect(aiPolicyPatchEmpty({})).toBe(true);
    expect(aiPolicyPatchEmpty({ transcriptDays: 30 })).toBe(false);
    expect(aiPolicyPatchEmpty({ approvalMode: "app_only" })).toBe(false);
  });
});

describe("applyAiPolicyCeiling: only takes away", () => {
  const chosen = policy({
    channels: { mcp: true, whatsapp: true, telegram: true, email: true, apple: true },
    connectRoles: ["owner", "admin", "coach", "guardian"],
    tools: [
      { role: "coach", tools: ["book_trial", "team_list", "unknown_tool"] },
      { role: "admin", tools: ["session_list"] },
    ],
    approvalMode: "elicitation_or_app",
    brief: { enabled: true, roles: ["owner"] },
    transcriptDays: 90,
  });

  it("no ceiling keeps the choice, minus tools the catalogue does not list", () => {
    const e = applyAiPolicyCeiling(chosen, DEFAULT_AI_POLICY_CEILING, kindOf);
    expect(e.channels).toEqual(chosen.channels);
    expect(e.tools).toEqual([
      { role: "coach", tools: ["book_trial", "team_list"] },
      { role: "admin", tools: ["session_list"] },
    ]);
  });

  it("each part of a ceiling narrows the effective policy", () => {
    const c = ceiling({
      channels: { mcp: true, whatsapp: false, telegram: true, email: false, apple: false },
      connectRoles: ["owner", "admin"],
      generatedTools: "reads",
      approvalMode: "app_only",
      brief: false,
      transcriptDaysMax: 30,
    });
    const e = applyAiPolicyCeiling(chosen, c, kindOf);
    expect(e.channels).toEqual({
      mcp: true,
      whatsapp: false,
      telegram: true,
      email: false,
      apple: false,
    });
    expect(e.connectRoles).toEqual(["owner", "admin"]);
    expect(e.tools).toEqual([
      { role: "coach", tools: ["team_list"] },
      { role: "admin", tools: ["session_list"] },
    ]);
    expect(e.approvalMode).toBe("app_only");
    expect(e.brief.enabled).toBe(false);
    expect(e.transcriptDays).toBe(30);
  });

  it("generated tools off in the ceiling leaves no tool at all", () => {
    expect(applyAiPolicyCeiling(chosen, ceiling({ generatedTools: "off" }), kindOf).tools).toEqual(
      [],
    );
  });

  it("never widens: a stricter academy choice survives a loose ceiling", () => {
    const strict = policy({
      channels: { mcp: false, whatsapp: false, telegram: false, email: false, apple: false },
      connectRoles: [],
      approvalMode: "app_only",
      brief: { enabled: false, roles: [] },
      transcriptDays: 7,
    });
    const e = applyAiPolicyCeiling(strict, DEFAULT_AI_POLICY_CEILING, kindOf);
    expect(e.channels).toEqual(strict.channels);
    expect(e.connectRoles).toEqual([]);
    expect(e.approvalMode).toBe("app_only");
    expect(e.brief.enabled).toBe(false);
    expect(e.transcriptDays).toBe(7);
  });
});

describe("aiPolicyAboveCeiling", () => {
  it("lists every part a choice exceeds, unknown tools included", () => {
    const chosen = policy({
      channels: { mcp: true, whatsapp: true, telegram: false, email: false, apple: false },
      connectRoles: ["coach"],
      tools: [{ role: "coach", tools: ["book_trial", "made_up"] }],
      approvalMode: "elicitation_or_app",
      brief: { enabled: true, roles: ["owner"] },
      transcriptDays: 60,
    });
    const locks = aiPolicyAboveCeiling(
      chosen,
      ceiling({
        channels: { mcp: true, whatsapp: false, telegram: false, email: false, apple: false },
        connectRoles: ["owner"],
        generatedTools: "reads",
        approvalMode: "app_only",
        brief: false,
        transcriptDaysMax: 30,
      }),
      kindOf,
    ).map((l) => l.field);
    expect(locks).toEqual([
      "channels.whatsapp",
      "connectRoles.coach",
      "tools.coach.book_trial",
      "tools.coach.made_up",
      "approvalMode",
      "brief",
      "transcriptDays",
    ]);
  });

  it("nothing above no ceiling but tools the catalogue does not list", () => {
    expect(aiPolicyAboveCeiling(DEFAULT_AI_POLICY, DEFAULT_AI_POLICY_CEILING, kindOf)).toEqual([]);
    expect(
      aiPolicyAboveCeiling(
        policy({ tools: [{ role: "owner", tools: ["export_everything"] }] }),
        DEFAULT_AI_POLICY_CEILING,
        kindOf,
      ),
    ).toEqual([{ field: "tools.owner.export_everything" }]);
  });
});

describe("aiPolicyRolesOf: from the member's own grants", () => {
  it("maps grant roles to policy roles in the fixed order", () => {
    expect(
      aiPolicyRolesOf([
        { role: "parent_guardian" },
        { role: "branch_manager" },
        { role: "head_coach" },
        { role: "coach" },
      ]),
    ).toEqual(["admin", "coach", "guardian"]);
  });

  it("medical, safeguarding, viewer and unknown roles map to nothing", () => {
    expect(
      aiPolicyRolesOf([{ role: "medical" }, { role: "dsl" }, { role: "viewer" }, { role: null }]),
    ).toEqual([]);
    expect(aiPolicyRolesOf([{ role: "__proto__" }, { role: "constructor" }])).toEqual([]);
  });
});

describe("decisions on every call", () => {
  const p = policy({
    channels: { mcp: false, whatsapp: true, telegram: false, email: true, apple: false },
    connectRoles: ["owner", "finance"],
    tools: [
      { role: "coach", tools: ["team_list"] },
      { role: "finance", tools: ["book_trial", "team_list"] },
    ],
    brief: { enabled: true, roles: ["owner", "coach"] },
  });

  it("channels", () => {
    expect(aiPolicyChannelOn(p, "mcp")).toBe(false);
    expect(aiPolicyChannelOn(p, "whatsapp")).toBe(true);
    expect(aiPolicyChannelOn(p, "apple")).toBe(false);
  });

  it("who may connect", () => {
    expect(aiPolicyMayConnect(p, ["finance"])).toBe(true);
    expect(aiPolicyMayConnect(p, ["coach", "guardian"])).toBe(false);
    expect(aiPolicyMayConnect(p, [])).toBe(false);
  });

  it("generated tools by role", () => {
    expect(aiPolicyToolsFor(p, ["coach"])).toEqual(["team_list"]);
    expect(aiPolicyToolsFor(p, ["coach", "finance"])).toEqual(["book_trial", "team_list"]);
    expect(aiPolicyToolsFor(p, ["guardian"])).toEqual([]);
    expect(aiPolicyToolOn(p, ["coach"], "book_trial")).toBe(false);
    expect(aiPolicyToolOn(p, ["finance"], "book_trial")).toBe(true);
  });

  it("approval mode: app_only and off accept only a press in the app; typed text never counts", () => {
    const anywhere = policy({ approvalMode: "elicitation_or_app" });
    const appOnly = policy({ approvalMode: "app_only" });
    const off = policy({ approvalMode: "off" });
    expect(aiPolicyApprovalSourceAllowed(off, "in_app_press")).toBe(true);
    expect(aiPolicyApprovalSourceAllowed(off, "out_of_band_push")).toBe(true);
    expect(aiPolicyApprovalSourceAllowed(off, "channel_button")).toBe(false);
    expect(aiPolicyApprovalSourceAllowed(off, "elicitation")).toBe(false);
    for (const s of ["in_app_press", "elicitation", "channel_button", "out_of_band_push"])
      expect(aiPolicyApprovalSourceAllowed(anywhere, s)).toBe(true);
    expect(aiPolicyApprovalSourceAllowed(appOnly, "in_app_press")).toBe(true);
    expect(aiPolicyApprovalSourceAllowed(appOnly, "out_of_band_push")).toBe(true);
    expect(aiPolicyApprovalSourceAllowed(appOnly, "channel_button")).toBe(false);
    expect(aiPolicyApprovalSourceAllowed(appOnly, "elicitation")).toBe(false);
    for (const s of ["tool_input", "chat_text", "model_text", "channel_text", ""]) {
      expect(aiPolicyApprovalSourceAllowed(anywhere, s)).toBe(false);
      expect(aiPolicyApprovalSourceAllowed(appOnly, s)).toBe(false);
      expect(aiPolicyApprovalSourceAllowed(off, s)).toBe(false);
    }
  });

  it("stricterApprovalMode: off over app_only over elicitation_or_app, either order", () => {
    const modes: readonly AiApprovalMode[] = ["elicitation_or_app", "app_only", "off"];
    for (const x of modes)
      for (const y of modes) {
        const s = stricterApprovalMode(x, y);
        expect(s).toBe(stricterApprovalMode(y, x));
        expect(s).toBe(modes[Math.max(modes.indexOf(x), modes.indexOf(y))]);
      }
  });

  it("morning brief", () => {
    expect(aiPolicyBriefFor(p, ["coach"])).toBe(true);
    expect(aiPolicyBriefFor(p, ["finance"])).toBe(false);
    expect(
      aiPolicyBriefFor(policy({ brief: { enabled: false, roles: ["owner"] } }), ["owner"]),
    ).toBe(false);
  });
});

describe("diffs for the audit", () => {
  it("names each changed part with short values only", () => {
    const after = policy({
      channels: { ...DEFAULT_AI_POLICY.channels, whatsapp: true },
      tools: [{ role: "coach", tools: ["team_list"] }],
      transcriptDays: 30,
    });
    expect(diffAiPolicy(DEFAULT_AI_POLICY, after)).toEqual([
      { field: "channels", before: "mcp", after: "mcp,whatsapp" },
      { field: "tools.coach", before: "none", after: "team_list" },
      { field: "transcriptDays", before: "90", after: "30" },
    ]);
    expect(diffAiPolicy(DEFAULT_AI_POLICY, DEFAULT_AI_POLICY)).toEqual([]);
  });

  it("caps a long tool list", () => {
    const many = Array.from({ length: 25 }, (_, i) => `tool_${String(i).padStart(2, "0")}`);
    const d = diffAiPolicy(DEFAULT_AI_POLICY, policy({ tools: [{ role: "admin", tools: many }] }));
    expect(d[0]?.after.endsWith("+5")).toBe(true);
  });

  it("ceiling diffs", () => {
    expect(
      diffAiPolicyCeiling(
        DEFAULT_AI_POLICY_CEILING,
        ceiling({ generatedTools: "off", brief: false }),
      ),
    ).toEqual([
      { field: "generatedTools", before: "reads_and_acts", after: "off" },
      { field: "brief", before: "true", after: "false" },
    ]);
  });
});
