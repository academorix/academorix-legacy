import { randomUUID } from "node:crypto";

import { withGlobal } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import { getOrm } from "../../../database/orm";
import {
  CODE_WINDOW_SECONDS,
  HANDSHAKE_TTL_MS,
  MAX_ATTEMPTS,
  tokenHashOf,
} from "../functions/rules";
import {
  beginHandshake,
  completePublic,
  confirmInApp,
  handshakeStatus,
  issueContactCode,
  saveLicenceContact,
  type BegunHandshake,
  type SpendPresence,
} from "../functions/store";

/*
 * ACA-859, the CTO's cases: replay, expiry, wrong academy and brute force, for the academy's app and
 * for the public page; the token is single use and only its hash is stored. A fixed test key and a
 * fixed clock: the real secret is never read (secret.ts answers a development key under `encore test`).
 */

const KEY = Buffer.from("test-only-handshake-key", "utf8");
const T0 =
  Math.floor(Date.now() / (CODE_WINDOW_SECONDS * 1000)) * CODE_WINDOW_SECONDS * 1000 + 1000;
const REP = { role: "manager" as const, displayName: "Sara Ali" };

let orm: MikroORM;
beforeAll(async () => {
  orm = await getOrm();
});

const tx = <T>(fn: (em: EntityManager) => Promise<T>) => withGlobal(orm, fn);

interface World {
  authorityId: string;
  inspectorId: string;
  academy: string;
  academyRef: string;
}

const world = (): World => ({
  authorityId: `aut_${randomUUID()}`,
  inspectorId: `usr_${randomUUID()}`,
  academy: randomUUID(),
  academyRef: `LIC-${randomUUID().slice(0, 8)}`,
});

const begin = (w: World, at = T0, academy: string | null = w.academy, inspectionId = "insp_1") =>
  tx((em) =>
    beginHandshake(em, KEY, at, {
      authorityId: w.authorityId,
      inspectorId: w.inspectorId,
      inspectionId,
      phase: "start",
      academyRef: w.academyRef,
      academyTenantUuid: academy,
    }),
  );

const confirm = (academy: string, code: string, at = T0, userId = "usr_member_1") =>
  tx((em) =>
    confirmInApp(em, KEY, at, { academyTenantUuid: academy, userId, code, representative: REP }),
  );

const codeNow = (b: BegunHandshake) => b.codes[0]!.code;
const wrongCode = (b: BegunHandshake) => String((Number(codeNow(b)) + 1) % 1e8).padStart(8, "0");

describe("begin", () => {
  it("answers codes for every window of its ten minutes and a token that is stored as a hash only", async () => {
    const w = world();
    const b = await begin(w);
    expect(b.codes.length).toBeGreaterThanOrEqual(2);
    for (const c of b.codes) expect(c.code).toMatch(/^\d{8}$/);
    expect(Date.parse(b.expiresAt) - T0).toBe(HANDSHAKE_TTL_MS);
    const rows = await tx((em) =>
      em.execute<{ token_hash: string; nonce: string }[]>(
        "SELECT token_hash, nonce FROM inspection_handshakes WHERE id = ?::uuid",
        [b.handshakeId],
      ),
    );
    expect(rows[0]!.token_hash).toBe(tokenHashOf(b.publicToken));
    expect(JSON.stringify(rows)).not.toContain(b.publicToken);
    expect(JSON.stringify(rows)).not.toContain(codeNow(b));
  });

  it("a new handshake for the same inspection and phase cancels the open one", async () => {
    const w = world();
    const first = await begin(w);
    const second = await begin(w);
    expect(await confirm(w.academy, codeNow(first))).toEqual({ refused: "code_invalid" });
    expect(await confirm(w.academy, codeNow(second))).toMatchObject({
      handshakeId: second.handshakeId,
    });
  });

  it("only the inspector who began it reads its state", async () => {
    const w = world();
    const b = await begin(w);
    const read = (who: { authorityId: string; inspectorId: string }) =>
      tx((em) => handshakeStatus(em, T0, who, b.handshakeId));
    expect(await read(w)).toMatchObject({ state: "open", attemptsLeft: MAX_ATTEMPTS });
    expect(await read({ ...w, inspectorId: "usr_other" })).toBeNull();
    expect(await read({ ...w, authorityId: "aut_other" })).toBeNull();
  });
});

describe("the academy's own app", () => {
  it("confirms with the code on the inspector's phone; the inspector sees who and when", async () => {
    const w = world();
    const b = await begin(w);
    const r = await confirm(w.academy, codeNow(b));
    expect(r).toEqual({
      handshakeId: b.handshakeId,
      phase: "start",
      confirmedAt: new Date(T0).toISOString(),
      representative: REP,
    });
    const s = await tx((em) => handshakeStatus(em, T0, w, b.handshakeId));
    expect(s).toMatchObject({
      state: "confirmed",
      confirmedVia: "academy_app",
      representative: REP,
    });
  });

  it("replay: the same person again gets the same confirmation; anyone else is refused", async () => {
    const w = world();
    const b = await begin(w);
    const first = await confirm(w.academy, codeNow(b));
    expect(await confirm(w.academy, codeNow(b))).toEqual(first);
    expect(await confirm(w.academy, codeNow(b), T0, "usr_member_2")).toEqual({
      refused: "already_confirmed",
    });
  });

  it("wrong academy: another academy's member never matches the code", async () => {
    const w = world();
    const b = await begin(w);
    const elsewhere = randomUUID();
    expect(await confirm(elsewhere, codeNow(b))).toEqual({ refused: "code_invalid" });
    // The visited academy can still confirm: a try elsewhere spends none of its attempts.
    expect(await confirm(w.academy, codeNow(b))).toMatchObject({ handshakeId: b.handshakeId });
  });

  it("an academy off Academorix (no academy id) cannot be confirmed from any app", async () => {
    const w = world();
    const b = await begin(w, T0, null);
    expect(await confirm(w.academy, codeNow(b))).toEqual({ refused: "code_invalid" });
  });

  it("expiry: the code works in its window and the next, never after ten minutes", async () => {
    const w = world();
    const b = await begin(w);
    expect(await confirm(w.academy, codeNow(b), T0 + HANDSHAKE_TTL_MS)).toEqual({
      refused: "code_invalid",
    });
    const w2 = world();
    const b2 = await begin(w2);
    expect(await confirm(w2.academy, codeNow(b2), T0 + 2 * CODE_WINDOW_SECONDS * 1000)).toEqual({
      refused: "code_invalid",
    });
    expect(await confirm(w2.academy, codeNow(b2), T0 + CODE_WINDOW_SECONDS * 1000)).toMatchObject({
      handshakeId: b2.handshakeId,
    });
  });

  it("brute force: five wrong codes lock the handshake, and then even the right one is refused", async () => {
    const w = world();
    const b = await begin(w);
    for (let i = 1; i < MAX_ATTEMPTS; i += 1)
      expect(await confirm(w.academy, wrongCode(b))).toEqual({ refused: "code_invalid" });
    expect(await confirm(w.academy, wrongCode(b))).toEqual({ refused: "locked" });
    expect(await confirm(w.academy, codeNow(b))).toEqual({ refused: "code_invalid" });
    const s = await tx((em) => handshakeStatus(em, T0, w, b.handshakeId));
    expect(s).toMatchObject({ state: "locked", attemptsLeft: 0 });
  });
});

describe("presence (ACA-1975)", () => {
  const PROOF_AT = new Date(T0 - 30_000).toISOString();
  /** A fake of the workforce contract's spend: records which handshakes it was asked for. */
  const spender = (answer: Awaited<ReturnType<SpendPresence>>) => {
    const asked: string[] = [];
    const spend: SpendPresence = async (handshakeId) => {
      asked.push(handshakeId);
      return answer;
    };
    return { asked, spend };
  };
  const deviceYes = {
    ok: true as const,
    proof: {
      proofId: "wpp_test_1",
      method: "device" as const,
      verified: true,
      deviceId: "wdv_test_1",
      at: PROOF_AT,
    },
  };
  const confirmWith = (
    academy: string,
    code: string,
    spend: SpendPresence,
    userId = "usr_member_1",
  ) =>
    tx((em) =>
      confirmInApp(em, KEY, T0, {
        academyTenantUuid: academy,
        userId,
        code,
        representative: REP,
        spendPresence: spend,
      }),
    );

  it("spends the proof for the matched handshake; the inspector sees the yes and the time, never the ids", async () => {
    const w = world();
    const b = await begin(w);
    const s = spender(deviceYes);
    const r = await confirmWith(w.academy, codeNow(b), s.spend);
    expect(s.asked).toEqual([b.handshakeId]);
    expect(r).toMatchObject({
      handshakeId: b.handshakeId,
      presence: { method: "device", verified: true, at: PROOF_AT },
    });
    const status = await tx((em) => handshakeStatus(em, T0, w, b.handshakeId));
    expect(status).toMatchObject({
      state: "confirmed",
      presence: { method: "device", verified: true, at: PROOF_AT },
    });
    expect(JSON.stringify(status)).not.toContain("wdv_test_1");
    expect(JSON.stringify(status)).not.toContain("wpp_test_1");
    const rows = await tx((em) =>
      em.execute<{ presence_proof_id: string; presence_device_id: string }[]>(
        "SELECT presence_proof_id, presence_device_id FROM inspection_handshakes WHERE id = ?::uuid",
        [b.handshakeId],
      ),
    );
    expect(rows[0]).toEqual({ presence_proof_id: "wpp_test_1", presence_device_id: "wdv_test_1" });
  });

  it("a wrong code never spends a proof and still counts the try", async () => {
    const w = world();
    const b = await begin(w);
    const s = spender(deviceYes);
    expect(await confirmWith(w.academy, wrongCode(b), s.spend)).toEqual({
      refused: "code_invalid",
    });
    expect(s.asked).toEqual([]);
    const status = await tx((em) => handshakeStatus(em, T0, w, b.handshakeId));
    expect(status?.attemptsLeft).toBe(MAX_ATTEMPTS - 1);
  });

  it("a refused proof confirms nothing and counts no try", async () => {
    const w = world();
    const b = await begin(w);
    const s = spender({ ok: false, reason: "stale" });
    expect(await confirmWith(w.academy, codeNow(b), s.spend)).toEqual({
      refused: "presence_refused",
      reason: "stale",
    });
    const status = await tx((em) => handshakeStatus(em, T0, w, b.handshakeId));
    expect(status).toMatchObject({ state: "open", attemptsLeft: MAX_ATTEMPTS });
    expect(status?.presence).toBeUndefined();
    expect(await confirmWith(w.academy, codeNow(b), spender(deviceYes).spend)).toMatchObject({
      presence: { verified: true },
    });
  });

  it("a manager's manual entry is kept as manual and never a yes", async () => {
    const w = world();
    const b = await begin(w);
    const s = spender({
      ok: true,
      proof: {
        proofId: "wpp_manual_1",
        method: "manual",
        verified: false,
        deviceId: null,
        at: PROOF_AT,
      },
    });
    expect(await confirmWith(w.academy, codeNow(b), s.spend)).toMatchObject({
      presence: { method: "manual", verified: false },
    });
  });

  it("a retry of a confirmed handshake spends nothing again", async () => {
    const w = world();
    const b = await begin(w);
    await confirmWith(w.academy, codeNow(b), spender(deviceYes).spend);
    const again = spender(deviceYes);
    expect(await confirmWith(w.academy, codeNow(b), again.spend)).toMatchObject({
      handshakeId: b.handshakeId,
      presence: { method: "device", verified: true },
    });
    expect(again.asked).toEqual([]);
  });

  it("without a proof the confirmation carries no presence", async () => {
    const w = world();
    const b = await begin(w);
    const r = await confirm(w.academy, codeNow(b));
    expect(r).not.toHaveProperty("presence");
  });
});

describe("the public page and the licence contact", () => {
  const withContact = async (w: World) =>
    tx((em) =>
      saveLicenceContact(em, T0, {
        authorityId: w.authorityId,
        academyRef: w.academyRef,
        email: "licensing@academy.example",
        language: "ar",
        updatedBy: w.inspectorId,
      }),
    );
  const issue = (token: string, at = T0) => tx((em) => issueContactCode(em, KEY, at, token));
  const complete = (token: string, code: string, at = T0) =>
    tx((em) => completePublic(em, KEY, at, { token, code, representative: REP }));

  it("sends nothing for an unknown token or a licence with no contact", async () => {
    const w = world();
    const b = await begin(w, T0, null);
    expect(await issue("A".repeat(43))).toBeNull();
    expect(await issue(b.publicToken)).toBeNull();
  });

  it("sends a 6-digit code to the contact once a minute, and confirms with it", async () => {
    const w = world();
    await withContact(w);
    const b = await begin(w, T0, null);
    const sent = await issue(b.publicToken);
    expect(sent).toMatchObject({ email: "licensing@academy.example", language: "ar" });
    expect(sent!.code).toMatch(/^\d{6}$/);
    expect(await issue(b.publicToken, T0 + 30_000)).toBeNull();
    const r = await complete(b.publicToken, sent!.code, T0 + 40_000);
    expect(r).toMatchObject({ handshakeId: b.handshakeId, representative: REP });
    const s = await tx((em) => handshakeStatus(em, T0 + 40_000, w, b.handshakeId));
    expect(s).toMatchObject({ state: "confirmed", confirmedVia: "licence_contact" });
  });

  it("replay: the token is single use", async () => {
    const w = world();
    await withContact(w);
    const b = await begin(w, T0, null);
    const sent = await issue(b.publicToken);
    expect(await complete(b.publicToken, sent!.code)).toMatchObject({ handshakeId: b.handshakeId });
    expect(await complete(b.publicToken, sent!.code)).toEqual({ refused: "code_invalid" });
    expect(await issue(b.publicToken, T0 + 120_000)).toBeNull();
  });

  it("a newer code retires the older one; a code expires with the handshake", async () => {
    const w = world();
    await withContact(w);
    const b = await begin(w, T0, null);
    const older = await issue(b.publicToken);
    const newer = await issue(b.publicToken, T0 + 61_000);
    expect(newer).not.toBeNull();
    expect(older).not.toBeNull();
    // Only the newest code is live: the older one is retired the moment a new one is made.
    const live = await tx((em) =>
      em.execute<{ n: number }[]>(
        "SELECT count(*)::int AS n FROM handshake_contact_codes WHERE handshake_id = ?::uuid AND used_at IS NULL",
        [b.handshakeId],
      ),
    );
    expect(live[0]!.n).toBe(1);
    expect(await complete(b.publicToken, newer!.code, T0 + HANDSHAKE_TTL_MS + 1)).toEqual({
      refused: "code_invalid",
    });
  });

  it("brute force: five wrong codes lock the token, and then the right code is refused", async () => {
    const w = world();
    await withContact(w);
    const b = await begin(w, T0, null);
    const sent = await issue(b.publicToken);
    const wrong = String((Number(sent!.code) + 1) % 1e6).padStart(6, "0");
    for (let i = 1; i < MAX_ATTEMPTS; i += 1)
      expect(await complete(b.publicToken, wrong)).toEqual({ refused: "code_invalid" });
    expect(await complete(b.publicToken, wrong)).toEqual({ refused: "locked" });
    expect(await complete(b.publicToken, sent!.code)).toEqual({ refused: "locked" });
  });

  it("wrong authority: a contact kept by another authority is never used", async () => {
    const w = world();
    await withContact({ ...w, authorityId: `aut_${randomUUID()}` });
    const b = await begin(w, T0, null);
    expect(await issue(b.publicToken)).toBeNull();
  });
});
