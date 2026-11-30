import assert from "node:assert/strict";
import { test } from "node:test";
import { signatureTrail } from "../signature-trail-model.ts";

const base = {
  requestedAt: "2026-11-01T09:00:00.000Z",
  signature: null,
  declineReason: null,
  dueOn: "2026-11-15",
  validUntil: null,
};
const trail = (over: object) =>
  signatureTrail({ ...base, effectiveStatus: "pending", ...over } as never);

test("pending: sent, then waiting for the due date", () => {
  assert.deepEqual(
    trail({}).map((s) => [s.id, s.state, s.at]),
    [
      ["sent", "done", base.requestedAt],
      ["waiting", "current", "2026-11-15"],
    ],
  );
});

test("signed carries the signing time", () => {
  const t = trail({
    effectiveStatus: "signed",
    signature: { signedAt: "2026-11-02T10:00:00.000Z" },
  });
  assert.equal(t.at(-1)?.id, "signed");
  assert.equal(t.at(-1)?.at, "2026-11-02T10:00:00.000Z");
});

test("declined keeps the reason and stops", () => {
  const t = trail({ effectiveStatus: "declined", declineReason: "Wrong child" });
  assert.equal(t.at(-1)?.state, "stopped");
  assert.equal(t.at(-1)?.detail, "Wrong child");
});

test("expired after signing shows the signature, then the lapse; there is never a viewed step", () => {
  const t = trail({
    effectiveStatus: "expired",
    signature: { signedAt: "2026-01-02T10:00:00.000Z" },
    validUntil: "2026-11-01",
  });
  assert.deepEqual(
    t.map((s) => s.id),
    ["sent", "signed", "expired"],
  );
  assert.equal(
    ["pending", "signed", "declined", "expired", "cancelled"].some((s) =>
      trail({ effectiveStatus: s }).some((x) => (x.id as string) === "viewed"),
    ),
    false,
  );
});

test("cancelled stops with no time", () => {
  const t = trail({ effectiveStatus: "cancelled" });
  assert.deepEqual(t.at(-1), { id: "cancelled", state: "stopped", at: null, detail: null });
});
