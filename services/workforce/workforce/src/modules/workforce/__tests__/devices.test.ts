import { generateKeyPairSync } from "node:crypto";

import { stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { _resetModuleCache } from "../functions/authz.function";

/*
 * W5, staff phone binding: a person asks to bind their phone, a manager approves, the earlier phone becomes `replaced`, nobody
 * decides their own request unless they are the only manager, a key in use cannot bind to a second account, only the fingerprint
 * is ever returned, and one academy never reads another's. The module flag and the manager roll are stood in for (spies).
 */

/** A real P-256 public key per name (SPKI DER, base64url), as a phone's secure chip exports it; the same name, the same key. */
const keys = new Map<string, string>();
const key = (n: string): string => {
  let k = keys.get(n);
  if (!k) {
    k = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
      .publicKey.export({ type: "spki", format: "der" })
      .toString("base64url");
    keys.set(n, k);
  }
  return k;
};

const fail = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: "ok", code: undefined as string | undefined };
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return { status: err.code ?? String(e), code: stableCodeIn(err.details) };
  }
};

interface Academy {
  tenantId: string;
  owner: AuthData;
  otherManager: AuthData;
  staff: AuthData;
  colleague: AuthData;
  guardian: AuthData;
}

async function academy(prefix: string): Promise<Academy> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string, name: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, t.rootPath)], name });
  return {
    tenantId: t.tenantId,
    owner: as("owner", "Olivia Owner"),
    otherManager: as("owner", "Max Manager"),
    staff: as("coach", "Lina Staff"),
    colleague: as("coach", "Omar Colleague"),
    guardian: as("guardian", "Sara Parent"),
  };
}

let A: Academy;
let B: Academy;
let managers: string[] = [];

beforeAll(async () => {
  A = await academy("wda");
  B = await academy("wdb");
  vi.spyOn(config, "moduleFlag").mockResolvedValue({
    on: true,
    source: "store",
    killSwitch: "clear",
    academyOff: false,
  });
  vi.spyOn(iam, "effectiveHolders").mockImplementation((async () => ({
    userIds: managers,
  })) as never);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => {
  managers = [A.owner.userID, A.otherManager.userID];
  _resetModuleCache();
});

const ask = (w: AuthData, k: string, label = "Lina's iPhone") =>
  workforce.askDevice(
    { idempotencyKey: idem(), label, platform: "ios", publicKey: key(k) },
    { authData: w },
  );

describe("ask", () => {
  it("is for a staff member: a guardian is refused, a bad key or label is invalid", async () => {
    expect(await fail(ask(A.guardian, "g1"))).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
    expect(
      await fail(
        workforce.askDevice(
          { idempotencyKey: idem(), label: "x", platform: "ios", publicKey: "short" },
          { authData: A.staff },
        ),
      ),
    ).toMatchObject({ status: "invalid_argument", code: "workforce_device_key_invalid" });
    expect((await fail(ask(A.staff, "g2", "  "))).code).toBe("workforce_device_label_invalid");
  });

  it("refuses a key a presence proof could never be checked with (ACA-1975)", async () => {
    const other = generateKeyPairSync("ec", { namedCurve: "secp256k1" })
      .publicKey.export({ type: "spki", format: "der" })
      .toString("base64url");
    for (const publicKey of [other, "fixture-public-key-material".padEnd(64, "k")])
      expect(
        await fail(
          workforce.askDevice(
            { idempotencyKey: idem(), label: "Old phone", platform: "android", publicKey },
            { authData: A.staff },
          ),
        ),
      ).toMatchObject({ status: "invalid_argument", code: "workforce_device_key_invalid" });
  });

  it("records a request that never returns the key, and allows one open request at a time", async () => {
    const w = await academy("wdo");
    const d = await ask(w.staff, "o1");
    expect(d).toMatchObject({ status: "requested", platform: "ios", canDecide: false });
    expect(d.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(d)).not.toContain(key("o1"));
    expect((await fail(ask(w.staff, "o2"))).code).toBe("workforce_device_request_open");
  });

  it("refuses a key already in use, without saying whose", async () => {
    const w = await academy("wdk");
    await ask(w.staff, "k1");
    const r = await fail(ask(w.colleague, "k1"));
    expect(r.code).toBe("workforce_device_key_in_use");
  });
});

describe("decide", () => {
  it("lets a manager approve; the earlier phone becomes replaced", async () => {
    const w = await academy("wdd");
    managers = [w.owner.userID, w.otherManager.userID];
    const first = await ask(w.staff, "d1");
    await workforce.approveDevice({ id: first.id, idempotencyKey: idem() }, { authData: w.owner });
    const second = await ask(w.staff, "d2", "Lina's new phone");
    const done = await workforce.approveDevice(
      { id: second.id, idempotencyKey: idem(), note: "Welcome" },
      { authData: w.otherManager },
    );
    expect(done).toMatchObject({ status: "active", decisionNote: "Welcome" });
    const all = await workforce.listDevices({ staffId: w.staff.userID }, { authData: w.owner });
    expect(Object.fromEntries(all.items.map((d) => [d.id, d.status]))).toEqual({
      [first.id]: "replaced",
      [second.id]: "active",
    });
  });

  it("narrows a manager's read to their own phones with their own staff id (the work-phone screen)", async () => {
    const w = await academy("wdm");
    managers = [w.owner.userID, w.otherManager.userID];
    const theirs = await ask(w.staff, "m1");
    const mine = await ask(w.otherManager, "m2", "Max's phone");
    // Without a staff id a manager is answered everyone's phones, a colleague's request included.
    const all = await workforce.listDevices({}, { authData: w.otherManager });
    expect(all.items.map((d) => d.id)).toEqual(expect.arrayContaining([theirs.id, mine.id]));
    const own = await workforce.listDevices(
      { staffId: w.otherManager.userID },
      { authData: w.otherManager },
    );
    expect(own.items.map((d) => d.id)).toEqual([mine.id]);
    expect(own.items.every((d) => d.staffId === w.otherManager.userID)).toBe(true);
  });

  it("refuses a decision on an already closed request", async () => {
    const w = await academy("wdc");
    managers = [w.owner.userID, w.otherManager.userID];
    const d = await ask(w.staff, "c1");
    await workforce.rejectDevice(
      { id: d.id, idempotencyKey: idem(), note: "Not yours" },
      { authData: w.owner },
    );
    const r = await fail(
      workforce.approveDevice({ id: d.id, idempotencyKey: idem() }, { authData: w.owner }),
    );
    expect(r).toMatchObject({ status: "aborted", code: "workforce_device_closed" });
  });

  it("never lets a manager decide their own request unless they are the only manager", async () => {
    const w = await academy("wds");
    managers = [w.owner.userID, w.otherManager.userID];
    const mine = await ask(w.owner, "s1", "Olivia's phone");
    expect(
      (
        await fail(
          workforce.approveDevice({ id: mine.id, idempotencyKey: idem() }, { authData: w.owner }),
        )
      ).status,
    ).toBe("permission_denied");
    managers = [w.owner.userID];
    const done = await workforce.approveDevice(
      { id: mine.id, idempotencyKey: idem() },
      { authData: w.owner },
    );
    expect(done.status).toBe("active");
  });

  it("is for managers: a colleague cannot approve", async () => {
    const w = await academy("wdp");
    const d = await ask(w.staff, "p1");
    expect(
      (
        await fail(
          workforce.approveDevice({ id: d.id, idempotencyKey: idem() }, { authData: w.colleague }),
        )
      ).status,
    ).toBe("permission_denied");
  });
});

describe("revoke and read", () => {
  it("lets a person end their own phone and a manager any, and hides it from others", async () => {
    const w = await academy("wdr");
    managers = [w.owner.userID, w.otherManager.userID];
    const d = await ask(w.staff, "r1");
    await workforce.approveDevice({ id: d.id, idempotencyKey: idem() }, { authData: w.owner });
    expect(
      (
        await fail(
          workforce.revokeDevice({ id: d.id, idempotencyKey: idem() }, { authData: w.colleague }),
        )
      ).status,
    ).toBe("not_found");
    const own = await workforce.revokeDevice(
      { id: d.id, idempotencyKey: idem(), note: "Lost it" },
      { authData: w.staff },
    );
    expect(own).toMatchObject({ status: "revoked", decisionNote: "Lost it" });
    const mine = await workforce.listDevices({}, { authData: w.colleague });
    expect(mine.items).toEqual([]);
    expect((await workforce.listDevices({}, { authData: w.staff })).items).toHaveLength(1);
  });

  it("never reads another academy's phones", async () => {
    await ask(B.staff, "x1");
    const r = await workforce.listDevices({}, { authData: A.owner });
    expect(r.items.every((d) => d.staffId !== B.staff.userID)).toBe(true);
  });
});
