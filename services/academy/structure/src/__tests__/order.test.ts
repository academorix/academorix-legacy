import { newPublicId } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { structure, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";

/*
 * The order of the three writes of this service (create, update, archive a custom attribute),
 * pinned through what a caller and the audit topic can see:
 *
 *   permission  ->  input checks (prepare)  ->  Idempotency-Key checks and replay lookup
 *               ->  one transaction  ->  audit (only when something changed)  ->  answer
 *
 * Permission comes before the key is looked at and before a replay is served; input checks come
 * before the key; a replay runs nothing (no second row, no second audit line); a no-op and a
 * failure audit nothing. The order is a safety property (a replay must never answer a caller who
 * lost the right, ADR 0050 decision 3), so any change to how these endpoints are built, by hand or
 * by the service generator, must keep every case here green without editing it.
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

/** Calls started together: each promise gets its handler in the same tick. */
const failures = (ps: Promise<unknown>[]) => Promise.all(ps.map(failure));

// A header that is missing is refused by Encore before the handler runs; an empty one reaches it.
const noKey = "";

const MISSING_KEY = "Idempotency-Key header is required";

const draft = (key: string) => ({
  key,
  entityType: "enrollment",
  sportKey: null,
  type: "select",
  label: { en: key },
  validation: { options: ["S", "M", "L"] },
});

interface World {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  coach: AuthData;
}

// One tenant per case, so a list or an audit count never carries another case's rows.
async function world(): Promise<World> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "order group",
    slug: testSlug("ord"),
    name: "order academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)], name: "owner" }),
    coach: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)], name: "coach" }),
  };
}

describe("order of the custom-attribute writes", () => {
  const audits = vi.spyOn(auditRecorded, "publish");

  // Block bodies: a function returned from a hook is run as its teardown (the spy would be called
  // with no `this`).
  beforeAll(() => {
    audits.mockClear();
  });
  afterAll(() => {
    audits.mockRestore();
  });

  /** The custom-attribute audit lines this tenant published, oldest first. */
  const lines = (tenantId: string, action?: string) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter(
        (m) =>
          m.tenantId === tenantId &&
          m.action.startsWith("custom_attribute.") &&
          (!action || m.action === action),
      );

  it("O1 permission is checked before the key", async () => {
    const w = await world();
    const f = await structure.createCustomAttribute(
      { idempotencyKey: idem(), ...draft("kit_size") },
      { authData: w.owner },
    );
    const denied = {
      code: "permission_denied",
      message: "missing permission structure.edit",
      stable: "missing_permission",
    };

    // A coach with no key is told about the permission, on every write.
    expect(
      await failure(
        structure.createCustomAttribute(
          { idempotencyKey: noKey, ...draft("school") },
          { authData: w.coach },
        ),
      ),
    ).toEqual(denied);
    expect(
      await failure(
        structure.updateCustomAttribute(
          { idempotencyKey: noKey, id: f.id, type: "text" },
          { authData: w.coach },
        ),
      ),
    ).toEqual(denied);
    expect(
      await failure(
        structure.archiveCustomAttribute(
          { idempotencyKey: noKey, id: f.id },
          { authData: w.coach },
        ),
      ),
    ).toEqual(denied);

    // The owner with no key is told about the key.
    const missing = {
      code: "invalid_argument",
      message: MISSING_KEY,
      stable: "idempotency_key_required",
    };
    expect(
      await failure(
        structure.createCustomAttribute(
          { idempotencyKey: noKey, ...draft("school") },
          { authData: w.owner },
        ),
      ),
    ).toEqual(missing);
    expect(
      await failure(
        structure.updateCustomAttribute(
          { idempotencyKey: noKey, id: f.id, type: "text" },
          { authData: w.owner },
        ),
      ),
    ).toEqual(missing);
    expect(
      await failure(
        structure.archiveCustomAttribute(
          { idempotencyKey: noKey, id: f.id },
          { authData: w.owner },
        ),
      ),
    ).toEqual(missing);
  });

  it("O2 the id is checked before the key", async () => {
    const w = await world();

    // An id of another kind, no key: the id error, not the key message.
    for (const e of await failures([
      structure.archiveCustomAttribute(
        { idempotencyKey: noKey, id: "reg_0000" },
        { authData: w.owner },
      ),
      structure.updateCustomAttribute(
        { idempotencyKey: noKey, id: "reg_0000", type: "text" },
        { authData: w.owner },
      ),
    ])) {
      expect(e).not.toBe("ok");
      expect(e).toMatchObject({ code: "invalid_argument", stable: "invalid_input" });
      expect((e as Stable).message).toContain("customAttribute id");
      expect((e as Stable).message).not.toBe(MISSING_KEY);
    }

    // A well-formed id, no key: now the key message (the row is never looked up).
    for (const r of await failures([
      structure.archiveCustomAttribute(
        { idempotencyKey: noKey, id: newPublicId("customAttribute") },
        { authData: w.owner },
      ),
      structure.updateCustomAttribute(
        { idempotencyKey: noKey, id: newPublicId("customAttribute"), type: "text" },
        { authData: w.owner },
      ),
    ])) {
      expect(r).toEqual({
        code: "invalid_argument",
        message: MISSING_KEY,
        stable: "idempotency_key_required",
      });
    }
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O3 a replay returns the first answer and runs nothing", async () => {
    const w = await world();
    const key = idem();
    const first = await structure.createCustomAttribute(
      { idempotencyKey: key, ...draft("kit_size") },
      { authData: w.owner },
    );
    const again = await structure.createCustomAttribute(
      { idempotencyKey: key, ...draft("kit_size") },
      { authData: w.owner },
    );
    expect(again).toEqual(first);
    expect(again.id).toBe(first.id);
    expect((await structure.listCustomAttributes({}, { authData: w.owner })).items).toHaveLength(1);

    const created = lines(w.tenantId, "custom_attribute.created");
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      action: "custom_attribute.created",
      idempotencyKey: key,
      target: { type: "custom_attribute", id: first.id },
    });
    expect(lines(w.tenantId)).toHaveLength(1);
  });

  it("O4 permission is checked before a replay is served", async () => {
    const w = await world();
    const userID = newPublicId("user");
    const asOwner = authAs({
      tenantID: w.tenantId,
      userID,
      grants: [grant("owner", w.rootPath)],
      name: "member",
    });
    const asCoach = authAs({
      tenantID: w.tenantId,
      userID,
      grants: [grant("coach", w.rootPath)],
      name: "member",
    });
    const key = idem();
    const stored = await structure.createCustomAttribute(
      { idempotencyKey: key, ...draft("kit_size") },
      { authData: asOwner },
    );
    expect(stored.key).toBe("kit_size");

    // The same member, the same key, the right withdrawn: refused, not the stored body.
    expect(
      await failure(
        structure.createCustomAttribute(
          { idempotencyKey: key, ...draft("kit_size") },
          { authData: asCoach },
        ),
      ),
    ).toEqual({
      code: "permission_denied",
      message: "missing permission structure.edit",
      stable: "missing_permission",
    });
    expect(lines(w.tenantId)).toHaveLength(1);
  });

  it("O5 a no-op archive audits nothing, and neither does its replay", async () => {
    const w = await world();
    const f = await structure.createCustomAttribute(
      { idempotencyKey: idem(), ...draft("kit_size") },
      { authData: w.owner },
    );
    const k1 = idem();
    const once = await structure.archiveCustomAttribute(
      { idempotencyKey: k1, id: f.id },
      { authData: w.owner },
    );
    expect(once.archived).toBe(true);
    expect(lines(w.tenantId, "custom_attribute.archived")).toHaveLength(1);

    // A second archive with a new key changes nothing: still one line.
    const twice = await structure.archiveCustomAttribute(
      { idempotencyKey: idem(), id: f.id },
      { authData: w.owner },
    );
    expect(twice.archived).toBe(true);
    expect(lines(w.tenantId, "custom_attribute.archived")).toHaveLength(1);

    // A replay of the first key answers the first body and still adds nothing.
    const replay = await structure.archiveCustomAttribute(
      { idempotencyKey: k1, id: f.id },
      { authData: w.owner },
    );
    expect(replay).toEqual(once);
    const archived = lines(w.tenantId, "custom_attribute.archived");
    expect(archived).toHaveLength(1);
    expect(archived[0]).toMatchObject({
      idempotencyKey: k1,
      target: { type: "custom_attribute", id: f.id },
    });
  });

  it("O6 an update that narrows the rules also records the version change", async () => {
    const w = await world();
    const f = await structure.createCustomAttribute(
      { idempotencyKey: idem(), ...draft("kit_size") },
      { authData: w.owner },
    );
    const fields = (m: { changes: { field: string }[] }) => m.changes.map((c) => c.field);

    const wideKey = idem();
    const wider = await structure.updateCustomAttribute(
      { idempotencyKey: wideKey, id: f.id, validation: { options: ["S", "M", "L", "XL"] } },
      { authData: w.owner },
    );
    expect(wider.version).toBe(1);
    const narrowKey = idem();
    const narrower = await structure.updateCustomAttribute(
      { idempotencyKey: narrowKey, id: f.id, validation: { options: ["M", "L", "XL"] } },
      { authData: w.owner },
    );
    expect(narrower.version).toBe(2);

    const updated = lines(w.tenantId, "custom_attribute.updated");
    expect(updated).toHaveLength(2);
    expect(updated.map((m) => m.idempotencyKey)).toEqual([wideKey, narrowKey]);
    expect(updated.map(fields)).toEqual([["definition"], ["definition", "version"]]);
    expect(updated[1]!.changes[1]).toMatchObject({ field: "version", before: 1, after: 2 });
    expect(updated[1]).toMatchObject({ target: { type: "custom_attribute", id: f.id } });
  });

  it("O7 a refused write stores nothing and audits nothing", async () => {
    const w = await world();
    await structure.createCustomAttribute(
      { idempotencyKey: idem(), ...draft("kit_size") },
      { authData: w.owner },
    );
    expect(lines(w.tenantId)).toHaveLength(1);

    // The same field key again is refused inside the transaction.
    const key = idem();
    expect(
      await failure(
        structure.createCustomAttribute(
          { idempotencyKey: key, ...draft("kit_size") },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument", stable: "structure_invalid_argument" });
    expect(lines(w.tenantId)).toHaveLength(1);
    const list = await structure.listCustomAttributes({}, { authData: w.owner });
    expect(list.items.map((i) => i.key)).toEqual(["kit_size"]);

    // The refusal was not remembered: the same Idempotency-Key still runs a corrected request.
    const fixed = await structure.createCustomAttribute(
      { idempotencyKey: key, ...draft("school") },
      { authData: w.owner },
    );
    expect(fixed.key).toBe("school");
    expect(lines(w.tenantId, "custom_attribute.created")).toHaveLength(2);
  });
});
