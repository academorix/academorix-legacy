import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import { syncReplyTo } from "../actions/reply-to.action";
import {
  CODE_TTL_MINUTES,
  MAX_ATTEMPTS,
  MAX_SENDS_PER_HOUR,
} from "../functions/reply-to-rules.function";
import {
  confirmReplyToCode,
  issueReplyToCode,
  replyToRow,
} from "../services/reply-to-store.service";

/*
 * Spec 057 §4.3 (V.7, row 15.20): the academy's Reply-To reaches its mail only once a code
 * mailed to the address was entered. Saving the setting mails the code (the `settings-changed`
 * subscription calls `syncReplyTo`; `encore test` doesn't deliver Pub/Sub, so the tests call it),
 * GET / POST /tenancy/branding/reply-to[/code|/confirm] manage it, and `brandingFor` carries the
 * address only while it is verified. Tenant-isolated (RLS ENABLE + FORCE) and managers only.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = {
    authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }),
  };
  const coach = {
    authData: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }),
  };
  /** Save `branding.email.replyTo` as the owner, then run what the subscription runs. */
  const lastMailed = async () => (await tenancy.devReplyToCode(owner)).code;
  const save = async (address: string) => {
    const before = await lastMailed();
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "branding.email.replyTo", value: address },
      owner,
    );
    const r = await syncReplyTo(t.tenantId);
    // The settings-changed subscription runs the same sync (encore test delivers Pub/Sub), and
    // whichever runs first issues the code; the other sees it and answers `unchanged`. So a code
    // mailed by this save is read from what was actually mailed, not from who sent it. When the
    // subscription won, `unchanged` means its code is issued and its mail under way: the dev store
    // gets the code once that mail is handed over (mailCode), so wait for that step, never for
    // Pub/Sub delivery. A save that issued nothing new keeps its own answer.
    if (r.kind === "unchanged") {
      for (let i = 0; i < 50; i += 1) {
        const now = await lastMailed();
        if (now && now !== before) return { kind: "issued" as const, code: now };
        await new Promise((ok) => setTimeout(ok, 100));
      }
    }
    return r;
  };
  const view = () => tenancy.replyToVerification(owner);
  const confirm = (c: string, key = idem()) =>
    tenancy.confirmReplyTo({ idempotencyKey: key, code: c }, owner);
  const replyTo = async () =>
    (await tenancy.brandingFor({ tenantId: t.tenantId })).branding?.email.replyTo ?? null;
  return { ...t, owner, coach, save, view, confirm, replyTo };
}

type Academy = Awaited<ReturnType<typeof academy>>;

const issuedCode = (r: { kind: string; code?: string }) => {
  if (r.kind !== "issued" || !r.code) throw new Error(`expected a code, got ${r.kind}`);
  return r.code;
};

const wrongOf = (c: string) => (c === "000000" ? "111111" : "000000");

describe("reply-to verification — save, confirm, brandingFor", () => {
  let A: Academy;
  let codeA: string;

  beforeAll(async () => {
    A = await academy("rta");
  });

  it("with no address saved: status none, and nothing to send or confirm", async () => {
    const v = await A.view();
    expect(v).toMatchObject({ status: "none", address: null, canManage: true });
    expect(v.codeTtlMinutes).toBe(CODE_TTL_MINUTES);
    expect(await code(tenancy.sendReplyToCode({ idempotencyKey: idem() }, A.owner))).toBe(
      "failed_precondition",
    );
    expect(await code(A.confirm("123456"))).toBe("failed_precondition");
  });

  it("an Academorix address is refused by the setting's validator", async () => {
    expect(await code(A.save("team@academorix.com"))).toBe("invalid_argument");
  });

  it("saving an address mails a code and keeps the address pending", async () => {
    codeA = issuedCode(await A.save(" Office@RTA.example "));
    expect(codeA).toMatch(/^\d{6}$/);
    const v = await A.view();
    expect(v).toMatchObject({
      status: "pending",
      address: "office@rta.example",
      attemptsLeft: MAX_ATTEMPTS,
      verifiedAt: null,
    });
    expect(v.codeSentAt).not.toBeNull();
    expect(Date.parse(v.codeExpiresAt ?? "")).toBeGreaterThan(Date.now());
    // The 60 s wait between two codes runs from this send.
    expect(v.resendAvailableAt).not.toBeNull();
  });

  it("the code is stored only as a salted hash", async () => {
    const orm = await getOrm();
    const rows = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute<{ code_hash: string; code_salt: string }[]>(
        "SELECT code_hash, code_salt FROM reply_to_verifications",
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(codeA);
  });

  it("a pending address is not on academy mail", async () => {
    expect(await A.replyTo()).toBeNull();
  });

  it("saving the same address again sends no new code", async () => {
    expect((await syncReplyTo(A.tenantId)).kind).toBe("unchanged");
  });

  it("asking for a new code inside the 60 s wait is refused and sends nothing", async () => {
    expect(await code(tenancy.sendReplyToCode({ idempotencyKey: idem() }, A.owner))).toBe(
      "resource_exhausted",
    );
  });

  it("the local-only dev endpoint answers the last code mailed, to a manager", async () => {
    expect((await tenancy.devReplyToCode(A.owner)).code).toBe(codeA);
    expect(await code(tenancy.devReplyToCode(A.coach))).toBe("permission_denied");
  });

  it("a code that isn't six digits is refused before a try is counted", async () => {
    expect(await code(A.confirm("12ab56"))).toBe("invalid_argument");
    expect((await A.view()).attemptsLeft).toBe(MAX_ATTEMPTS);
  });

  it("a wrong code is refused and counted", async () => {
    expect(await code(A.confirm(wrongOf(codeA)))).toBe("invalid_argument");
    expect((await A.view()).attemptsLeft).toBe(MAX_ATTEMPTS - 1);
    expect(await A.replyTo()).toBeNull();
  });

  it("the right code verifies the address; brandingFor then carries it", async () => {
    const key = idem();
    const v = await A.confirm(codeA.replace(/^(\d{3})/, "$1 "), key);
    expect(v.status).toBe("verified");
    expect(v.verifiedAt).not.toBeNull();
    expect(v).toMatchObject({ codeExpiresAt: null, attemptsLeft: 0 });
    expect(await A.replyTo()).toBe("office@rta.example");
    // A retry with the same key answers the same, without a second verification.
    expect((await A.confirm(codeA, key)).status).toBe("verified");
  });

  it("the code is dropped once used; a verified address needs no new code", async () => {
    const row = await replyToRow(A.tenantId);
    expect(row).toMatchObject({ status: "verified", code_hash: null, code_salt: null });
    const v = await tenancy.sendReplyToCode({ idempotencyKey: idem() }, A.owner);
    expect(v.status).toBe("verified");
  });

  it("changing the address drops the verification and mails the new one a code", async () => {
    const r = await A.save("frontdesk@rta.example");
    // The academy's hourly cap allows it; the 60 s wait applies to codes asked for by hand only.
    expect(r.kind).toBe("issued");
    expect(await A.view()).toMatchObject({ status: "pending", address: "frontdesk@rta.example" });
    expect(await A.replyTo()).toBeNull();
    // The old code doesn't verify the new address.
    expect(await code(A.confirm(codeA))).toBe("invalid_argument");
    expect((await A.confirm(issuedCode(r))).status).toBe("verified");
    expect(await A.replyTo()).toBe("frontdesk@rta.example");
  });

  it("clearing the address forgets it and takes it off academy mail", async () => {
    expect((await A.save("")).kind).toBe("cleared");
    expect(await A.view()).toMatchObject({ status: "none", address: null, verifiedAt: null });
    expect(await A.replyTo()).toBeNull();
    const row = await replyToRow(A.tenantId);
    expect(row).toMatchObject({ address: "", status: "pending", verified_at: null });
    // Saving the previously verified address again starts over with a code.
    expect((await A.save("frontdesk@rta.example")).kind).toBe("issued");
    expect((await A.view()).status).toBe("pending");
  });
});

describe("reply-to verification — who may manage it", () => {
  let A: Academy;

  beforeAll(async () => {
    A = await academy("rtp");
    await A.save("office@rtp.example");
  });

  it("a member without settings.tenant.edit sees the status, not the address or the code", async () => {
    const v = await tenancy.replyToVerification(A.coach);
    expect(v).toMatchObject({
      status: "pending",
      address: null,
      codeSentAt: null,
      codeExpiresAt: null,
      attemptsLeft: 0,
      resendAvailableAt: null,
      canManage: false,
    });
  });

  it("they can neither ask for a code nor enter one", async () => {
    expect(await code(tenancy.sendReplyToCode({ idempotencyKey: idem() }, A.coach))).toBe(
      "permission_denied",
    );
    expect(
      await code(tenancy.confirmReplyTo({ idempotencyKey: idem(), code: "123456" }, A.coach)),
    ).toBe("permission_denied");
    expect((await A.view()).attemptsLeft).toBe(MAX_ATTEMPTS);
  });

  it("a caller without an academy is refused", async () => {
    const none = { authData: authAs({ tenantID: null }) };
    expect(await code(tenancy.replyToVerification(none))).not.toBe("ok");
    expect(await code(tenancy.sendReplyToCode({ idempotencyKey: idem() }, none))).not.toBe("ok");
  });
});

describe("reply-to verification — code limits (store)", () => {
  let C: Academy;
  const ADDRESS = "limits@rtl.example";

  beforeAll(async () => {
    C = await academy("rtl");
  });

  it("a code stops working after its time, even when it is right", async () => {
    const t0 = new Date();
    const r = await issueReplyToCode(C.tenantId, ADDRESS, "manual", null, t0);
    if (r.kind !== "issued") throw new Error(r.kind);
    const late = new Date(t0.getTime() + (CODE_TTL_MINUTES * 60 + 1) * 1000);
    expect(await confirmReplyToCode(C.tenantId, ADDRESS, r.code, "usr_x", late)).toEqual({
      kind: "expired",
    });
  });

  it("after the wrong-code allowance even the right code is refused", async () => {
    const t0 = new Date(Date.now() + 61_000);
    const r = await issueReplyToCode(C.tenantId, ADDRESS, "manual", null, t0);
    if (r.kind !== "issued") throw new Error(r.kind);
    for (let left = MAX_ATTEMPTS - 1; left >= 0; left--)
      expect(await confirmReplyToCode(C.tenantId, ADDRESS, wrongOf(r.code), "usr_x", t0)).toEqual({
        kind: "mismatch",
        attemptsLeft: left,
      });
    expect(await confirmReplyToCode(C.tenantId, ADDRESS, r.code, "usr_x", t0)).toEqual({
      kind: "expired",
    });
  });

  it("a code for one address doesn't verify another", async () => {
    expect(
      await confirmReplyToCode(C.tenantId, "other@rtl.example", "123456", "usr_x", new Date()),
    ).toEqual({ kind: "nothing" });
  });

  it("hand-asked codes wait 60 s, and the academy gets at most the hourly cap", async () => {
    const D = await academy("rth");
    const t0 = new Date();
    const at = (s: number) => new Date(t0.getTime() + s * 1000);
    expect((await issueReplyToCode(D.tenantId, ADDRESS, "manual", null, at(0))).kind).toBe(
      "issued",
    );
    expect((await issueReplyToCode(D.tenantId, ADDRESS, "manual", null, at(30))).kind).toBe("wait");
    for (let i = 1; i < MAX_SENDS_PER_HOUR; i++)
      expect((await issueReplyToCode(D.tenantId, ADDRESS, "manual", null, at(i * 61))).kind).toBe(
        "issued",
      );
    const capped = await issueReplyToCode(
      D.tenantId,
      ADDRESS,
      "manual",
      null,
      at(MAX_SENDS_PER_HOUR * 61),
    );
    expect(capped).toEqual({ kind: "wait", until: at(3600) });
    // A save to a new address over the cap records it as pending without a code.
    const saved = await issueReplyToCode(
      D.tenantId,
      "new@rth.example",
      "save",
      null,
      at(MAX_SENDS_PER_HOUR * 61 + 1),
    );
    expect(saved.kind).toBe("wait");
    expect(await replyToRow(D.tenantId)).toMatchObject({
      address: "new@rth.example",
      status: "pending",
      code_hash: null,
    });
    // Once the hour is over the academy can be mailed again.
    expect(
      (await issueReplyToCode(D.tenantId, "new@rth.example", "manual", null, at(3601))).kind,
    ).toBe("issued");
  });
});

/*
 * Tenant isolation, both layers: B can't read, enter a code for, update or delete A's
 * verification; an unwrapped query sees nothing (RLS fail-closed). The tenant comes from AuthData
 * only — the endpoints take no tenant id.
 */
describe("reply-to verification — tenant isolation", () => {
  let A: Academy;
  let B: Academy;
  let codeA: string;

  beforeAll(async () => {
    A = await academy("rtia");
    B = await academy("rtib");
    codeA = issuedCode(await A.save("office@rtia.example"));
  });

  it("read: B's view and store never show A's address", async () => {
    expect(await B.view()).toMatchObject({ status: "none", address: null });
    expect(await replyToRow(B.tenantId)).toBeNull();
  });

  it("confirm: A's code entered by B verifies nothing", async () => {
    expect(await code(B.confirm(codeA))).toBe("failed_precondition");
    const codeB = issuedCode(await B.save("office@rtib.example"));
    // B now has its own pending address: A's code is just a wrong code there (in the one-in-a-
    // million case both codes match, a plainly wrong code stands in).
    const typed = codeB === codeA ? wrongOf(codeB) : codeA;
    expect(await code(B.confirm(typed))).toBe("invalid_argument");
    expect(await A.view()).toMatchObject({ status: "pending", attemptsLeft: MAX_ATTEMPTS });
    expect(await A.replyTo()).toBeNull();
  });

  it("list / update / delete: B's context sees and changes none of A's rows", async () => {
    const orm = await getOrm();
    const aUuid = fromPublicId("tenant", A.tenantId);
    const seen = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        "SELECT count(*)::int AS n FROM reply_to_verifications WHERE tenant_id = ?::uuid",
        [aUuid],
      ),
    );
    expect(seen[0]?.n).toBe(0);
    const updated = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ tenant_id: string }[]>(
        `UPDATE reply_to_verifications SET status = 'verified' WHERE tenant_id = ?::uuid
         RETURNING tenant_id`,
        [aUuid],
      ),
    );
    expect(updated).toEqual([]);
    const deleted = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ tenant_id: string }[]>(
        "DELETE FROM reply_to_verifications WHERE tenant_id = ?::uuid RETURNING tenant_id",
        [aUuid],
      ),
    );
    expect(deleted).toEqual([]);
    expect(await replyToRow(A.tenantId)).toMatchObject({
      address: "office@rtia.example",
      status: "pending",
    });
  });

  it("insert: B's context can't write a row for A", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO reply_to_verifications (tenant_id, address, status)
           VALUES (?::uuid, 'evil@x.example', 'verified')`,
          [fromPublicId("tenant", A.tenantId)],
        ),
      ),
    ).rejects.toThrow();
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM reply_to_verifications");
    expect(rows[0]?.n).toBe(0);
  });

  it("A's own code still verifies A", async () => {
    expect((await A.confirm(codeA)).status).toBe("verified");
    expect(await A.replyTo()).toBe("office@rtia.example");
    expect((await B.view()).status).toBe("pending");
  });
});
