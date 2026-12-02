import { AI_TOOL_PERMISSION } from "@academorix/domain";
import { CONCEPT_LINE } from "@academorix/venue";
import { describe, expect, it } from "vitest";

import type { AuthData } from "#lib/auth-data";
import { layoutClaims, checkDraft } from "../../capabilities/functions/checks.function";
import { profileOf } from "../../chat/functions/profile.function";
import { selectForRequest } from "../../chat/functions/tool-cap.function";
import { worldAdvice } from "../../assistant/evals/planner-world";
import { toolsFor } from "../functions";
import { AGENT_TOOL_NAMES } from "../functions/names.function";
import { plannerTools } from "../functions/planner.function";
import {
  ADVICE_READ_ONLY,
  NO_PLANNER_ACCESS,
  NO_PLAN_ON_SCREEN,
  adviceFacts,
  isPlannerPage,
  plannerAccessRefusal,
} from "../functions/planner-rule.function";

/*
 * Planner advice in the Assistant (ACA-1310): offered on a planner page only, read-only, staff-only; who may read is the
 * planner's own answer; the model reads an allow-list with no id; and an answer that calls a layout approved, certified or
 * safe is held. Pure: no Encore call runs here.
 */

const g = (role: string) => ({ role, scopePath: "t.academy" });
const owner = {
  tenantID: "tnt_x",
  userID: "usr_x",
  grants: [g("owner")],
  grantedPaths: ["t.academy"],
} as unknown as AuthData & { tenantID: string; userID: string };
const guardian = { ...owner, grants: [g("guardian")] } as typeof owner;

const offered = (a: typeof owner, page?: { kind?: string | null; route?: string | null }) =>
  toolsFor(a, profileOf(a), false, page ? { page } : {}).map((t) => t.name);

describe("planner_advise_options (ACA-1310)", () => {
  it("is registered, read-only, staff-only and mapped to a read AI permission", () => {
    expect(AGENT_TOOL_NAMES).toContain("planner_advise_options");
    expect(AI_TOOL_PERMISSION.planner_advise_options).toBe("schedule.read");
    const [t] = plannerTools(owner);
    expect(t?.kind).toBe("read");
    expect(t?.audiences).toEqual(["staff"]);
    expect(t?.description).toContain("concept line");
    expect(t?.description).toContain("Never call a layout");
  });

  it("is offered on a planner page only, never elsewhere or without a page", () => {
    expect(isPlannerPage({ route: "/planner" })).toBe(true);
    expect(isPlannerPage({ route: "/planner/plans/vpl_1?x=1" })).toBe(true);
    expect(isPlannerPage({ kind: "venue_plan", route: "/facilities" })).toBe(true);
    expect(isPlannerPage({ kind: "plan" })).toBe(true);
    expect(isPlannerPage({ route: "/facilities" })).toBe(false);
    expect(isPlannerPage({ kind: "athlete", route: "/people" })).toBe(false);
    expect(isPlannerPage(null)).toBe(false);
    expect(offered(owner, { route: "/planner" })).toContain("planner_advise_options");
    expect(offered(owner, { route: "/finance" })).not.toContain("planner_advise_options");
    expect(offered(owner)).not.toContain("planner_advise_options");
  });

  it("a guardian is never offered it, even on a planner page", () => {
    expect(offered(guardian, { route: "/planner" })).not.toContain("planner_advise_options");
  });

  it("on a planner page it survives the request cap as the page's own tool", () => {
    const tools = toolsFor(owner, profileOf(owner), false, { page: { route: "/planner" } });
    const kept = selectForRequest(tools, { route: "/planner" }).kept.map((t) => t.name);
    expect(kept[0]).toBe("planner_advise_options");
  });

  it("who may read is the planner's answer: no canView, one stable sentence per locale", () => {
    expect(plannerAccessRefusal({ canView: true }, "en")).toBeNull();
    expect(plannerAccessRefusal({ canView: false }, "en")).toBe(NO_PLANNER_ACCESS.en);
    expect(plannerAccessRefusal(null, "ar")).toBe(NO_PLANNER_ACCESS.ar);
    expect(plannerAccessRefusal({ canView: false }, "ru")).toBe(NO_PLANNER_ACCESS.ru);
    expect(plannerAccessRefusal({ canView: false }, "fr")).toBe(NO_PLANNER_ACCESS.en);
    for (const m of [NO_PLANNER_ACCESS, NO_PLAN_ON_SCREEN, ADVICE_READ_ONLY])
      for (const l of ["en", "ar", "ru"] as const) expect(m[l].length).toBeGreaterThan(20);
  });

  it("the model reads the option, rule, reasons with sources and the concept line, and no id", () => {
    const r = {
      ...worldAdvice(),
      planId: "vpl_secret",
      planVersion: 7,
      canPlan: true,
      sources: [{ source: "International Padel Federation", readOn: "2026-11-16" }],
    };
    const f = adviceFacts(r, "r1", "en");
    expect(f.plan).toBe("r1");
    expect(f.recommendedOption).toBe("B");
    expect(f.rule).toBe(r.rule);
    expect(f.sources).toEqual([{ source: "International Padel Federation", readOn: "2026-11-16" }]);
    expect(f.conceptLine).toBe(CONCEPT_LINE);
    expect(f.lines.at(-1)).toBe(CONCEPT_LINE);
    expect(f.readOnly).toBe(ADVICE_READ_ONLY.en);
    const text = JSON.stringify(f);
    expect(text).not.toContain("vpl_secret");
    expect(text).not.toContain("planVersion");
    expect(text).not.toContain("canPlan");
    expect(adviceFacts(r, "r1", "ar").readOnly).toBe(ADVICE_READ_ONLY.ar);
  });

  it("an answer calling a layout approved, certified or safe is held, once advice was sent", () => {
    const sent = JSON.stringify(adviceFacts(worldAdvice(), "r1", "en"));
    for (const bad of [
      "Option B is approved and ready.",
      "The layout is safe to build.",
      "Go ahead: it is a certified layout.",
      "Option A has been signed off.",
    ])
      expect(layoutClaims(bad, sent).length, bad).toBeGreaterThan(0);
    expect(layoutClaims("الخيار B معتمد وآمن للبناء.", sent).length).toBeGreaterThan(0);
    expect(layoutClaims("Вариант B одобрен.", sent).length).toBeGreaterThan(0);
    for (const ok of [
      "I recommend option B. Nothing is changed until you approve it.",
      "Option C is not safe to call final: a consultant checks it.",
      "الخيار C غير آمن كفكرة نهائية.",
      CONCEPT_LINE,
    ])
      expect(layoutClaims(ok, sent), ok).toEqual([]);
    // Every advice line the planner writes and the read-only line in each language pass.
    for (const l of ["en", "ar", "ru"] as const) {
      const facts = adviceFacts(worldAdvice(), "r1", l);
      expect(layoutClaims([...facts.lines, facts.readOnly].join(" "), sent)).toEqual([]);
    }
    // Without planner advice in what was sent, the scan says nothing (a session "approved" is not a layout).
    expect(layoutClaims("The plan is approved.", "no advice here")).toEqual([]);
    const held = checkDraft("Option B is approved.", sent, "en", 1);
    expect(held.pass).toBe(false);
    expect(held.layout?.pass).toBe(false);
    expect(checkDraft("I recommend option B.", sent, "en", 1).layout).toEqual({
      pass: true,
      phrases: [],
    });
  });
});
