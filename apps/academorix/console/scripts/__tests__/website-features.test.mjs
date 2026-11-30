#!/usr/bin/env node
/*
 * The Website editor's features on top of its shell (plan sites-builder-2026-11-12 §3, §7, §14
 * "Console"): the live sections' choices (one by one, an empty public label, never the internal
 * name; groups under the floor can't be chosen), the pickers' options, the staged brand's change
 * list, and — read from the sources — that the pickers list through the owning services' own
 * hooks, that fees ask nothing without the plan-read answer, that the old Settings pages and the
 * "Shown on the website" chips change nothing while `sites.builder` is off, and which slots are
 * filled.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { brandChanges, brandSettled } from "../../src/components/website/brand-model.ts";
import {
  addChoice,
  branchOptions,
  CHOICE_FIELDS,
  CHOICE_SOURCE,
  moveChoice,
  planOptions,
  removeChoice,
  setChoiceText,
  teamOptions,
  trialOptions,
  unlabelled,
} from "../../src/components/website/live-choices.ts";

const src = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");

// --- choices -----------------------------------------------------------------------------------

test("a chosen record starts with an empty public label, never its internal name", () => {
  const items = addChoice([], "tea_abc123456", 24);
  assert.deepEqual(items, [{ ref: "tea_abc123456", label: {} }]);
  assert.equal(JSON.stringify(items).includes("U12"), false);
});

test("choosing twice, or past the limit, changes nothing", () => {
  const one = addChoice([], "tea_abc123456", 24);
  assert.deepEqual(addChoice(one, "tea_abc123456", 24), one);
  assert.deepEqual(addChoice(one, "tea_def123456", 1), one);
  assert.equal(addChoice(one, "tea_def123456", 24).length, 2);
});

test("remove and move work by ref; the ends stay put", () => {
  let items = ["tea_a00000001", "tea_b00000002", "tea_c00000003"].reduce(
    (l, r) => addChoice(l, r, 24),
    [],
  );
  items = moveChoice(items, "tea_c00000003", -1);
  assert.deepEqual(
    items.map((c) => c.ref),
    ["tea_a00000001", "tea_c00000003", "tea_b00000002"],
  );
  assert.deepEqual(moveChoice(items, "tea_a00000001", -1), items);
  assert.deepEqual(moveChoice(items, "tea_b00000002", 1), items);
  assert.deepEqual(
    removeChoice(items, "tea_c00000003").map((c) => c.ref),
    ["tea_a00000001", "tea_b00000002"],
  );
});

test("typing a label or field per language; an emptied optional field goes away", () => {
  let items = addChoice([], "scp_abc123456", 24);
  items = setChoiceText(items, "scp_abc123456", "label", "en", "North pitch");
  items = setChoiceText(items, "scp_abc123456", "label", "ar", "الملعب الشمالي");
  items = setChoiceText(items, "scp_abc123456", "address", "en", "12 Park Road");
  assert.deepEqual(items[0], {
    ref: "scp_abc123456",
    label: { en: "North pitch", ar: "الملعب الشمالي" },
    address: { en: "12 Park Road" },
  });
  items = setChoiceText(items, "scp_abc123456", "address", "en", "");
  assert.equal("address" in items[0], false);
  // The label stays (empty) so the editor keeps asking for it.
  items = setChoiceText(items, "scp_abc123456", "label", "en", "");
  items = setChoiceText(items, "scp_abc123456", "label", "ar", "");
  assert.deepEqual(items[0].label, {});
  assert.deepEqual(unlabelled(items, "en"), ["scp_abc123456"]);
});

test("each kind has its own fields and source", () => {
  assert.deepEqual(CHOICE_FIELDS.programmes, ["description"]);
  assert.deepEqual(CHOICE_FIELDS.fees, ["description"]);
  assert.deepEqual(CHOICE_FIELDS.trials, ["place"]);
  assert.deepEqual(CHOICE_FIELDS.branches, ["address"]);
  assert.deepEqual(CHOICE_FIELDS.schedule, []);
  assert.equal(CHOICE_SOURCE.programmes, "team");
  assert.equal(CHOICE_SOURCE.schedule, "team");
  assert.equal(CHOICE_SOURCE.trials, "trial");
  assert.equal(CHOICE_SOURCE.fees, "plan");
  assert.equal(CHOICE_SOURCE.branches, "branch");
});

// --- the pickers' options ----------------------------------------------------------------------

const team = (id, name, capacity, status = "active") => ({
  team: { id, name, status, capacity, ageGroup: "U12" },
  branchName: "North",
});

test("teams: archived ones are not offered; a group under the floor is listed but blocked", () => {
  const opts = teamOptions(
    [
      team("tea_b00000002", "Lions", 18),
      team("tea_a00000001", "Archived", 18, "archived"),
      team("tea_c00000003", "Duo", 5),
    ],
    6,
  );
  assert.deepEqual(
    opts.map((o) => [o.id, o.blocked]),
    [
      ["tea_c00000003", "small"],
      ["tea_b00000002", null],
    ],
  );
  assert.equal(opts[1].detail, "U12 · North");
  assert.equal(teamOptions([team("tea_d00000004", "Six", 6)], 6)[0].blocked, null);
});

test("trials: only trial sessions still to come and not cancelled, soonest first", () => {
  const ev = (id, kind, status, startsAt) => ({
    event: { id, kind, status, title: `T ${id}`, startsAt },
    team: { name: "Lions" },
  });
  const now = Date.parse("2026-11-12T10:00:00Z");
  const opts = trialOptions(
    [
      ev("evt_late0000001", "trial", "scheduled", "2026-12-01T16:00:00Z"),
      ev("evt_soon0000002", "trial", "scheduled", "2026-11-20T16:00:00Z"),
      ev("evt_past0000003", "trial", "scheduled", "2026-11-01T16:00:00Z"),
      ev("evt_gone0000004", "trial", "cancelled", "2026-11-25T16:00:00Z"),
      ev("evt_train000005", "training", "scheduled", "2026-11-21T16:00:00Z"),
    ],
    now,
    (iso) => iso.slice(0, 10),
  );
  assert.deepEqual(
    opts.map((o) => o.id),
    ["evt_soon0000002", "evt_late0000001"],
  );
  assert.equal(opts[0].detail, "2026-11-20 · Lions");
});

test("plans carry their price from integer minor units through the caller's formatter", () => {
  const opts = planOptions(
    [{ id: "pln_abc123456", name: "Monthly", price: { amountMinor: 45000, currency: "AED" } }],
    (p) => `${p.amountMinor}/${p.currency}`,
  );
  assert.equal(opts[0].detail, "45000/AED");
});

test("branches are listed once each, by name", () => {
  const b = (scopeId, name) => ({ branch: { scopeId, name, city: "Dubai" } });
  const opts = branchOptions({
    organizations: [
      { branches: [b("scp_b00000002", "Marina"), b("scp_a00000001", "Barsha")] },
      { branches: [b("scp_b00000002", "Marina")] },
    ],
  });
  assert.deepEqual(
    opts.map((o) => o.name),
    ["Barsha", "Marina"],
  );
});

// --- the staged brand --------------------------------------------------------------------------

const theme = (patch = {}) => ({
  logo: { light: null, dark: null },
  favicon: null,
  primary: null,
  accent: null,
  radius: "md",
  fontId: null,
  defaultMode: "dark",
  allowUserMode: true,
  ...patch,
});

test("brand changes are listed by part; nothing staged lists nothing", () => {
  assert.deepEqual(brandChanges(theme(), null), []);
  assert.deepEqual(brandChanges(theme(), theme()), []);
  assert.deepEqual(
    brandChanges(
      theme({ primary: "oklch(0.5 0.1 160)" }),
      theme({
        primary: "oklch(0.6 0.1 160)",
        logo: { light: "fil_new1234567", dark: null },
        favicon: "fil_icon123456",
      }),
    ),
    ["logoLight", "icon", "primary"],
  );
  assert.deepEqual(brandChanges(theme(), theme({ radius: "lg" })), ["other"]);
  // Against the Academorix baseline (no saved brand): the colours alone, not "the rest".
  assert.deepEqual(brandChanges(null, theme({ accent: "oklch(0.7 0.1 90)" })), ["accent"]);
  // An unset value and an empty one are the same.
  assert.deepEqual(brandChanges(theme({ favicon: "" }), theme()), []);
});

test("Publish picks up the brand only once nothing waits to be staged", () => {
  assert.equal(brandSettled("pending"), false);
  assert.equal(brandSettled("saving"), false);
  for (const s of ["idle", "saved", "error", "conflict"]) assert.equal(brandSettled(s), true);
});

// --- read from the sources ---------------------------------------------------------------------

test("the pickers list through the owning services' own console hooks, never fetch", () => {
  const s = src("components/website/live-items.tsx");
  for (const hook of ["useAdminTeams()", "useAdminPlans()", "useAdminStructure()"])
    assert.ok(s.includes(hook), hook);
  assert.match(s, /useAdminEvents\(\{[^}]*kind: "trial"/);
  assert.doesNotMatch(s, /(?<![\w.])fetch\(/);
  // Fees: the plan list is asked for only when the server says this person may read plans.
  assert.match(s, /props\.canShowFees \? <PlanChoices/);
  assert.ok(s.includes("isRequired"), "the public label is required");
});

test("the old Branding page adds one Notice only while sites.builder is on", () => {
  const n = src("components/website/old-page-notice.tsx");
  assert.match(n, /useFlag\("sites\.builder"\)/);
  assert.match(n, /if \(!on \|\| !canOpen\("\/website"\)\) return null;/);
  assert.match(
    src("components/dashboard/settings/branding-page.tsx"),
    /<WebsiteEditorNotice page="branding" \/>/,
  );
});

test("Settings → Website only points at the editor; the classic editor retired (ACA-1189)", () => {
  const card = src("components/dashboard/settings/website-link.tsx");
  assert.match(card, /useFlag\("sites\.builder"\)/);
  assert.match(card, /canOpen\("\/website"\)/);
  assert.match(card, /navigate\("\/website"\)/);
  assert.match(
    src("components/dashboard/settings/specs.tsx"),
    /render: \(\) => <WebsiteEditorLink \/>/,
  );
  assert.ok(
    !existsSync(
      new URL("../src/components/dashboard/settings/website-editor.tsx", import.meta.url),
    ),
  );
});

test("the 'Shown on the website' chips ask nothing while sites.builder is off", () => {
  const hooks = readFileSync(
    new URL("../../../../../packages/academorix/api/src/core/react/website.tsx", import.meta.url),
    "utf8",
  );
  assert.match(hooks, /useFlag\("sites\.builder"\)[\s\S]*enabled: on/);
  assert.match(src("components/dashboard/teams-view.tsx"), /<ShownOnWebsite [^>]*kind="team"/);
  assert.match(
    src("components/dashboard/schedule/session-panel.tsx"),
    /<ShownOnWebsite [^>]*kind="trial"/,
  );
  assert.match(
    src("components/dashboard/branch/branch-page.tsx"),
    /<ShownOnWebsite [^>]*kind="branch"/,
  );
});

test("the slots are filled; the section marker reads only the shared live draft (3b)", () => {
  const s = src("components/website/slots.tsx");
  for (const slot of [
    "Provider:",
    "Presence:",
    "BrandTab,",
    "surfaces:",
    "LiveItems,",
    "PublishBrandSummary,",
  ])
    assert.ok(s.includes(slot), slot);
  // A Presence Event can't say which section; the marker reads the shared draft's awareness
  // (sites.coedit, plan §18.7) and renders nothing outside it, so the 3a editor is unchanged.
  assert.match(s, /SectionMarker: SiteSectionMarker,/);
  const p = src("components/website/site-presence.tsx");
  assert.match(p, /const peers = useCoeditPeers\(\);\n\s+if \(!peers\) return null;/);
});

test("the brand tab is read-only by the server's answer and never edits the academy name", () => {
  const s = src("components/website/brand-tab.tsx");
  assert.match(s, /const off = !b\.canEdit;/);
  assert.match(s, /<TextField isReadOnly value=\{tenant\?\.name/);
  const d = src("components/website/brand-draft.tsx");
  assert.match(d, /if \(!canEdit\) return;/);
});
