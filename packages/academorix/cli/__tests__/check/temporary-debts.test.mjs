import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  activeDebt,
  allDebts,
  debtReport,
  validateDebt,
} from "../../src/core/scripts/check/temporary-debts.script.mjs";

const good = {
  owner: "console-revamp",
  reason: "A reason that is long enough.",
  restoreBy: "2026-12-15",
  note: "Temporary, owner approved. Owner: console-revamp. Restore by 15 Dec 2026 (2026-12-15). Old value: 475.",
  old: { ceiling: 475 },
  allow: { ceiling: 478 },
};
const file = (obj) => {
  const f = join(mkdtempSync(join(tmpdir(), "debts-")), "d.json");
  writeFileSync(f, JSON.stringify(obj));
  return f;
};

test("an entry holds through its restore-by date, then the check is strict again", () => {
  const f = file({ x: good });
  assert.equal(activeDebt("x", { today: "2026-11-17", file: f }).allow.ceiling, 478);
  assert.notEqual(activeDebt("x", { today: "2026-12-15", file: f }), null);
  assert.equal(activeDebt("x", { today: "2026-12-16", file: f }), null);
  assert.equal(activeDebt("nobody", { today: "2026-11-17", file: f }), null);
});

test("an entry without its note, owner, reason, date, old value or allowance fails closed (throws)", () => {
  for (const patch of [
    { note: undefined },
    { note: "too short" },
    {
      note: "Temporary. Restore by 15 Dec 2026 (2026-12-15). Old value: 475, with no owner named at all.",
    },
    {
      note: "Temporary. Owner: console-revamp. Restore by 15 Dec 2026. Old value: 475, no ISO date given.",
    },
    { owner: "" },
    { reason: "" },
    { restoreBy: "15 Dec 2026" },
    { restoreBy: "2026-13-40" },
    { old: undefined },
    { allow: undefined },
  ])
    assert.throws(
      () => activeDebt("x", { today: "2026-11-17", file: file({ x: { ...good, ...patch } }) }),
      /temporary debt "x"/,
    );
  assert.throws(() => validateDebt("x", null));
});

test("every committed entry is valid and ends by 15 Dec 2026", () => {
  const all = allDebts();
  // The file was read (an object). No floor on the count: paying a debt removes its entry, and an
  // empty file is the goal.
  assert.equal(typeof all, "object");
  assert.ok(all !== null && !Array.isArray(all));
  for (const [id, d] of Object.entries(all)) assert.ok(d.restoreBy <= "2026-12-15", id);
});

test("the report lists every entry soonest first, with days left and negative once past", () => {
  const f = file({
    b: { ...good, restoreBy: "2026-12-15" },
    a: { ...good, restoreBy: "2026-11-20", note: good.note.replace("2026-12-15", "2026-11-20") },
  });
  const rows = debtReport({ today: "2026-11-18", file: f });
  assert.deepEqual(
    rows.map((r) => [r.id, r.daysLeft]),
    [
      ["a", 2],
      ["b", 27],
    ],
  );
  assert.equal(debtReport({ today: "2026-11-22", file: f })[0].daysLeft, -2);
});
