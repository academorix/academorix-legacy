import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { RECORD_TYPES, UI_ACTION_NAMES, UI_ROUTE_IDS } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { AuthData } from "#lib/auth-data";
import { profileOf } from "../../chat/functions/profile.function";
import { toolsFor } from "../functions";
import { guideTool } from "../functions/guide.function";
import { AGENT_TOOL_NAMES } from "../functions/names.function";
import { uiToolsFor } from "../functions/ui.function";
import {
  CORE_TOOLS,
  DROPPED_MESSAGE,
  ENGINE_TOOL_GUARD,
  PAGE_TOOL_BUDGET,
  PAGE_TOOLS_BY_KIND,
  PAGE_TOOLS_BY_SECTION,
  PRODUCT_TOOL_BUDGET,
  PROTOCOL_TOOLS,
  REQUEST_TOOL_CAP,
  reportDropped,
  sectionOf,
  selectForRequest,
  TOOL_CAP_BY_ENGINE,
  pageToolNames,
  type ToolPage,
} from "../../chat/functions/tool-cap.function";
import { toolDefinitions } from "../../chat/functions/turn.function";
import type { AgentTool } from "../../chat/functions/types.function";

/*
 * ACA-2131: no request carries more tools than the engine allows ("at most 12 tools"), on any
 * page, for any caller, on either engine. The pages are the real maps (`PAGE_TOOLS_BY_*`, the
 * record types, the catalogue's routes), the tools are the real ones for a caller holding every
 * role with every flag on.
 */

const here = dirname(fileURLToPath(import.meta.url));

const g = (role: string) => ({ role, scopePath: "t.academy" });
const everyone = {
  tenantID: "tnt_x",
  userID: "usr_x",
  grants: ["coach", "guardian", "athlete", "owner", "finance", "admin", "front_desk"].map(g),
  grantedPaths: ["t.academy"],
} as unknown as AuthData & { tenantID: string; userID: string };
const ALL_ON = {
  coach: true,
  family: true,
  athlete: true,
  owner: true,
  finance: true,
  frontdesk: true,
};

/** Everything a caller with every role, every flag and a screen registering every action is offered. */
function everything(): AgentTool[] {
  const domain = toolsFor(everyone, profileOf(everyone), true, {
    studio: true,
    video: true,
    videoAsk: true,
    personas: ALL_ON,
    roleSet: true,
  });
  const ui = uiToolsFor({ on: true, web: false, screen: UI_ACTION_NAMES, allowed: null });
  const guide = guideTool({ can: () => true, app: null, specialTerms: () => [] });
  return [...domain, ...ui, guide];
}

const sections = [
  ...new Set([
    "",
    ...Object.keys(PAGE_TOOLS_BY_SECTION),
    ...UI_ROUTE_IDS.map((r) => r.split(".")[0]!),
    "unknown-section",
  ]),
];
const kinds: (string | null)[] = [
  null,
  ...new Set([
    ...Object.keys(PAGE_TOOLS_BY_KIND),
    ...Object.values(RECORD_TYPES).map((t) => t.kind),
    "unknown-kind",
  ]),
];
const pages: ToolPage[] = sections.flatMap((s) =>
  kinds.map((kind) => ({ kind, route: s ? `/${s}/anything?x=1` : "/" })),
);

describe("the request tool cap (ACA-2131)", () => {
  it("is below the engine's own guard for every engine, read from the engine's source", () => {
    const src = readFileSync(
      join(
        here,
        "../../../../../..",
        "platform",
        "ai",
        "src",
        "modules",
        "ai",
        "functions",
        "step-call.function.ts",
      ),
      "utf8",
    );
    const guard = Number(src.match(/const MAX_TOOLS = (\d+);/)?.[1]);
    expect(guard).toBe(ENGINE_TOOL_GUARD);
    for (const [engine, cap] of Object.entries(TOOL_CAP_BY_ENGINE))
      expect(cap, engine).toBeLessThan(ENGINE_TOOL_GUARD);
    expect(Object.keys(TOOL_CAP_BY_ENGINE).sort()).toEqual(["anthropic", "bedrock"]);
    expect(REQUEST_TOOL_CAP).toBe(Math.min(...Object.values(TOOL_CAP_BY_ENGINE)));
    expect(PRODUCT_TOOL_BUDGET + PROTOCOL_TOOLS).toBe(REQUEST_TOOL_CAP);
    expect(PAGE_TOOL_BUDGET).toBeLessThan(PRODUCT_TOOL_BUDGET);
  });

  it("the full catalogue would break the engine (so the cap does real work)", () => {
    expect(everything().length + PROTOCOL_TOOLS).toBeGreaterThan(ENGINE_TOOL_GUARD);
  });

  it("every page's request is at or below the cap, for both engines", () => {
    const all = everything();
    expect(pages.length).toBeGreaterThan(100);
    for (const [engine, cap] of Object.entries(TOOL_CAP_BY_ENGINE))
      for (const page of pages) {
        const sel = selectForRequest(all, page, cap - PROTOCOL_TOOLS);
        const request = toolDefinitions(sel.kept);
        expect(request.length, `${engine} ${JSON.stringify(page)}`).toBeLessThanOrEqual(cap);
        expect(request.length).toBeLessThanOrEqual(ENGINE_TOOL_GUARD);
      }
  });

  it("the page maps name only real tools", () => {
    const real = new Set<string>([...AGENT_TOOL_NAMES, ...UI_ACTION_NAMES]);
    for (const names of [
      ...Object.values(PAGE_TOOLS_BY_KIND),
      ...Object.values(PAGE_TOOLS_BY_SECTION),
      CORE_TOOLS,
    ])
      for (const n of names) expect(real.has(n), n).toBe(true);
  });

  it("selection only removes: nothing the caller was not offered is added", () => {
    const guardian = toolsFor(
      { ...everyone, grants: [g("guardian")] } as typeof everyone,
      profileOf({ grants: [g("guardian")] } as never),
      true,
      { personas: ALL_ON },
    );
    const offered = new Set(guardian.map((t) => t.name));
    for (const page of pages) {
      const sel = selectForRequest(guardian, page);
      for (const t of sel.kept) expect(offered.has(t.name)).toBe(true);
      expect(sel.kept.length + sel.dropped.length).toBe(guardian.length);
    }
    // A staff-only page tool is never conjured for a guardian.
    const kept = selectForRequest(guardian, { kind: null, route: "/studio" }).kept.map(
      (t) => t.name,
    );
    expect(kept).not.toContain("my_boards");
  });

  it("is deterministic: the same page and offered list give the same set, whatever the input order", () => {
    const all = everything();
    for (const page of pages.slice(0, 40)) {
      const a = selectForRequest(all, page).kept.map((t) => t.name);
      const b = selectForRequest([...all].reverse(), page).kept.map((t) => t.name);
      expect(b.sort()).toEqual([...a].sort());
      expect(selectForRequest(all, page).kept.map((t) => t.name)).toEqual(a);
    }
  });

  it("puts the page's own tools first, then the core set", () => {
    const all = everything();
    const finance = selectForRequest(all, { kind: "invoice", route: "/finance/invoices" }).kept.map(
      (t) => t.name,
    );
    for (const n of ["billing_overview", "overdue_invoices", "unusual_invoices"])
      expect(finance).toContain(n);
    // The same caller on the Studio page keeps the board tools instead.
    const studio = selectForRequest(all, { kind: "board", route: "/studio/boards/x" }).kept.map(
      (t) => t.name,
    );
    expect(studio).toContain("my_boards");
    expect(studio).toContain("draft_session_plan");
    // A page that registered every UI action cannot push the core set out.
    const nowhere = selectForRequest(all, { kind: null, route: "/" }).kept.map((t) => t.name);
    expect(nowhere).toContain("navigate");
    expect(nowhere).toContain("compose_guide");
    expect(nowhere.filter((n) => (UI_ACTION_NAMES as readonly string[]).includes(n)).length).toBe(
      PAGE_TOOL_BUDGET,
    );
  });

  it("a page declaring far more tools than the cap, or a caller with every permission, still fits", () => {
    const many: AgentTool[] = Array.from({ length: 60 }, (_, i) => ({
      kind: "ui" as const,
      name: `x_${i}`,
      action: "navigate" as const,
      tier: "automatic" as const,
      description: "d",
      audiences: ["staff"] as const,
      input: z.object({}),
    }));
    const sel = selectForRequest(many, { kind: "athlete", route: "/people" });
    expect(sel.kept).toHaveLength(PRODUCT_TOOL_BUDGET);
    expect(sel.dropped).toHaveLength(60 - PRODUCT_TOOL_BUDGET);
    // And the request builder itself backstops a list nobody pruned.
    const request = toolDefinitions(many);
    expect(request.length).toBeLessThanOrEqual(REQUEST_TOOL_CAP);
    expect(toolDefinitions(everything()).length).toBeLessThanOrEqual(REQUEST_TOOL_CAP);
  });

  it("a small list is kept whole and drops nothing", () => {
    const some = everything().slice(0, 3);
    const sel = selectForRequest(some, { kind: null, route: "/" });
    expect(sel.kept).toHaveLength(3);
    expect(sel.dropped).toEqual([]);
  });

  it("reads the section from a route and the page's tools from the maps", () => {
    expect(sectionOf("/finance/invoices?x=1#y")).toBe("finance");
    expect(sectionOf("Studio")).toBe("studio");
    expect(sectionOf("/")).toBeNull();
    expect(sectionOf(undefined)).toBeNull();
    // The record's own tools first, then the People section's (the owner's athlete_lookup and
    // credentials_expiring sit on People pages since the owner desk, ACA-2722).
    expect(pageToolNames({ kind: "athlete", route: "/people/athletes/ath_1" })).toEqual([
      "athlete_summary",
      "child_progress",
      "send_guardian_note",
      "athlete_lookup",
      "children",
      "credentials_expiring",
    ]);
    // Keys that are not own properties never match (no prototype lookups from a client string).
    expect(pageToolNames({ kind: "constructor", route: "/__proto__" })).toEqual([]);
  });

  it("every write tool is kept on at least one page for each role that may use it (ACA-2159)", () => {
    const ui = uiToolsFor({ on: true, web: false, screen: UI_ACTION_NAMES, allowed: null });
    const guide = guideTool({ can: () => true, app: null, specialTerms: () => [] });
    const seen = new Set<string>();
    const roles = ["coach", "head_coach", "guardian", "athlete", "owner", "finance", "front_desk"];
    for (const role of [...roles, "admin"]) {
      const caller = { ...everyone, grants: [g(role)] } as typeof everyone;
      const domain = toolsFor(caller, profileOf(caller), true, {
        studio: true,
        video: true,
        videoAsk: true,
        personas: ALL_ON,
        roleSet: true,
      });
      // A screen that registers every UI action is the worst case for the page budget.
      const offered = [...domain, ...ui, guide];
      const reached = new Set<string>();
      for (const page of pages)
        for (const t of selectForRequest(offered, page).kept) reached.add(t.name);
      const writes = domain.filter((t) => t.kind === "write").map((t) => t.name);
      for (const w of writes) {
        seen.add(w);
        expect(reached.has(w), `${role}: ${w}`).toBe(true);
      }
    }
    // The check covered every write the issue named (a role list that offers none proves nothing).
    for (const w of [
      "book_session",
      "cancel_booking",
      "goal_checkin",
      "send_guardian_note",
      "send_payment_reminder",
      // The role tool set's writes (ACA-2722).
      "book_trial",
      "register_lead",
      "mark_attendance",
    ])
      expect(seen.has(w), w).toBe(true);
  });

  it("the drop log carries tool names and counts only", () => {
    const secret = "Maya Nasser ath_000123 +971500000000";
    const offered = everything().map((t) => ({ ...t, description: secret }));
    const sel = selectForRequest(offered, { kind: "athlete", route: `/people/${secret}` });
    const lines: { message: string; fields: Record<string, unknown> }[] = [];
    reportDropped(sel, (message, fields) => lines.push({ message, fields }));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.message).toBe(DROPPED_MESSAGE);
    expect(Object.keys(lines[0]!.fields).sort()).toEqual(["cap", "dropped", "kept"]);
    const names = new Set(offered.map((t) => t.name));
    for (const n of lines[0]!.fields.dropped as string[]) expect(names.has(n)).toBe(true);
    const text = JSON.stringify(lines);
    for (const bit of ["Maya", "ath_000123", "+971", "people/"]) expect(text).not.toContain(bit);
    // Nothing dropped: nothing logged.
    const quiet: unknown[] = [];
    reportDropped({ kept: [], dropped: [] }, (...a) => quiet.push(a));
    expect(quiet).toEqual([]);
  });
});
