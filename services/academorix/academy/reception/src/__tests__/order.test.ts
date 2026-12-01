import { ERROR_CODE_FIELD, READ_ONLY_REASON, SUSPENDED_REASON } from "@academorix/domain";
import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { reception as frontdesk } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { auditRecorded } from "../../../../../platform/audit/src/infra/topics";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../operations/scheduling/src/__tests__/test-world";

/*
 * The order of the generated endpoints of this service, pinned through what a caller and the audit
 * topic can see. The write is `openTill`; the reads are `dayPassVenues`, `dayPasses`, `tillState`,
 * `tillDay`, `tillReceipt` and `approvals`.
 *
 *   write  (openTill):  session (tenant)  ->  permission `payments.record_desk`  ->  input check (the float)
 *                       ->  Idempotency-Key checks and replay lookup
 *                       ->  inside the replay: the tenancy read, then one transaction
 *                       ->  audit `till.opened` (after the commit)  ->  answer
 *   reads:              session (tenant)  ->  role check, then the date / id / settings step  ->  database
 *
 * Permission comes before the float and the float before the key; a replay runs nothing (no second
 * row, no second audit line, and another caller with the same key is not served the first answer);
 * a refusal is never remembered; a role check comes before the date or the id is judged. The order
 * is a safety property (a replay must never answer a caller who lost the right, ADR 0050), so any
 * change to how these endpoints are built, by hand or by the service generator, must keep every
 * case here green without editing it. The visitor, station and desk check-in endpoints, the day
 * pass sale and the other till writes are written by hand and are covered by their own tests.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("front_desk_...", ...), if any. */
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

/** Calls started together: each promise gets its handler in the same tick. */
const failures = (ps: Promise<unknown>[]) => Promise.all(ps.map(failure));

// A header that is missing is refused by Encore before the handler runs; an empty one reaches it.
const noKey = "";

const MISSING_KEY = {
  code: "invalid_argument",
  message: "Idempotency-Key header is required",
  stable: "idempotency_key_required",
};

const BAD_FLOAT = {
  code: "invalid_argument",
  message: "The float is a whole, non-negative amount",
  stable: "front_desk_float_is_whole_non",
};

const NOT_A_DESK = {
  code: "permission_denied",
  message: "missing permission payments.record_desk",
  stable: "missing_permission",
};

const BAD_DATE = {
  code: "invalid_argument",
  message: "date is YYYY-MM-DD",
  stable: "front_desk_date_is_yyyy_mm_dd",
};

describe("order of the generated front-desk endpoints", () => {
  const audits = vi.spyOn(auditRecorded, "publish");
  let w: OpsWorld;

  beforeAll(async () => {
    audits.mockClear();
    w = await opsWorld("deskorder");
  });
  // A block body: a function returned from a hook is run as its teardown.
  afterAll(() => {
    audits.mockRestore();
  });

  /** A desk user of this academy nobody has used yet (a till belongs to one cashier). */
  const desk = (name = "Dina Desk", path = w.rootPath): AuthData =>
    authAs({ tenantID: w.tenantId, grants: [grant("front_desk", path)], name });

  /** The `till.opened` lines this caller published, oldest first. */
  const opened = (who: AuthData) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter(
        (m) =>
          m.tenantId === w.tenantId && m.action === "till.opened" && m.actor.userId === who.userID,
      );

  it("O1 openTill: permission, then the float, then the key", async () => {
    const d = desk();

    // A coach with a bad float and no key is refused for the permission, never told about the float.
    expect(
      await failure(
        frontdesk.openTill({ idempotencyKey: noKey, floatMinor: -1 }, { authData: w.coach }),
      ),
    ).toEqual(NOT_A_DESK);

    // The desk with a bad float and no key (or a bad key): the float error, never the key message.
    for (const [key, floatMinor] of [
      [noKey, -1],
      [noKey, 1.5],
      ["short", -1],
    ] as const)
      expect(
        await failure(frontdesk.openTill({ idempotencyKey: key, floatMinor }, { authData: d })),
      ).toEqual(BAD_FLOAT);

    // A valid float with no key, and with a malformed key: now the key checks speak.
    expect(
      await failure(
        frontdesk.openTill({ idempotencyKey: noKey, floatMinor: 100 }, { authData: d }),
      ),
    ).toEqual(MISSING_KEY);
    expect(
      await failure(
        frontdesk.openTill({ idempotencyKey: "short", floatMinor: 100 }, { authData: d }),
      ),
    ).toMatchObject({ code: "invalid_argument", stable: "idempotency_key_invalid" });

    // Nothing above opened a till or audited anything: the desk can still open one now.
    expect(opened(d)).toHaveLength(0);
    expect(await frontdesk.tillState({ authData: d })).toMatchObject({ session: null });
  });

  it("O2 openTill: the session comes first", async () => {
    // No academy entered: the tenant error wins over the permission and the float.
    const nowhere = authAs({ tenantID: null, name: "nowhere" });
    expect(
      await failure(
        frontdesk.openTill({ idempotencyKey: noKey, floatMinor: -1 }, { authData: nowhere }),
      ),
    ).toEqual({
      code: "failed_precondition",
      message: "no active tenant; switch tenant first",
      stable: "no_active_tenant",
    });
  });

  it("O3 openTill: one transaction, one audit line, a replay runs nothing", async () => {
    // A desk user whose first (only) grant is the branch: the audit scope is that path, not the root.
    const d = desk("Bashir Branch", w.branch.path);
    const key = idem();
    const first = await frontdesk.openTill(
      { idempotencyKey: key, floatMinor: 20_000 },
      { authData: d },
    );
    expect(first).toMatchObject({
      status: "open",
      mine: true,
      cashierName: "Bashir Branch",
      currency: "AED",
    });
    expect(first.totals.float).toEqual({ amountMinor: 20_000, currency: "AED" });

    // Exactly one line: the caller's FIRST granted path as scope, the cashier session as target
    // with the cashier's name as label, the float as the only change (an integer, class internal),
    // and the request's key.
    const [line, ...rest] = opened(d);
    expect(rest).toHaveLength(0);
    expect(line).toMatchObject({
      scopePath: d.grantedPaths[0],
      target: { type: "cashier_session", id: first.id, label: "Bashir Branch" },
      changes: [{ field: "floatMinor", after: 20_000, class: "internal" }],
      idempotencyKey: key,
    });
    expect(line!.scopePath).not.toBe(w.rootPath);

    // The same key from the same caller returns the first answer and runs nothing again.
    const again = await frontdesk.openTill(
      { idempotencyKey: key, floatMinor: 20_000 },
      { authData: d },
    );
    expect(again).toEqual(first);
    expect(opened(d)).toHaveLength(1);

    // Another desk user with the same key is not served the first answer: a till of their own.
    const other = desk("Dina Desk");
    const theirs = await frontdesk.openTill(
      { idempotencyKey: key, floatMinor: 5_000 },
      { authData: other },
    );
    expect(theirs.id).not.toBe(first.id);
    expect(theirs).toMatchObject({ cashierName: "Dina Desk", mine: true });
    expect(opened(other)).toHaveLength(1);
  });

  it("O4 openTill: a refusal inside the transaction audits nothing and is not remembered", async () => {
    const d = desk();
    await frontdesk.openTill({ idempotencyKey: idem(), floatMinor: 1_000 }, { authData: d });
    expect(opened(d)).toHaveLength(1);

    // A second open with a new key is refused by the row rule, with no second line.
    const failed = idem();
    const refused = {
      code: "failed_precondition",
      message: "Your till is already open",
      stable: "front_desk_your_till_is_already_open",
    };
    expect(
      await failure(
        frontdesk.openTill({ idempotencyKey: failed, floatMinor: 1_000 }, { authData: d }),
      ),
    ).toEqual(refused);
    // The same failing key again fails again (a failure is not stored as an answer).
    expect(
      await failure(
        frontdesk.openTill({ idempotencyKey: failed, floatMinor: 1_000 }, { authData: d }),
      ),
    ).toEqual(refused);
    expect(opened(d)).toHaveLength(1);
  });

  it("O5 the tags still apply: read-only refuses openTill but not the reads; suspended refuses the reads", async () => {
    const d = desk();
    const readOnly = { authData: { ...d, tenantReadOnly: true } };
    const e = await frontdesk
      .openTill({ idempotencyKey: idem(), floatMinor: 100 }, readOnly)
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    expect(opened(d)).toHaveLength(0);
    // Reads stay open in a read-only academy.
    expect(await frontdesk.tillState(readOnly)).toMatchObject({ session: null });
    expect(
      await frontdesk.approvals({}, { authData: { ...w.owner, tenantReadOnly: true } }),
    ).toHaveProperty("rows");

    // A suspended academy refuses everything that carries no child-safety tag.
    const suspended = { authData: { ...d, tenantStatus: "suspended" as const } };
    for (const r of await failures([
      frontdesk.tillState(suspended),
      frontdesk.openTill({ idempotencyKey: idem(), floatMinor: 100 }, suspended),
    ]))
      expect(r).toMatchObject({
        code: "failed_precondition",
        message: SUSPENDED_REASON,
      });
  });

  it("O6 reads: the session, then the role, before the date or the id is judged", async () => {
    // No academy entered: the tenant error wins on every generated read.
    const nowhere = authAs({ tenantID: null, name: "nowhere" });
    const noTenant = {
      code: "failed_precondition",
      message: "no active tenant; switch tenant first",
      stable: "no_active_tenant",
    };
    for (const e of await failures([
      frontdesk.dayPassVenues({ date: "nope" }, { authData: nowhere }),
      frontdesk.dayPasses({ date: "nope" }, { authData: nowhere }),
      frontdesk.tillState({ authData: nowhere }),
      frontdesk.tillDay({ date: "nope" }, { authData: nowhere }),
      frontdesk.tillReceipt({ movementId: "nope" }, { authData: nowhere }),
      frontdesk.approvals({}, { authData: nowhere }),
    ]))
      expect(e).toEqual(noTenant);

    // A guardian with a malformed date is refused for the role; the desk is told about the date.
    const cannot = {
      code: "permission_denied",
      stable: "front_desk_your_role_cannot",
    };
    expect(
      await failure(frontdesk.dayPassVenues({ date: "13/11/2026" }, { authData: w.guardian })),
    ).toMatchObject(cannot);
    expect(
      await failure(frontdesk.dayPasses({ date: "13/11/2026" }, { authData: w.guardian })),
    ).toMatchObject(cannot);
    expect(
      await failure(frontdesk.dayPassVenues({ date: "13/11/2026" }, { authData: w.frontDesk })),
    ).toEqual(BAD_DATE);
    expect(
      await failure(frontdesk.dayPasses({ date: "13/11/2026" }, { authData: w.frontDesk })),
    ).toEqual(BAD_DATE);

    // The till reads: a coach is refused for the role, the desk is told about the date.
    const cannotSee = { code: "permission_denied", stable: "front_desk_your_role_cannot_see" };
    expect(await failure(frontdesk.tillState({ authData: w.coach }))).toMatchObject(cannotSee);
    expect(
      await failure(frontdesk.tillDay({ date: "13/11/2026" }, { authData: w.coach })),
    ).toMatchObject(cannotSee);
    expect(
      await failure(frontdesk.tillDay({ date: "13/11/2026" }, { authData: w.frontDesk })),
    ).toEqual(BAD_DATE);

    // The same date, valid, is answered (the date step does not break the happy path).
    expect(
      await frontdesk.dayPasses({ date: "2026-11-17" }, { authData: w.frontDesk }),
    ).toHaveProperty("passes");
    expect(
      await frontdesk.tillDay({ date: "2026-11-17" }, { authData: w.frontDesk }),
    ).toMatchObject({ date: "2026-11-17" });
  });

  it("O7 tillReceipt: the role, then the id, then the row", async () => {
    // A coach is refused for the role before the id is judged.
    expect(
      await failure(frontdesk.tillReceipt({ movementId: "nope" }, { authData: w.coach })),
    ).toMatchObject({ code: "permission_denied", stable: "front_desk_your_role_cannot_see" });

    // The desk with a malformed id: the id error, never not_found.
    const malformed = await failure(
      frontdesk.tillReceipt({ movementId: "nope" }, { authData: w.frontDesk }),
    );
    expect(malformed).not.toBe("ok");
    expect(malformed).toMatchObject({ code: "invalid_argument" });
    expect((malformed as Stable).stable).not.toBe("front_desk_receipt_not_found");

    // A well-formed id of no receipt: not_found.
    expect(
      await failure(
        frontdesk.tillReceipt(
          { movementId: newPublicId("tillMovement") },
          { authData: w.frontDesk },
        ),
      ),
    ).toEqual({
      code: "not_found",
      message: "receipt not found",
      stable: "front_desk_receipt_not_found",
    });
  });

  it("O8 approvals: the inbox role is checked first, and a head coach still gets the clash view", async () => {
    const denied = {
      code: "permission_denied",
      message: "missing permission approvals.view",
      stable: "front_desk_missing_permission_approvals_view",
    };
    for (const who of [w.coach, w.guardian])
      expect(await failure(frontdesk.approvals({}, { authData: who }))).toEqual(denied);

    // A head coach has no inbox but may open it for the clashes addressed to their branch: every
    // other kind is listed as hidden.
    const head = await frontdesk.approvals({}, { authData: w.headCoach });
    expect(head.rows.every((r) => r.kind === "schedule_conflict")).toBe(true);
    expect(head.hiddenKinds).toContain("refund");
    expect(head.hiddenKinds).not.toContain("schedule_conflict");

    // The owner opens the full inbox.
    const owner = await frontdesk.approvals({}, { authData: w.owner });
    expect(owner).toHaveProperty("rows");
    expect(owner).toHaveProperty("counts");
    expect(Array.isArray(owner.hiddenKinds)).toBe(true);
  });

  it("O9 tillState: the settings read and the answer come after the role check", async () => {
    // A coach is refused for the role (the settings service is not asked first); the desk gets its
    // own till (none yet), the reporting threshold and what it may do.
    expect(await failure(frontdesk.tillState({ authData: w.coach }))).toMatchObject({
      code: "permission_denied",
      stable: "front_desk_your_role_cannot_see",
    });
    const d = desk();
    const state = await frontdesk.tillState({ authData: d });
    expect(state).toMatchObject({ session: null, awaitingReview: 0, can: { run: true } });
    expect(Number.isSafeInteger(state.reviewThreshold.amountMinor)).toBe(true);

    // After an open, the same read shows the till as the caller's own.
    await frontdesk.openTill({ idempotencyKey: idem(), floatMinor: 7_500 }, { authData: d });
    expect(await frontdesk.tillState({ authData: d })).toMatchObject({
      session: { status: "open", mine: true },
    });
  });
});
