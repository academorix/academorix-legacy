import {
  DEFAULT_AI_POLICY,
  DEFAULT_AI_POLICY_CEILING,
  parseAiPolicy,
  parseAiPolicyCeiling,
  type AiPolicy,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ceilingWire,
  chatPolicyVerdict,
  effectivePolicy,
  generatedToolKind,
  generatedToolsWire,
  policyLocks,
  POLICY_TOOLS,
  policyWire,
  transcriptCutoff,
} from "../../modules/ai_consent/functions/policy/rules";

/*
 * The server's pure parts of the AI policy (ACA-2744): tool names are read against the catalogue
 * list only, the ceiling only takes away, and the transcript cutoff is only ever shortened.
 */

const read = POLICY_TOOLS.find((t) => t.kind === "read");
const act = POLICY_TOOLS.find((t) => t.kind === "approved_act");

describe("generatedToolKind", () => {
  it("knows every listed tool and nothing else", () => {
    for (const t of POLICY_TOOLS) expect(generatedToolKind(t.name)).toBe(t.kind);
    for (const n of ["", "made_up_tool", "medical_card", "export_everything", "__proto__"])
      expect(generatedToolKind(n)).toBeNull();
  });

  it("the list has reads and approved acts", () => {
    expect(read).toBeDefined();
    expect(act).toBeDefined();
  });
});

describe("effectivePolicy and policyLocks", () => {
  const chosen = (): AiPolicy =>
    parseAiPolicy({
      ...DEFAULT_AI_POLICY,
      tools: [{ role: "coach", tools: [read?.name ?? "x_read", act?.name ?? "x_act", "made_up"] }],
    });

  it("drops a tool the catalogue does not list, even with no ceiling", () => {
    const e = effectivePolicy(chosen(), parseAiPolicyCeiling(DEFAULT_AI_POLICY_CEILING));
    expect(e.tools[0]?.tools).not.toContain("made_up");
    expect(policyLocks(chosen(), parseAiPolicyCeiling(DEFAULT_AI_POLICY_CEILING))).toEqual([
      "tools.coach.made_up",
    ]);
  });

  it("a reads-only ceiling keeps the read and drops the act", () => {
    const c = parseAiPolicyCeiling({ ...DEFAULT_AI_POLICY_CEILING, generatedTools: "reads" });
    const e = effectivePolicy(chosen(), c);
    expect(e.tools).toEqual([{ role: "coach", tools: [read?.name] }]);
  });
});

describe("transcriptCutoff", () => {
  const now = new Date("2026-11-29T00:00:00Z");
  const days = (n: number) => new Date(now.getTime() - n * 86_400_000);

  it("no policy: the platform window", () => {
    expect(transcriptCutoff(days(90), now, null)).toEqual(days(90));
  });

  it("a shorter policy wins over a longer window", () => {
    expect(transcriptCutoff(days(365), now, 30)).toEqual(days(30));
    expect(transcriptCutoff(days(90), now, 7)).toEqual(days(7));
  });

  it("never lengthened: a shorter window wins over a longer policy", () => {
    expect(transcriptCutoff(days(7), now, 90)).toEqual(days(7));
  });

  it("a number outside the range is held to it", () => {
    expect(transcriptCutoff(days(365), now, 1)).toEqual(days(7));
    expect(transcriptCutoff(days(365), now, 400)).toEqual(days(90));
  });
});

describe("wire shapes", () => {
  it("copy the domain shapes field for field", () => {
    expect(policyWire(DEFAULT_AI_POLICY)).toEqual(DEFAULT_AI_POLICY);
    expect(ceilingWire(DEFAULT_AI_POLICY_CEILING)).toEqual(DEFAULT_AI_POLICY_CEILING);
    expect(generatedToolsWire()).toHaveLength(POLICY_TOOLS.length);
    expect(Object.keys(generatedToolsWire()[0] ?? {}).sort()).toEqual(["kind", "name", "service"]);
  });
});

describe("chatPolicyVerdict (THE chat-channel gate, ACA-2744)", () => {
  const closed: AiPolicy = {
    ...DEFAULT_AI_POLICY,
    channels: { ...DEFAULT_AI_POLICY.channels, telegram: false, email: true },
    connectRoles: ["owner"],
  };

  it("ai.policies off: nothing is narrowed", () => {
    expect(chatPolicyVerdict(null, "telegram", [], false)).toBeNull();
    expect(chatPolicyVerdict(null, "whatsapp", ["coach"], true)).toBeNull();
  });

  it("a channel the policy switched off refuses every message and send, the brief too", () => {
    expect(chatPolicyVerdict(closed, "telegram", ["owner"], false)).toBe("channel_off");
    expect(chatPolicyVerdict(closed, "telegram", ["owner"], true)).toBe("channel_off");
  });

  it("a conversation needs a role that may connect; the brief keeps to its own roles", () => {
    expect(chatPolicyVerdict(closed, "email", ["coach"], false)).toBe("role_cannot_connect");
    expect(chatPolicyVerdict(closed, "email", [], false)).toBe("role_cannot_connect");
    expect(chatPolicyVerdict(closed, "email", ["coach", "owner"], false)).toBeNull();
    expect(chatPolicyVerdict(closed, "email", ["coach"], true)).toBeNull();
  });
});
