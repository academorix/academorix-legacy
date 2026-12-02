import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MODULE_KEYS, moduleFlags, type AppEnv, type ModuleKey } from "@academorix/api";
import { canOpenConsolePath, roleMayHave, type AcademorixPermission } from "@academorix/iam";

import { moduleForPath } from "../../../../../functions/modules.function";
import { NAV_ITEMS, railPageOf, sectionOf } from "../../../../dashboard/nav";

import {
  buildRail,
  isPinnable,
  layoutRail,
  pinnedRows,
  RAIL_STYLES,
  railPosition,
} from "../rail-model";

/*
 * The Workforce rail entry (ACA-1364): one page under People with its four tabs, listed only when
 * the academy has the workforce module on AND the person holds `workforce.view` or
 * `workforce.manage`. `canOpen` below is `useCanOpen` (lib/access.ts) without React: the module
 * flag for the path (Member Config enabled set first, the environment default without one) and
 * the console area's permissions.
 */

const WORKFORCE_ITEMS = [
  "workforce-overview",
  "workforce-rota",
  "workforce-open-shifts",
  "workforce-shift-templates",
  "workforce-tasks",
  "workforce-checklists",
  "workforce-templates",
];

/** The Member Config's enabled module set: every module, with workforce on or off. */
const memberModules = (workforce: boolean): ReadonlySet<string> =>
  new Set(MODULE_KEYS.filter((k) => workforce || k !== "workforce"));

function canOpenWith(
  holds: (permission: AcademorixPermission) => boolean,
  moduleOn: (key: ModuleKey) => boolean,
): (href: string) => boolean {
  return (href) => {
    const key = moduleForPath(href);
    return (key === null || moduleOn(key)) && canOpenConsolePath(holds, href);
  };
}

const roleHolds =
  (role: string) =>
  (permission: AcademorixPermission): boolean =>
    roleMayHave(role, permission);

const academy = (workforce: boolean) =>
  moduleFlags("production", {}, () => memberModules(workforce));

function workforcePage(canOpen: (href: string) => boolean) {
  return buildRail({ canOpen })
    .flatMap((l) => l.sections)
    .flatMap((s) => s.pages.map((p) => ({ section: s.id, ...p })))
    .find((p) => p.id === "workforce-overview");
}

describe("the Workforce rail entry", () => {
  it("is one People page whose tabs are the rota, tasks, checklists and templates", () => {
    assert.equal(sectionOf("workforce-overview")?.id, "people");
    assert.equal(railPageOf("workforce-templates")?.id, "workforce-overview");
    assert.deepEqual(railPageOf("workforce-overview")?.tabs, WORKFORCE_ITEMS.slice(1));
    for (const id of WORKFORCE_ITEMS) {
      const item = NAV_ITEMS.find((i) => i.id === id);
      assert.ok(item, `${id} is a nav item`);
      assert.ok(item.href.startsWith("/workforce"), `${id} lives under /workforce`);
      assert.equal(moduleForPath(item.href), "workforce", `${id} is behind the workforce module`);
    }
  });

  it("answers where a workforce address sits on the rail", () => {
    assert.deepEqual(railPosition("/workforce/rota"), {
      itemId: "workforce-rota",
      pageId: "workforce-overview",
      sectionId: "people",
    });
    assert.deepEqual(railPosition("/workforce"), {
      itemId: "workforce-overview",
      pageId: "workforce-overview",
      sectionId: "people",
    });
  });

  it("lists the page and every tab for the owner, the admin and a branch manager when the module is on", () => {
    for (const role of ["owner", "admin", "branch_manager"]) {
      const page = workforcePage(canOpenWith(roleHolds(role), academy(true)));
      assert.ok(page, `${role} sees Workforce`);
      assert.equal(page.section, "people");
      assert.equal(page.href, "/workforce");
      assert.deepEqual([role, page.itemIds], [role, WORKFORCE_ITEMS]);
    }
  });

  it("hides the page for everyone while the academy has the module off, and keeps the rest of People", () => {
    for (const role of ["owner", "admin", "branch_manager"]) {
      const canOpen = canOpenWith(roleHolds(role), academy(false));
      assert.equal(workforcePage(canOpen), undefined, `${role} sees no Workforce`);
      for (const id of WORKFORCE_ITEMS) {
        const item = NAV_ITEMS.find((i) => i.id === id);
        assert.ok(item);
        assert.equal(canOpen(item.href), false, `${id} is not listed`);
      }
      const people = buildRail({ canOpen })
        .flatMap((l) => l.sections)
        .find((s) => s.id === "people");
      assert.ok(people?.pages.some((p) => p.id === "athletes"));
    }
  });

  it("never lists it for a role with only its own shifts (workforce.self)", () => {
    for (const role of ["coach", "head_coach", "front_desk", "finance", "medical", "dsl"]) {
      assert.equal(roleMayHave(role, "workforce.self"), true, `${role} holds workforce.self`);
      assert.equal(
        workforcePage(canOpenWith(roleHolds(role), academy(true))),
        undefined,
        `${role} sees no Workforce`,
      );
    }
  });

  it("follows the permission, not the role name: workforce.view or workforce.manage opens it, workforce.self does not", () => {
    const holding =
      (...held: AcademorixPermission[]) =>
      (permission: AcademorixPermission): boolean =>
        permission === "console.access" || held.includes(permission);
    assert.deepEqual(
      workforcePage(canOpenWith(holding("workforce.view"), academy(true)))?.itemIds,
      WORKFORCE_ITEMS,
    );
    assert.deepEqual(
      workforcePage(canOpenWith(holding("workforce.manage"), academy(true)))?.itemIds,
      WORKFORCE_ITEMS,
    );
    assert.equal(workforcePage(canOpenWith(holding("workforce.self"), academy(true))), undefined);
    assert.equal(workforcePage(canOpenWith(holding(), academy(true))), undefined);
  });

  it("starts on in every environment (CTO ruling 2 Dec 2026, FIG-88) until a Member Config says otherwise", () => {
    const envDefault = (env: AppEnv) => moduleFlags(env)("workforce");
    assert.equal(envDefault("production"), true);
    assert.equal(envDefault("staging"), true);
    assert.equal(envDefault("development"), true);
    // An operator's tenant override reaches the console through the Member Config.
    assert.ok(workforcePage(canOpenWith(roleHolds("owner"), academy(true))));
    // The build's kill switch wins over the Member Config.
    const killed = moduleFlags("production", { off: "workforce" }, () => memberModules(true));
    assert.equal(workforcePage(canOpenWith(roleHolds("owner"), killed)), undefined);
  });

  it("is the same page in all three rail styles, and pinnable only while it can be opened", () => {
    const on = canOpenWith(roleHolds("branch_manager"), academy(true));
    const labels = buildRail({ canOpen: on });
    for (const style of RAIL_STYLES) {
      const page = layoutRail(style, labels)
        .flatMap((g) => g.sections)
        .flatMap((s) => s.pages)
        .find((p) => p.id === "workforce-overview");
      assert.deepEqual([style, page?.itemIds], [style, WORKFORCE_ITEMS]);
    }
    assert.ok(isPinnable("workforce-rota"));
    assert.deepEqual(
      pinnedRows(["workforce-rota", "athletes"], on).map((r) => r.id),
      ["workforce-rota", "athletes"],
    );
    const off = canOpenWith(roleHolds("branch_manager"), academy(false));
    assert.deepEqual(
      pinnedRows(["workforce-rota", "athletes"], off).map((r) => r.id),
      ["athletes"],
    );
  });
});
