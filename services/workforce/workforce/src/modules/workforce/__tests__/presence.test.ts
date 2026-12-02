import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, scheduling, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { WORKFORCE_CONTRACT_VERSION } from "../../../../../../platform/service-kit/contracts/workforce";
import { authAs, grant, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { _resetModuleCache } from "../functions/authz.function";
import {
  ClockEventRow,
  PresenceChallengeRow,
  PresenceProofRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";

/*
 * ACA-1975, presence proof: a bound phone answers a one-time challenge with its biometric-gated key and the server keeps only a
 * yes / no, the device id and the time; a challenge is answered once and a proof spent once, by its own person, for the purpose
 * and subject it was asked for; a clock event keeps the proof's ids; a manager's manual entry is never a yes and never their
 * own; one academy never reads or spends another's. The module flag, the manager roll, the staff roll and the venue pin are
 * stood in for (spies). Real P-256 keys sign, as the phone's secure chip would.
 */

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

let managers: string[] = [];

/** Binds a fresh P-256 phone key to `who` (asked by them, approved by the owner) and returns its private half. */
async function bindPhone(w: Academy, who: AuthData): Promise<KeyObject> {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicKey = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64url");
  const d = await workforce.askDevice(
    { idempotencyKey: idem(), label: "Work phone", platform: "ios", publicKey },
    { authData: who },
  );
  managers = [w.owner.userID, w.otherManager.userID];
  const approver = who.userID === w.owner.userID ? w.otherManager : w.owner;
  await workforce.approveDevice({ id: d.id, idempotencyKey: idem() }, { authData: approver });
  return pair.privateKey;
}

const signed = (k: KeyObject, text: string) =>
  sign("sha256", Buffer.from(text, "utf8"), k).toString("base64url");

/** The phone's whole answer: a challenge, the OS check (stood in for by holding the key), the signature. */
async function prove(
  who: AuthData,
  k: KeyObject,
  purpose: "clock_in" | "clock_out" | "inspection_visit",
  subject?: string,
) {
  const c = await workforce.requestPresenceChallenge(
    { idempotencyKey: idem(), purpose, ...(subject ? { subject } : {}) },
    { authData: who },
  );
  return workforce.provePresence(
    { idempotencyKey: idem(), challengeId: c.id, signature: signed(k, c.text) },
    { authData: who },
  );
}

let A: Academy;
let B: Academy;

beforeAll(async () => {
  A = await academy("wpa");
  B = await academy("wpb");
  vi.spyOn(config, "moduleFlag").mockResolvedValue({
    on: true,
    source: "store",
    killSwitch: "clear",
    academyOff: false,
  });
  vi.spyOn(iam, "effectiveHolders").mockImplementation((async () => ({
    userIds: managers,
  })) as never);
  vi.spyOn(iam, "activeStaff").mockImplementation((async (req: { userIds: string[] }) => ({
    userIds: req.userIds,
  })) as never);
  vi.spyOn(scheduling, "occupancy").mockImplementation((async () => ({
    timeZone: "Asia/Dubai",
    resources: [],
  })) as never);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => {
  managers = [A.owner.userID, A.otherManager.userID];
  _resetModuleCache();
});

describe("challenge", () => {
  it("is for a staff member with an approved phone", async () => {
    expect(
      await fail(
        workforce.requestPresenceChallenge(
          { idempotencyKey: idem(), purpose: "clock_in" },
          { authData: A.guardian },
        ),
      ),
    ).toEqual({ status: "permission_denied", code: "workforce_missing_permission" });
    expect(
      await fail(
        workforce.requestPresenceChallenge(
          { idempotencyKey: idem(), purpose: "clock_in" },
          { authData: A.colleague },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_presence_no_device" });
  });

  it("names the phone and carries the exact text to sign, with the purpose and subject in it", async () => {
    const w = await academy("wpc");
    await bindPhone(w, w.staff);
    const c = await workforce.requestPresenceChallenge(
      { idempotencyKey: idem(), purpose: "inspection_visit", subject: "ihs_visit1" },
      { authData: w.staff },
    );
    expect(c.id).toMatch(/^wpc_/);
    expect(c.deviceId).toMatch(/^wdv_/);
    expect(c.text).toContain(`challenge:${c.id}`);
    expect(c.text).toContain("purpose:inspection_visit");
    expect(c.text).toContain("subject:ihs_visit1");
    expect(new Date(c.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(60_000);
  });

  it("allows at most five open challenges a person", async () => {
    const w = await academy("wpm");
    await bindPhone(w, w.staff);
    for (let i = 0; i < 5; i++)
      await workforce.requestPresenceChallenge(
        { idempotencyKey: idem(), purpose: "clock_in" },
        { authData: w.staff },
      );
    expect(
      await fail(
        workforce.requestPresenceChallenge(
          { idempotencyKey: idem(), purpose: "clock_in" },
          { authData: w.staff },
        ),
      ),
    ).toEqual({ status: "resource_exhausted", code: "workforce_presence_too_many" });
  });
});

describe("proof", () => {
  it("keeps a yes with the device id and the time, and never the signature", async () => {
    const w = await academy("wpy");
    const k = await bindPhone(w, w.staff);
    const p = await prove(w.staff, k, "clock_in");
    expect(p).toMatchObject({
      method: "device",
      verified: true,
      purpose: "clock_in",
      subject: null,
      staffId: w.staff.userID,
      spent: false,
    });
    expect(p.deviceId).toMatch(/^wdv_/);
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(PresenceProofRow, { id: p.id as never }),
    );
    expect(Object.keys(rows[0]!)).not.toContain("signature");
    expect(JSON.stringify(rows[0])).not.toMatch(/signature/i);
  });

  it("records a no for a signature from another key, and answers each challenge once", async () => {
    const w = await academy("wpn");
    await bindPhone(w, w.staff);
    const stranger = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
    const c = await workforce.requestPresenceChallenge(
      { idempotencyKey: idem(), purpose: "clock_in" },
      { authData: w.staff },
    );
    const no = await workforce.provePresence(
      { idempotencyKey: idem(), challengeId: c.id, signature: signed(stranger, c.text) },
      { authData: w.staff },
    );
    expect(no.verified).toBe(false);
    expect(
      await fail(
        workforce.provePresence(
          { idempotencyKey: idem(), challengeId: c.id, signature: signed(stranger, c.text) },
          { authData: w.staff },
        ),
      ),
    ).toEqual({ status: "aborted", code: "workforce_presence_challenge_used" });
  });

  it("refuses an expired challenge, and someone else's is not found", async () => {
    const w = await academy("wpe");
    const k = await bindPhone(w, w.staff);
    await bindPhone(w, w.colleague);
    const c = await workforce.requestPresenceChallenge(
      { idempotencyKey: idem(), purpose: "clock_in" },
      { authData: w.staff },
    );
    expect(
      await fail(
        workforce.provePresence(
          { idempotencyKey: idem(), challengeId: c.id, signature: signed(k, c.text) },
          { authData: w.colleague },
        ),
      ),
    ).toEqual({ status: "not_found", code: "workforce_presence_challenge_not_found" });
    await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      const row = await em.findOneOrFail(PresenceChallengeRow, { id: c.id as never });
      // Age the whole challenge: the table keeps expires_at after created_at (window_chk), so a
      // challenge made a few minutes ago that has since run out, never one that ends before it starts.
      row.createdAt = new Date(Date.now() - 5 * 60_000);
      row.expiresAt = new Date(Date.now() - 1000);
      await em.flush();
    });
    expect(
      await fail(
        workforce.provePresence(
          { idempotencyKey: idem(), challengeId: c.id, signature: signed(k, c.text) },
          { authData: w.staff },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_presence_challenge_expired" });
  });

  it("is a no once the phone is revoked", async () => {
    const w = await academy("wpr");
    const k = await bindPhone(w, w.staff);
    const c = await workforce.requestPresenceChallenge(
      { idempotencyKey: idem(), purpose: "clock_in" },
      { authData: w.staff },
    );
    const [phone] = (await workforce.listDevices({ status: "active" }, { authData: w.staff }))
      .items;
    await workforce.revokeDevice({ id: phone!.id, idempotencyKey: idem() }, { authData: w.staff });
    const p = await workforce.provePresence(
      { idempotencyKey: idem(), challengeId: c.id, signature: signed(k, c.text) },
      { authData: w.staff },
    );
    expect(p.verified).toBe(false);
  });
});

describe("clock with a proof", () => {
  it("keeps the proof's ids on the event and spends it once", async () => {
    const w = await academy("wpk");
    const k = await bindPhone(w, w.staff);
    const p = await prove(w.staff, k, "clock_in");
    const e = await workforce.clock(
      { idempotencyKey: idem(), kind: "in", proofId: p.id },
      { authData: w.staff },
    );
    expect(e.proof).toMatchObject({ proofId: p.id, deviceId: p.deviceId, verified: true });
    const [row] = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(ClockEventRow, { id: e.id as never }),
    );
    expect(row?.proof).toMatchObject({ v: 1, proofId: p.id, verified: true });
    expect(
      await fail(
        workforce.clock(
          { idempotencyKey: idem(), kind: "in", proofId: p.id },
          { authData: w.staff },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_presence_proof_invalid" });
  });

  it("refuses a no, a proof for the other kind, and someone else's proof, writing nothing", async () => {
    const w = await academy("wpx");
    const k = await bindPhone(w, w.staff);
    await bindPhone(w, w.colleague);
    const out = await prove(w.staff, k, "clock_out");
    const stranger = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
    const no = await prove(w.staff, stranger, "clock_in");
    const mine = await prove(w.staff, k, "clock_in");
    for (const [who, proofId] of [
      [w.staff, out.id],
      [w.staff, no.id],
      [w.colleague, mine.id],
    ] as const)
      expect(
        await fail(
          workforce.clock({ idempotencyKey: idem(), kind: "in", proofId }, { authData: who }),
        ),
      ).toEqual({ status: "failed_precondition", code: "workforce_presence_proof_invalid" });
    const events = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.count(ClockEventRow, {}),
    );
    expect(events).toBe(0);
  });

  it("records a clock event without a proof while the setting is optional (the default)", async () => {
    const w = await academy("wpo");
    const e = await workforce.clock({ idempotencyKey: idem(), kind: "in" }, { authData: w.staff });
    expect(e.proof).toBeNull();
  });
});

describe("manual entry and the contract", () => {
  it("lets a manager record someone else's visit, never a yes and never their own", async () => {
    const w = await academy("wpv");
    const reason = "Phone battery flat at the gate";
    expect(
      await fail(
        workforce.recordManualPresence(
          {
            idempotencyKey: idem(),
            staffId: w.owner.userID,
            purpose: "inspection_visit",
            reason,
          },
          { authData: w.owner },
        ),
      ),
    ).toEqual({ status: "permission_denied", code: "workforce_missing_permission" });
    expect(
      (
        await fail(
          workforce.recordManualPresence(
            { idempotencyKey: idem(), staffId: w.staff.userID, purpose: "clock_in", reason },
            { authData: w.owner },
          ),
        )
      ).code,
    ).toBe("workforce_presence_purpose_invalid");
    expect(
      (
        await fail(
          workforce.recordManualPresence(
            {
              idempotencyKey: idem(),
              staffId: w.staff.userID,
              purpose: "inspection_visit",
              reason,
            },
            { authData: w.colleague },
          ),
        )
      ).status,
    ).toBe("permission_denied");
    const m = await workforce.recordManualPresence(
      {
        idempotencyKey: idem(),
        staffId: w.staff.userID,
        purpose: "inspection_visit",
        subject: "ihs_gate",
        reason,
      },
      { authData: w.owner },
    );
    expect(m).toMatchObject({ method: "manual", verified: false, deviceId: null });
    const use = (acceptManual: boolean) =>
      workforce.usePresenceProof(
        {
          version: WORKFORCE_CONTRACT_VERSION,
          proofId: m.id,
          purpose: "inspection_visit",
          subject: "ihs_gate",
          acceptManual,
        },
        { authData: w.staff },
      );
    expect(await use(false)).toMatchObject({ accepted: false, refusal: "manual_not_accepted" });
    expect(await use(true)).toMatchObject({
      accepted: true,
      proof: { proofId: m.id, method: "manual", verified: false, deviceId: null },
    });
    expect(await use(true)).toMatchObject({ accepted: false, refusal: "used" });
  });

  it("spends the caller's own device proof for the visit it was asked for", async () => {
    const w = await academy("wpu");
    const k = await bindPhone(w, w.staff);
    const p = await prove(w.staff, k, "inspection_visit", "ihs_v1");
    const use = (who: AuthData, subject: string) =>
      workforce.usePresenceProof(
        {
          version: WORKFORCE_CONTRACT_VERSION,
          proofId: p.id,
          purpose: "inspection_visit",
          subject,
        },
        { authData: who },
      );
    expect(await use(w.colleague, "ihs_v1")).toMatchObject({ refusal: "not_found" });
    expect(await use(w.staff, "ihs_v2")).toMatchObject({ refusal: "wrong_purpose" });
    expect(await use(w.staff, "ihs_v1")).toMatchObject({
      version: WORKFORCE_CONTRACT_VERSION,
      moduleOn: true,
      accepted: true,
      refusal: null,
      proof: { proofId: p.id, method: "device", verified: true, deviceId: p.deviceId },
    });
  });

  it("keeps the reader's ref as what spent a proof asked with no subject (the handshake)", async () => {
    const w = await academy("wpr");
    const k = await bindPhone(w, w.staff);
    const p = await prove(w.staff, k, "inspection_visit");
    const ref = "0b8f3a52-6f7e-4c1d-9a3b-2f4e5d6c7b8a";
    const r = await workforce.usePresenceProof(
      { version: WORKFORCE_CONTRACT_VERSION, proofId: p.id, purpose: "inspection_visit", ref },
      { authData: w.staff },
    );
    expect(r).toMatchObject({ accepted: true, proof: { proofId: p.id, verified: true } });
    const bad = await fail(
      workforce.usePresenceProof(
        {
          version: WORKFORCE_CONTRACT_VERSION,
          proofId: p.id,
          purpose: "inspection_visit",
          ref: "not an id!",
        },
        { authData: w.staff },
      ),
    );
    expect(bad.status).toBe("invalid_argument");
  });

  it("answers moduleOn false while the module is off", async () => {
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: false,
    });
    const r = await workforce.usePresenceProof(
      {
        version: WORKFORCE_CONTRACT_VERSION,
        proofId: newPublicId("workforcePresenceProof"),
        purpose: "clock_in",
      },
      { authData: A.staff },
    );
    expect(r).toMatchObject({ moduleOn: false, accepted: false });
  });
});

describe("isolation", () => {
  it("never spends or answers another academy's proof or challenge", async () => {
    const k = await bindPhone(A, A.staff);
    const c = await workforce.requestPresenceChallenge(
      { idempotencyKey: idem(), purpose: "clock_in" },
      { authData: A.staff },
    );
    await bindPhone(B, B.staff);
    expect(
      (
        await fail(
          workforce.provePresence(
            { idempotencyKey: idem(), challengeId: c.id, signature: signed(k, c.text) },
            { authData: B.staff },
          ),
        )
      ).status,
    ).toBe("not_found");
    const p = await workforce.provePresence(
      { idempotencyKey: idem(), challengeId: c.id, signature: signed(k, c.text) },
      { authData: A.staff },
    );
    const r = await workforce.usePresenceProof(
      { version: WORKFORCE_CONTRACT_VERSION, proofId: p.id, purpose: "clock_in" },
      { authData: B.staff },
    );
    expect(r).toMatchObject({ accepted: false, refusal: "not_found" });
  });
});
