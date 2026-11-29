import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { settingsAccessOf, type SettingsAccessItem } from "../access-model";
import { YOU_PAGE_IDS } from "../model";

/*
 * Owner test round, 27 Nov 2026 (ui.md 5e "Settings, split in two"): a coach opening Settings got
 * "Your role can't see settings". Every member gets "Your settings"; only academy settings are
 * hidden, and the server decides which (the `tenant-settings` answer and the grants), never a role
 * check in the client.
 */

const ITEMS: readonly SettingsAccessItem[] = [
  { id: "organization", level: "tenant" },
  { id: "general", level: "tenant" },
  { id: "privacy", level: "tenant" },
  { id: "structure", level: "scope" },
  { id: "notifications", level: "scope" },
];

const PERSONAL = ["profile", "security", "appearance", "notifications", "apps", "privacy"];

describe("the settings window's two halves", () => {
  it("a coach (no academy-settings answer, no academy address open) sees Your settings only", () => {
    const coach = settingsAccessOf({
      tenant: { can: false, pending: false },
      items: ITEMS,
      offered: () => false,
    });
    assert.deepEqual([...coach.you], PERSONAL);
    assert.equal(coach.academy, false);
    assert.deepEqual(coach.items, []);
    assert.equal(coach.first, null);
  });

  it("an owner sees both halves: every personal page and the academy block", () => {
    const owner = settingsAccessOf({
      tenant: { can: true, pending: false },
      items: ITEMS,
      offered: () => true,
    });
    assert.deepEqual([...owner.you], PERSONAL);
    assert.equal(owner.academy, true);
    assert.deepEqual(
      owner.items.map((i) => i.id),
      ITEMS.map((i) => i.id),
    );
    assert.equal(owner.first?.id, "organization");
  });

  it("the academy block follows the server's answer, not what the client could open", () => {
    // The grants open every address, but the server says no to `tenant-settings`: no academy-wide
    // item shows; a branch-level section the grants open still does.
    const manager = settingsAccessOf({
      tenant: { can: false, pending: false },
      items: ITEMS,
      offered: () => true,
    });
    assert.deepEqual(
      manager.items.map((i) => i.id),
      ["structure", "notifications"],
    );
    assert.equal(manager.showTenant, false);
    // Until the server answers, nothing academy-wide shows and the window waits.
    const waiting = settingsAccessOf({
      tenant: { can: undefined, pending: true },
      items: ITEMS,
      offered: () => true,
    });
    assert.equal(waiting.loading, true);
    assert.equal(waiting.showTenant, false);
    assert.deepEqual(
      waiting.items.map((i) => i.level),
      ["scope", "scope"],
    );
  });

  it("Your settings never depend on the answers", () => {
    for (const can of [true, false, undefined])
      for (const open of [true, false]) {
        const a = settingsAccessOf({
          tenant: { can, pending: can === undefined },
          items: ITEMS,
          offered: () => open,
        });
        assert.deepEqual(a.you, YOU_PAGE_IDS);
      }
  });

  it("the live hook feeds the server's answer and the grants, never a role", () => {
    const hook = readFileSync(new URL("../use-settings-access.ts", import.meta.url), "utf8");
    assert.match(hook, /useCan\(\{ resource: "tenant-settings", action: "list" \}\)/);
    assert.match(hook, /settingsAccessOf\(/);
    assert.doesNotMatch(hook, /consoleRole|role ===|isOwner|isAdmin/);
    const model = readFileSync(new URL("../access-model.ts", import.meta.url), "utf8");
    assert.doesNotMatch(model, /consoleRole|role ===|"owner"|"admin"|"coach"/);
  });
});
