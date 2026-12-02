import { AI_PERMISSION_IDS, type AiPermissionId } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { agentInstructions } from "../../chat/functions/instructions.function";
import { profileOf } from "../../chat/functions/profile.function";
import { toolsFor } from "../functions";
import {
  chatToolOf,
  NO_PERSONAS,
  PERSONA_KEYS,
  ROLE_SET_TOOL_NAMES,
  ROLE_TOOL_SET,
  type PersonaKey,
} from "../functions/names.function";

/*
 * Who is offered the role tool set (ACA-2722), decided on the server from the caller's own grants
 * and flags, never from a client field. Refusal paths (threat R-6, SL): the switch off, the
 * persona's flag off, writes off, the person's AI permissions without the tool's permission, an
 * athlete under 18. A guardian never gets a staff tool. Every tool still calls its owning service
 * AS THE CALLER (each test here builds the tools without calling them).
 */

type Caller = AuthData & { tenantID: string; userID: string };

function caller(...roles: string[]): Caller {
  return {
    userID: "usr_a",
    displayName: "Test Caller",
    personID: null,
    method: "session_cookie",
    sessionID: null,
    tenantID: "tnt_a",
    activeScopePath: null,
    grants: roles.map((role, i) => ({
      id: `grt_${i}`,
      role,
      permission: null,
      scopePath: "t.academy",
      conditions: [],
      startsAt: null,
      expiresAt: null,
    })),
    grantedPaths: ["t.academy"],
    permissions: [],
    grantsVersion: 1,
  };
}

const ALL_ON: Record<PersonaKey, boolean> = {
  coach: true,
  family: true,
  athlete: true,
  owner: true,
  finance: true,
  frontdesk: true,
};
const ROLE_SET = new Set<string>(PERSONA_KEYS.flatMap((k) => [...ROLE_SET_TOOL_NAMES[k]]));

const names = (
  a: Caller,
  o: {
    roleSet?: boolean;
    personas?: Readonly<Record<PersonaKey, boolean>>;
    writes?: boolean;
    allowed?: ReadonlySet<AiPermissionId> | null;
    minor?: boolean;
  } = {},
) =>
  toolsFor(a, profileOf(a, { minorAthlete: o.minor === true }), o.writes ?? true, {
    personas: o.personas ?? ALL_ON,
    roleSet: o.roleSet ?? true,
    allowed: o.allowed ?? null,
  }).map((t) => t.name);

describe("the role tool set is offered by role (ACA-2722)", () => {
  it("each role of the plan's table is offered its whole row", () => {
    const rows: [string, readonly string[]][] = [
      ["owner", ROLE_TOOL_SET.owner],
      ["front_desk", ROLE_TOOL_SET.frontdesk],
      ["finance", ROLE_TOOL_SET.finance],
      ["coach", ROLE_TOOL_SET.coach],
      ["guardian", ROLE_TOOL_SET.guardian],
    ];
    for (const [role, row] of rows) {
      const offered = new Set(names(caller(role)));
      // Facilities tools also need facilities.view (checked when they run, not here).
      for (const n of row)
        expect({ role, n, offered: offered.has(chatToolOf(n)) }).toEqual({
          role,
          n,
          offered: true,
        });
    }
  });

  it("the switch off removes every role tool set tool and nothing else", () => {
    const everyone = caller("owner", "front_desk", "finance", "coach", "guardian");
    const on = names(everyone);
    const off = names(everyone, { roleSet: false });
    expect(on.filter((n) => !off.includes(n)).sort()).toEqual([...ROLE_SET].sort());
    expect(off.filter((n) => ROLE_SET.has(n))).toEqual([]);
  });

  it("a persona's flag off removes its role tools even with the switch on", () => {
    const everyone = caller("owner", "front_desk", "finance", "coach");
    for (const k of PERSONA_KEYS) {
      const off = names(everyone, { personas: { ...ALL_ON, [k]: false } });
      for (const n of ROLE_SET_TOOL_NAMES[k]) expect(off, `${k}: ${n}`).not.toContain(n);
    }
    expect(names(everyone, { personas: NO_PERSONAS }).filter((n) => ROLE_SET.has(n))).toEqual([]);
  });

  it("a guardian, an adult athlete and an athlete under 18 never get a staff role tool", () => {
    for (const a of [caller("guardian"), caller("athlete")])
      for (const n of ROLE_SET) expect(names(a), n).not.toContain(n);
    expect(names(caller("athlete", "owner"), { minor: true })).toEqual([]);
  });

  it("writes off: no book_trial, register_lead or mark_attendance; the reads stay", () => {
    const desk = names(caller("front_desk", "coach"), { writes: false });
    for (const w of ["book_trial", "register_lead", "mark_attendance"])
      expect(desk).not.toContain(w);
    expect(desk).toContain("todays_sessions");
  });

  it("the person's AI permissions narrow the role tools like every other tool", () => {
    const withoutLeads = new Set(
      AI_PERMISSION_IDS.filter((p) => p !== "leads.act" && p !== "attendance.mark"),
    );
    const n = names(caller("front_desk", "coach"), { allowed: withoutLeads });
    for (const w of ["book_trial", "register_lead", "mark_attendance"]) expect(n).not.toContain(w);
    expect(n).toContain("trials_today");
  });

  it("each role tool goes only to its own persona's role", () => {
    expect(names(caller("finance"))).not.toContain("today_overview");
    expect(names(caller("owner"))).not.toContain("book_trial");
    expect(names(caller("coach"))).not.toContain("payment_status");
    expect(names(caller("front_desk"))).not.toContain("mark_attendance");
  });

  it("a revoked grant takes its role tools away on the next question", () => {
    // The tools are worked out from the session's grants on every question: no grant, no tool.
    const before = names(caller("front_desk", "coach"));
    for (const n of ROLE_SET_TOOL_NAMES.frontdesk) expect(before).toContain(n);
    const after = names(caller("coach"));
    for (const n of ROLE_SET_TOOL_NAMES.frontdesk) expect(after, n).not.toContain(n);
    expect(after).toContain("mark_attendance");
    expect(names(caller()).filter((n) => ROLE_SET.has(n))).toEqual([]);
  });
});

describe("the role tool set's instructions", () => {
  it("add a line per persona only while the switch is on", () => {
    const profile = profileOf(caller("front_desk"));
    const on = agentInstructions({
      locale: "en",
      profile,
      writes: true,
      personas: ["frontdesk"],
      roleSet: true,
    });
    const off = agentInstructions({ locale: "en", profile, writes: true, personas: ["frontdesk"] });
    expect(on).toContain("register_lead");
    expect(off).not.toContain("register_lead");
    expect(on).toContain("never record a consent");
  });
});
