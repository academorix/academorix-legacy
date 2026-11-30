#!/usr/bin/env node
/*
 * The Sidekick experience (plan ai-full-scope §4, §5): the settings tabs are the server's answer,
 * the credits line shows the server's numbers, Edit on an approval card denies the token before
 * the flow opens, the gear / hints / mic only show from the availability answer, and the hint
 * analytics kinds match the domain's.
 *   node --test scripts/__tests__/sidekick.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AI_HINT_KIND_KEYS } from "../../../../../packages/academorix/domain/src/core/ai/ai-hints.ts";
import {
  approvalEditSteps,
  creditsLine,
  visibleTabs,
} from "../../src/components/dashboard/assistant/settings/sidekick-model.ts";
import {
  filterGroups,
  PRESETS,
} from "../../src/components/dashboard/assistant/settings/permissions-model.ts";

const src = (p) => readFileSync(new URL(`../../src/components/${p}`, import.meta.url), "utf8");

const EN = {
  "ai.draftLabel.credits": ({ count }) => `${count} credits`,
  "console.ai.credits.left": ({ remaining, allowance }) =>
    `${remaining} of ${allowance} left this month`,
};
const t = (key, vars) => EN[key](vars);
const fmt = (n) => n.toLocaleString("en-US");

test("settings tabs come from the server's answer, in its order, with nothing added", () => {
  assert.deepEqual(visibleTabs(["me", "usage"]), ["me", "usage"]);
  assert.deepEqual(visibleTabs(["me", "academy", "usage", "history"]), [
    "me",
    "academy",
    "usage",
    "history",
  ]);
  assert.deepEqual(visibleTabs(["me", "admin", "usage"]), ["me", "usage"]);
  const drawer = src("dashboard/assistant/settings/sidekick-settings.tsx");
  assert.match(drawer, /visibleTabs\(settings\.tabs\)/);
  // No client role check decides a tab.
  assert.doesNotMatch(drawer, /\bgrants\b|\bpersona\b|isOwner|role ===|useCan\(/);
});

test("the credits line renders the server's numbers only", () => {
  assert.equal(
    creditsLine({ credits: 4, remaining: 409, allowance: 1000 }, t, fmt),
    "4 credits · 409 of 1,000 left this month",
  );
  assert.equal(creditsLine({ credits: 2, remaining: null, allowance: null }, t, fmt), "2 credits");
  // Token pricing off: the server sends no credits and the reply has no line.
  assert.equal(creditsLine({}, t, fmt), null);
  assert.equal(creditsLine({ credits: null, remaining: 5, allowance: 10 }, t, fmt), null);
  const panel = src("dashboard/assistant/assistant-panel.tsx");
  assert.match(panel, /creditsLine\(turn, t, formatNumber\)/);
});

test("Edit denies the approval token first, then opens the server's flow", () => {
  const steps = approvalEditSteps({
    token: "tok_1",
    edit: { console: "/schedule/events/evt_1" },
  });
  assert.deepEqual(steps, [{ deny: "tok_1" }, { open: "/schedule/events/evt_1" }]);
  assert.equal(approvalEditSteps({ token: "tok_1", edit: { console: null } }), null);
  assert.equal(approvalEditSteps({ token: "tok_1", edit: { console: "https://x" } }), null);
  assert.equal(approvalEditSteps({ token: "tok_1" }), null);
  const panel = src("dashboard/assistant/assistant-panel.tsx");
  const edit = panel.slice(panel.indexOf("const editApproval"), panel.indexOf("const rate ="));
  assert.ok(edit.indexOf('pressApproval(turn, "deny")') < edit.indexOf("openScreen("));
  // Approve / Edit / Cancel, in that order.
  const card = src("dashboard/assistant/approval-card.tsx");
  const approve = card.indexOf('t("console.assistant.approval.approve")');
  const editAt = card.indexOf('t("console.assistant.approval.edit")');
  const cancel = card.indexOf('t("console.assistant.approval.cancel")');
  assert.ok(approve > 0 && approve < editAt && editAt < cancel);
});

test("flag-off: the gear and hints show only from the server's availability answer", () => {
  const panel = src("dashboard/assistant/assistant-panel.tsx");
  assert.match(panel, /features\?\.settings \? \(\s*\/\/[^\n]*\n\s*<SidekickSettingsGear/);
  const hint = src("platform/ai-hint.tsx");
  assert.match(hint, /features\?\.hints === true/);
  assert.match(hint, /if \(!on \|\| !hints\.data\?\.suggest\) return null;/);
});

test("hint analytics kinds are the domain's hint kinds", () => {
  const events = readFileSync(
    new URL("../../../../../packages/figentra/analytics/src/core/events.ts", import.meta.url),
    "utf8",
  );
  const block = events.slice(
    events.indexOf("AI_HINT_EVENT_KINDS = ["),
    events.indexOf("] as const;", events.indexOf("AI_HINT_EVENT_KINDS = [")),
  );
  const kinds = [...block.matchAll(/"([a-z.-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(kinds.sort(), [...AI_HINT_KIND_KEYS].sort());
});

test("Permissions: a tab only when the server lists it; rows, counts and locks are the server's", () => {
  assert.deepEqual(visibleTabs(["me", "permissions", "usage"]), ["me", "permissions", "usage"]);
  assert.deepEqual(PRESETS, ["read_only", "ask_first", "custom"]);
  const tab = src("dashboard/assistant/settings/permissions-tab.tsx");
  // The client never resolves permissions itself (persona is presentation).
  assert.doesNotMatch(tab, /resolveAiPermissions|presetAllows|AI_PERMISSIONS\b/);
  assert.match(tab, /useAiPermissions\(true\)/);
  // Locked rows explain the academy's ceiling; the never-list is a line, not a switch.
  assert.match(tab, /key\("locked"\)/);
  assert.match(tab, /key\("never"\)/);
  // The ceiling switches only render inside the Academy tab while Permissions is listed.
  const drawer = src("dashboard/assistant/settings/sidekick-settings.tsx");
  assert.match(drawer, /ceiling=\{tabs\.includes\("permissions"\)\}/);
});

test("Permissions search keeps matching rows and the server's counts", () => {
  const groups = [
    {
      id: "billing",
      allowed: 1,
      total: 2,
      permissions: [
        { id: "billing.read", kind: "read", chosen: true, allowed: true, locked: null },
        { id: "billing.book", kind: "act", chosen: false, allowed: false, locked: null },
      ],
    },
    {
      id: "web",
      allowed: 0,
      total: 1,
      permissions: [
        { id: "web.search", kind: "read", chosen: true, allowed: false, locked: "academy" },
      ],
    },
  ];
  const label = (id) =>
    ({
      "billing.read": "Read balances",
      "billing.book": "Book and cancel",
      "web.search": "Search the web",
    })[id];
  assert.deepEqual(filterGroups(groups, "", label).length, 2);
  const hit = filterGroups(groups, "  BOOK ", label);
  assert.equal(hit.length, 1);
  assert.deepEqual(
    hit[0].permissions.map((p) => p.id),
    ["billing.book"],
  );
  assert.equal(hit[0].total, 2);
  assert.deepEqual(filterGroups(groups, "nothing", label), []);
});

test("ACA-1995: the composer keeps focus while a reply runs, so Escape still closes the panel", () => {
  const panel = src("dashboard/assistant/assistant-panel.tsx");
  // A locked (disabled) textarea loses focus to the body, outside the dialog's Escape handling.
  assert.match(panel, /<PromptInput[^>]*?lockInputOnRun=\{false\}/s);
  // Sending during a run stays off (the library's default).
  assert.doesNotMatch(panel, /\sallowSubmitWhileRunning(?=[\s=/>])/);
});
