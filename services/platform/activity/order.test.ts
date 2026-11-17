import { newPublicId } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from "vitest";
import { activity } from "~encore/clients";

import { authAs, idem } from "../../lib/testing";
import { auditRecorded } from "../../platform/audit/events";
import { activityWorld, type ActivityWorld } from "./test-world";

/*
 * The order of the four endpoints the generator wraps (service.declaration.ts), pinned through
 * what a caller and the audit topic can see. Meant to stay green without an edit across the move
 * from hand-written to generated:
 *
 *   write  permission -> input check (prepare) -> key check and replay lookup
 *          -> one transaction -> audit line only when something changed -> answer
 *   read   permission -> input check (prepare) -> the transaction
 *
 * The six comment endpoints are still by hand and keep their own tests (activity.test.ts,
 * board-comments.test.ts); the cursor format of the thread read is not touched.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("missing_permission", ...), if any. */
  stable: string | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
// An empty key (the header present, its value empty): a missing header is refused by Encore
// while decoding the request, before any code of ours runs, so it cannot show our order.
const noKey = "";

const denied = (key: string): Stable => ({
  code: "permission_denied",
  message: `missing permission ${key}`,
  stable: "missing_permission",
});

let W: ActivityWorld;
/** Signed in to the academy with no grant at all: not even `console.access`. */
let nobody: ActivityWorld["owner"];
const as = (authData: ActivityWorld["owner"]) => ({ authData });

beforeAll(async () => {
  W = await activityWorld("act-order");
  nobody = authAs({
    tenantID: W.tenantId,
    userID: newPublicId("user"),
    name: "Nobody Test",
    grants: [],
  });
});

describe("order of issueRecordQr and revokeRecordQr (generated writes)", () => {
  // The spy is made in a hook, once Encore's runtime has set its topics up; one made while the
  // file is collected wraps a publish that is not wired yet (a suite error, not a test failure).
  let audits: MockInstance<typeof auditRecorded.publish>;
  beforeAll(() => {
    audits = vi.spyOn(auditRecorded, "publish").mockResolvedValue("msg");
  });
  afterAll(() => audits.mockRestore());

  /** The audit lines this tenant published for `action`, oldest first. */
  const lines = (action: string) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.tenantId === W.tenantId && m.action === action);

  it("A1 the permission is checked before the id check and before the key", async () => {
    // A coach (no workspace) with a malformed id and no key is told about the permission.
    expect(
      await failure(
        activity.issueRecordQr({ idempotencyKey: noKey, publicId: "nope" }, as(W.coach)),
      ),
    ).toEqual(denied("console.workspace"));

    // The owner with a malformed id and no key is told about the id.
    expect(
      await failure(
        activity.issueRecordQr({ idempotencyKey: noKey, publicId: "nope" }, as(W.owner)),
      ),
    ).toMatchObject({ code: "invalid_argument", message: "not a record id" });

    // The owner with a good id and no key is told about the key.
    expect(
      await failure(
        activity.issueRecordQr(
          { idempotencyKey: noKey, publicId: newPublicId("athlete") },
          as(W.owner),
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: "Idempotency-Key header is required",
      stable: "idempotency_key_required",
    });
    expect(lines("record_qr.issued").filter((m) => m.actor.userId === W.coach.userID)).toHaveLength(
      0,
    );
  });

  it("A2 a refused id stores nothing under the key", async () => {
    const key = idem();
    expect(
      await failure(activity.issueRecordQr({ idempotencyKey: key, publicId: "nope" }, as(W.owner))),
    ).toMatchObject({ code: "invalid_argument" });
    // The same key then works for a good id: the refusal was not stored as the answer.
    const id = newPublicId("athlete");
    const qr = await activity.issueRecordQr({ idempotencyKey: key, publicId: id }, as(W.owner));
    expect(qr).toMatchObject({ publicId: id, type: "athlete" });
  });

  it("A3 a replay returns the first answer, one token and one audit line", async () => {
    const key = idem();
    const id = newPublicId("athlete");
    const first = await activity.issueRecordQr({ idempotencyKey: key, publicId: id }, as(W.owner));
    const again = await activity.issueRecordQr({ idempotencyKey: key, publicId: id }, as(W.owner));
    expect(again).toEqual(first);
    expect((await activity.recordQrTokens({ publicId: id }, as(W.owner))).tokens).toHaveLength(1);
    const mine = lines("record_qr.issued").filter((m) => m.idempotencyKey === key);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      target: { type: "record_qr", id: first.id, parent: { type: "athlete", id } },
    });
  });

  it("A4 revoke checks the permission, then the id, and audits only a real change", async () => {
    expect(
      await failure(activity.revokeRecordQr({ id: "nope", idempotencyKey: noKey }, as(W.coach))),
    ).toEqual(denied("console.workspace"));
    expect(
      await failure(activity.revokeRecordQr({ id: "nope", idempotencyKey: idem() }, as(W.owner))),
    ).toMatchObject({ code: "invalid_argument" });

    const qr = await activity.issueRecordQr(
      { idempotencyKey: idem(), publicId: newPublicId("team") },
      as(W.owner),
    );
    const k1 = idem();
    const k2 = idem();
    const first = await activity.revokeRecordQr({ id: qr.id, idempotencyKey: k1 }, as(W.owner));
    // A second revoke with a new key changes nothing: same answer, no new audit line.
    const second = await activity.revokeRecordQr({ id: qr.id, idempotencyKey: k2 }, as(W.owner));
    expect(second).toEqual(first);
    const revoked = lines("record_qr.revoked").filter((m) => m.target.id === qr.id);
    expect(revoked).toHaveLength(1);
    expect(revoked[0]!.idempotencyKey).toBe(k1);
  });
});

describe("order of resolveRecordRef and recordQrTokens (generated reads)", () => {
  it("A5 the permission is checked before the input", async () => {
    // No console.access: told about the permission, not the display id.
    expect(
      await failure(activity.resolveRecordRef({ displayId: "not a display id" }, as(nobody))),
    ).toEqual(denied("console.access"));
    // A coach has console.access: told about the display id.
    expect(
      await failure(activity.resolveRecordRef({ displayId: "not a display id" }, as(W.coach))),
    ).toMatchObject({ code: "invalid_argument", message: "not a display id" });

    // A coach has no console.workspace: told about the permission, not the id.
    expect(await failure(activity.recordQrTokens({ publicId: "nope" }, as(W.coach)))).toEqual(
      denied("console.workspace"),
    );
    expect(await failure(activity.recordQrTokens({ publicId: "nope" }, as(W.owner)))).toMatchObject(
      { code: "invalid_argument", message: "not a record id" },
    );
  });
});
