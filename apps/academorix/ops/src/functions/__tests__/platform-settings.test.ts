import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { SettingFormMeta } from "@academorix/api";

import {
  careOf,
  controlOf,
  displayValue,
  draftProblem,
  filterGroups,
  humanise,
  isEditable,
  LEGAL_SETTING_TEXTS,
  legalTextsOf,
  linkOf,
  numberFrom,
  platformGroups,
  sameValue,
  valueToSave,
} from "../platform-settings.function.ts";

const meta = (over: Omit<Partial<SettingFormMeta>, "key"> & { key: string }): SettingFormMeta =>
  ({
    module: "x",
    type: "string",
    default: "",
    scopes: ["platform"],
    sensitivity: "public",
    label: `setting.${over.key}`,
    description: null,
    keywords: [],
    page: "p",
    group: "g",
    order: 0,
    control: "text",
    customPage: null,
    options: [],
    min: null,
    max: null,
    unit: null,
    surfaces: ["console"],
    planGate: null,
    lockable: false,
    stricterOnly: null,
    perTenantUser: false,
    operatorOnly: true,
    ...over,
  }) as unknown as SettingFormMeta;

const opt = (id: string) => ({ id, i18n: `setting.option.${id}` });

test("each definition gets its own typed control, never raw JSON", () => {
  assert.equal(controlOf(meta({ key: "a", type: "boolean", control: "switch" })), "switch");
  assert.equal(controlOf(meta({ key: "a", type: "integer", control: "number" })), "number");
  assert.equal(controlOf(meta({ key: "a", type: "duration", control: "duration" })), "number");
  assert.equal(controlOf(meta({ key: "a", control: "textarea" })), "textarea");
  assert.equal(controlOf(meta({ key: "a", control: "text" })), "text");
  assert.equal(controlOf(meta({ key: "a", type: "string[]", control: "multiselect" })), "multi");
});

test("a select is segmented up to four options and a picker beyond", () => {
  const two = [opt("a"), opt("b")];
  assert.equal(controlOf(meta({ key: "a", control: "select", options: two })), "choice");
  const five = ["a", "b", "c", "d", "e"].map(opt);
  assert.equal(controlOf(meta({ key: "a", control: "select", options: five })), "picker");
});

test("a json key with an array default is a list; one with its own screen is a link", () => {
  const list = meta({ key: "a", type: "json", control: "custom", default: [] });
  assert.equal(controlOf(list), "list");
  const policy = meta({
    key: "b",
    type: "json",
    control: "custom",
    default: { ios: {} },
    customPage: "release-policy",
  });
  assert.equal(controlOf(policy), "link");
  assert.equal(linkOf(policy), "/releases");
  const other = meta({ key: "c", type: "json", control: "custom", default: { a: 1 } });
  assert.equal(controlOf(other), "readonly");
  assert.equal(linkOf(other), null);
});

test("a secret is never drawn as an editable control", () => {
  const secret = meta({ key: "a", control: "text", sensitivity: "secret" });
  assert.equal(controlOf(secret), "readonly");
  assert.equal(isEditable(controlOf(secret)), false);
  assert.equal(isEditable("switch"), true);
  assert.equal(isEditable("link"), false);
});

test("platform groups keep the registry's order and drop keys outside the platform scope", () => {
  const form = {
    "a.one": meta({ key: "a.one" }),
    "a.two": meta({ key: "a.two", scopes: ["tenant"] }),
    "b.one": meta({ key: "b.one", scopes: ["platform", "tenant"] }),
    "c.one": meta({ key: "c.one", scopes: ["user"] }),
  };
  const pages = [
    { id: "p1", groups: [{ id: "g1", keys: ["a.one", "a.two"] }] },
    {
      id: "p2",
      groups: [
        { id: "g2", keys: ["b.one"] },
        { id: "g3", keys: ["c.one"] },
      ],
    },
  ];
  const groups = platformGroups(form, pages);
  assert.deepEqual(
    groups.map((g) => [g.id, g.keys.map((k) => k.key)]),
    [
      ["p1.g1", ["a.one"]],
      ["p2.g2", ["b.one"]],
    ],
  );
});

test("search matches label, description and keywords, ignoring case and accents", () => {
  const a = meta({ key: "support.mailbox", keywords: ["email", "inbox"] });
  const b = meta({ key: "security.password.minLength" });
  const groups = [{ id: "x.y", page: "x", group: "y", keys: [a, b] }];
  const words = (m: SettingFormMeta) => (m.key === a.key ? "Support mailbox" : "Shortest password");
  assert.deepEqual(
    filterGroups(groups, "MAILBOX", words)[0]?.keys.map((k) => k.key),
    [a.key],
  );
  assert.deepEqual(
    filterGroups(groups, "inbox", words)[0]?.keys.map((k) => k.key),
    [a.key],
  );
  assert.deepEqual(
    filterGroups(groups, "password", words)[0]?.keys.map((k) => k.key),
    [b.key],
  );
  assert.deepEqual(filterGroups(groups, "nothing", words), []);
  assert.equal(filterGroups(groups, "   ", words)[0]?.keys.length, 2);
});

test("a number is checked against the definition's whole-number and range limits", () => {
  const m = meta({ key: "a", type: "integer", control: "number", min: 5, max: 120 });
  assert.equal(draftProblem(m, 30), null);
  assert.equal(draftProblem(m, 5), null);
  assert.equal(draftProblem(m, 120), null);
  assert.equal(draftProblem(m, 4)?.key, "ops.settings.problem.range");
  assert.deepEqual(draftProblem(m, 121)?.values, { min: 5, max: 120 });
  assert.equal(draftProblem(m, 2.5)?.key, "ops.settings.problem.integer");
  assert.equal(draftProblem(m, null)?.key, "ops.settings.problem.number");
  assert.equal(draftProblem(m, Number.NaN)?.key, "ops.settings.problem.number");
});

test("a number with one limit says which", () => {
  const min = meta({ key: "a", type: "integer", control: "number", min: 0 });
  assert.equal(draftProblem(min, -1)?.key, "ops.settings.problem.min");
  const max = meta({ key: "a", type: "integer", control: "number", max: 9 });
  assert.equal(draftProblem(max, 10)?.key, "ops.settings.problem.max");
  const none = meta({ key: "a", type: "number", control: "number" });
  assert.equal(draftProblem(none, 1.5), null);
});

test("a list refuses blank and repeated entries", () => {
  const m = meta({ key: "a", type: "json", control: "custom", default: [] });
  assert.equal(draftProblem(m, []), null);
  assert.equal(draftProblem(m, ["x.example.com"]), null);
  assert.equal(draftProblem(m, ["x.example.com", " "])?.key, "ops.settings.problem.blank");
  assert.equal(
    draftProblem(m, ["x.example.com", "x.example.com "])?.key,
    "ops.settings.problem.duplicate",
  );
  assert.deepEqual(valueToSave(m, [" x.example.com "]), ["x.example.com"]);
});

test("typed number text becomes a number, or nothing", () => {
  assert.equal(numberFrom("12"), 12);
  assert.equal(numberFrom(" 7.5 "), 7.5);
  assert.equal(numberFrom(""), null);
  assert.equal(numberFrom("abc"), null);
});

test("values compare by content and a missing value equals null", () => {
  assert.equal(sameValue(["a"], ["a"]), true);
  assert.equal(sameValue(["a"], ["b"]), false);
  assert.equal(sameValue(undefined, null), true);
  assert.equal(sameValue(0, null), false);
});

test("a group's name falls back to words when the catalogue has none", () => {
  assert.equal(humanise("staffIdentity"), "Staff identity");
  assert.equal(humanise("dataExport"), "Data export");
  assert.equal(humanise("chat"), "Chat");
});

test("values read as words: on / off, options in their language, units, lists, no braces", () => {
  const words = {
    tr: (k: string, f?: string) => (k === "setting.unit.hours" ? "hours" : (f ?? k)),
    on: "On",
    off: "Off",
    none: "Not set",
  };
  assert.equal(displayValue(meta({ key: "a" }), true, words), "On");
  assert.equal(displayValue(meta({ key: "a" }), false, words), "Off");
  assert.equal(displayValue(meta({ key: "a" }), "", words), "Not set");
  assert.equal(displayValue(meta({ key: "a" }), null, words), "Not set");
  assert.equal(displayValue(meta({ key: "a", unit: "setting.unit.hours" }), 24, words), "24 hours");
  assert.equal(displayValue(meta({ key: "a" }), 0, words), "0");
  const withOptions = meta({ key: "a", options: [opt("none"), opt("eu")] });
  assert.equal(displayValue(withOptions, "eu", words), "eu");
  assert.equal(displayValue(withOptions, ["none", "eu"], words), "none, eu");
  assert.equal(displayValue(meta({ key: "a" }), [], words), "Not set");
  assert.equal(displayValue(meta({ key: "a" }), { ios: "1.0" }, words), "ios: 1.0");
});

test("a module switched off or a security floor changed asks for care; the rest does not", () => {
  const mod = meta({ key: "modules.payments", type: "boolean", control: "switch" });
  assert.equal(careOf(mod, true, false), "module");
  assert.equal(careOf(mod, false, true), null);
  assert.equal(careOf(mod, true, true), null);
  const sec = meta({ key: "security.password.minLength", type: "integer", control: "number" });
  assert.equal(careOf(sec, 8, 12), "security");
  assert.equal(careOf(sec, 8, 8), null);
  assert.equal(careOf(meta({ key: "support.mailbox" }), "a", "b"), null);
});

test("a deletion kill switch turned on asks for care; turning it off does not", () => {
  for (const key of [
    "retention.purge.enabled",
    "platform.legacySettings.delete.enabled",
    "studio.eventMaps.purge.enabled",
  ]) {
    const sw = meta({ key, type: "boolean", control: "switch" });
    assert.equal(careOf(sw, false, true), "deletion", key);
    assert.equal(careOf(sw, null, true), "deletion", key);
    assert.equal(careOf(sw, true, false), null, key);
    assert.equal(careOf(sw, true, true), null, key);
  }
  // A switch that merely mentions deletion in its name is not one of them.
  assert.equal(careOf(meta({ key: "retention.purge.days" }), 30, 60), null);
});

test("a legal setting text is one legal-fallback.keys lists, and only it gets the pending line (ACA-2987)", () => {
  const file = readFileSync(
    new URL("../../../../../../packages/figentra/i18n/legal-fallback.keys", import.meta.url),
    "utf8",
  );
  const listed = new Set(file.split("\n").filter((l) => l.trim() !== "" && !l.startsWith("#")));
  for (const key of LEGAL_SETTING_TEXTS) assert.ok(listed.has(key), key);
  const deletion = meta({
    key: "retention.account.deletionGraceDays",
    description: "setting.retention.account.deletionGraceDays.description",
  });
  assert.deepEqual(legalTextsOf(deletion), [
    "setting.retention.account.deletionGraceDays.description",
  ]);
  assert.deepEqual(legalTextsOf(meta({ key: "retention.purge.days" })), []);
});
