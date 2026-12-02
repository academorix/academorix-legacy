import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiModelOption, AiOwnKeyRow, AiOwnKeysView } from "@academorix/domain";

import {
  isStaleOwnKey,
  ownKeyCanSave,
  ownKeyChoice,
  ownKeyRows,
  ownKeyStatusKey,
  ownKeyStatusTone,
} from "../ai-own-key-model.ts";

const model = (id: string, over: Partial<AiModelOption> = {}): AiModelOption => ({
  id,
  label: id,
  state: "available",
  reason: null,
  reasonText: null,
  regions: ["eu-north-1"],
  provider: "p1",
  region: "eu-north-1",
  otherRegions: [],
  price: null,
  notes: [],
  checkedAt: null,
  ...over,
});

const row = (id: string, over: Partial<AiOwnKeyRow> = {}): AiOwnKeyRow => ({
  id,
  label: `Label ${id}`,
  allowedByOps: true,
  ownKey: { set: false, setAt: null, setByName: null },
  status: "not_configured",
  models: [model("m1")],
  ...over,
});

const view = (over: Partial<AiOwnKeysView> = {}): AiOwnKeysView => ({
  canEdit: true,
  choice: "default",
  providers: [row("p1"), row("p2")],
  ...over,
});

test("only the providers Ops allows are drawn, in the server's order", () => {
  const rows = ownKeyRows(
    view({ providers: [row("p1"), row("px", { allowedByOps: false }), row("p2")] }),
  );
  assert.deepEqual(
    rows.map((r) => r.id),
    ["p1", "p2"],
  );
});

test("models: retired hidden, available first, a not-yet one greyed with the server's sentence", () => {
  const [r] = ownKeyRows(
    view({
      providers: [
        row("p1", {
          models: [
            model("old", { state: "retired" }),
            model("later", {
              state: "not_yet",
              reason: "access_not_granted",
              reasonText: "Access to this model is not granted yet.",
            }),
            model("now", { notes: ["not_named_in_addendum"] }),
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(
    r!.models.map((m) => [m.id, m.selectable, m.reasonText]),
    [
      ["now", true, null],
      ["later", false, "Access to this model is not granted yet."],
    ],
  );
  // A note informs; it never greys a row.
  assert.deepEqual(r!.models[0]!.notes, ["not_named_in_addendum"]);
});

test("a key's actions follow the server's row; a read-only caller has none; the key is never shown", () => {
  const set = row("p1", {
    ownKey: { set: true, setAt: "2026-11-19T10:00:00Z", setByName: "Reem" },
  });
  const rows = ownKeyRows(view({ providers: [row("p0"), set] }));
  assert.deepEqual(rows[0]!.actions, ["set"]);
  assert.deepEqual(rows[1]!.actions, ["test", "replace", "remove"]);
  assert.equal(rows[1]!.setByName, "Reem");
  assert.deepEqual(ownKeyRows(view({ canEdit: false, providers: [set] }))[0]!.actions, []);
  for (const r of rows) assert.ok(!(r.actions as string[]).includes("show"));
  // Nothing in a row can hold a stored value.
  assert.ok(!Object.keys(rows[1]!).some((k) => /key$|secret|value/i.test(k) && k !== "set"));
});

test("the academy's choice is shown beside the keys; a provider Ops dropped reads as the default", () => {
  assert.deepEqual(ownKeyChoice(view()), { kind: "default" });
  assert.deepEqual(ownKeyChoice(view({ choice: "p2" })), { kind: "provider", label: "Label p2" });
  assert.deepEqual(
    ownKeyChoice(
      view({ choice: "p2", providers: [row("p1"), row("p2", { allowedByOps: false })] }),
    ),
    { kind: "default" },
  );
  assert.equal(ownKeyRows(view({ choice: "p2" })).find((r) => r.chosen)?.id, "p2");
});

test("save needs a typed key of a plausible length and nothing in flight", () => {
  assert.equal(ownKeyCanSave("", false), false);
  assert.equal(ownKeyCanSave("  abc ", false), false);
  assert.equal(ownKeyCanSave("sk-12345678", false), true);
  assert.equal(ownKeyCanSave("sk-12345678", true), false);
});

test("status: every kind has a word key and a tone; ready is the only success", () => {
  const kinds = [
    "not_configured",
    "key_rejected",
    "no_credit",
    "model_unavailable",
    "ready",
    "not_checked",
  ] as const;
  for (const k of kinds) assert.equal(ownKeyStatusKey(k), `console.ai.key.status.${k}`);
  assert.deepEqual(
    kinds.filter((k) => ownKeyStatusTone(k) === "success"),
    ["ready"],
  );
  assert.equal(ownKeyStatusTone("key_rejected"), "danger");
  assert.equal(ownKeyStatusTone("not_checked"), "warning");
});

test("a stale write is the server's `aborted`", () => {
  assert.equal(isStaleOwnKey({ code: "aborted", message: "x" }), true);
  assert.equal(isStaleOwnKey({ code: "validation" }), false);
  assert.equal(isStaleOwnKey(new Error("boom")), false);
  assert.equal(isStaleOwnKey(null), false);
});
