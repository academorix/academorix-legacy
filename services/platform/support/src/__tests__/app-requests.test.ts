import { fromPublicId, newPublicId, uuidv7, withGlobal, withTenant } from "@academorix/db";
import { APP_REQUEST_RETENTION_DAYS } from "@academorix/domain";
import { rlsState } from "@academorix/backend-kit/schema-checks";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "../../../service-kit/auth-data";
import { authAs, idem, testSlug } from "../../../service-kit/testing";
import {
  APP_REQUEST_RULES,
  PUBLIC_OWNER,
  assertAppRequestsOpen,
  memberOwner,
  meterAppRequest,
  onAccountErasedAppRequests,
  teamMail,
} from "../modules/support/actions/app-requests";
import { getOrm } from "../database/orm";
import { withPrivileged } from "../modules/support/services/store.service";
import { supportWorld, type SupportWorld } from "../contracts/testing/test-world";

/*
 * Request an app (ACA-2607, HIGH: tenant isolation). Written for `encore test`, not run on the box.
 *
 *   tenant isolation   a client tenant id is ignored; the member's academy is the session's; academy
 *                      B reads none of academy A's requests; B cannot write a row for A; a row with
 *                      no academy cannot be written from inside one; a read with no tenant set sees
 *                      nothing (RLS fail-closed), the table is RLS ENABLE + FORCE
 *   signed out vs member   the public path never ties a request to a session, even one that is sent;
 *                      the member path ties it to the user and (unless removed) the session's academy
 *   rate limit         per member, per email and per network, the 429 code `rate_limited`
 *   validation         every field, the honeypot, refusals in a support session and with an API key
 *   retention          90 days; an erased account takes its requests
 */

const words = (email: string, over: Partial<Record<string, string>> = {}) => ({
  tool: "Zoom",
  purpose: "Online sessions for our swimmers in the off season.",
  email,
  source: "search",
  locale: "en",
  ...over,
});

const email = () => `${testSlug("req")}@bluewave.example`;

interface StoredRequest {
  tenant_id: string | null;
  user_id: string | null;
  tool: string;
  reply_to: string;
  source: string;
  attempts: number;
}

/** Every request sent with this email, across academies (the test's privileged read). */
const rowsFor = (address: string) =>
  withPrivileged((em) =>
    em.execute<StoredRequest[]>(
      `SELECT tenant_id::text AS tenant_id, user_id::text AS user_id, tool, reply_to, source, attempts
         FROM app_requests WHERE reply_to = ? ORDER BY created_at`,
      [address],
    ),
  );

describe("app requests: the rules", () => {
  it("a member's owner is the session's user and academy, nothing the client sent", () => {
    const a = authAs({ tenantID: newPublicId("tenant"), userID: newPublicId("user") });
    expect(memberOwner(a, true)).toEqual({ tenantId: a.tenantID, userId: a.userID });
    expect(memberOwner(a, false)).toEqual({ tenantId: null, userId: a.userID });
    const noAcademy = authAs({ tenantID: null, userID: newPublicId("user") });
    expect(memberOwner(noAcademy, true)).toEqual({ tenantId: null, userId: noAcademy.userID });
    expect(PUBLIC_OWNER).toEqual({ tenantId: null, userId: null });
  });

  it("production answers not_found while the store is closed; staging and tests are open", () => {
    let refusal: unknown = null;
    try {
      assertAppRequestsOpen(true);
    } catch (e) {
      refusal = e;
    }
    expect(refusal).toMatchObject({ code: "not_found" });
    expect(() => assertAppRequestsOpen(false)).not.toThrow();
  });

  it("the team's mail names the reference, the tool and the reply-to, and escapes the words", () => {
    const id = uuidv7();
    const mail = teamMail({
      id,
      tenant_id: null,
      user_id: null,
      tool: "Zoom <b>",
      purpose: "Online sessions & more",
      reply_to: "hessa@bluewave.example",
      source: "search",
      locale: "ar",
      attempts: 0,
    });
    expect(mail.subject).toMatch(/^App request AR-[0-9A-F]{8}: Zoom <b>$/);
    expect(mail.text).toContain("Reply to: hessa@bluewave.example");
    expect(mail.text).toContain("Academy: none (signed out)");
    expect(mail.text).toContain(`Kept ${APP_REQUEST_RETENTION_DAYS} days`);
    expect(mail.html).not.toContain("<b>");
    expect(mail.html).toContain("&#60;b&#62;");
    expect(mail.html).toContain("&#38; more");
  });

  it("the limits are sliding hours: 5 per member and network, 3 per email, 20 per academy", () => {
    expect(APP_REQUEST_RULES.member).toMatchObject({ max: 5, windowMs: 3_600_000, sliding: true });
    expect(APP_REQUEST_RULES.network).toMatchObject({ max: 5, sliding: true });
    expect(APP_REQUEST_RULES.email).toMatchObject({ max: 3, sliding: true });
    expect(APP_REQUEST_RULES.academy).toMatchObject({ max: 20, sliding: true });
  });
});

describe("app requests: tenant isolation", () => {
  let A: SupportWorld;
  let B: SupportWorld;
  const emailA = email();
  const emailB = email();
  const emailNone = email();

  beforeAll(async () => {
    A = await supportWorld("apra");
    B = await supportWorld("aprb");
    // The client names academy B in the body: the request is the session's (A) all the same.
    const sent = {
      ...words(emailA),
      idempotencyKey: idem(),
      withAcademy: true,
      tenantId: B.tenantId,
      tenantID: B.tenantId,
      userId: B.coach.userID,
    };
    await support.requestApp(sent, { authData: A.coach });
    await support.requestApp(
      { ...words(emailB), idempotencyKey: idem(), withAcademy: true },
      { authData: B.coach },
    );
    await support.requestAppPublic(words(emailNone));
  });

  it("a client tenant or user id is ignored: the row is A's and A's coach's", async () => {
    const [row] = await rowsFor(emailA);
    expect(row).toBeDefined();
    expect(row?.tenant_id).toBe(fromPublicId("tenant", A.tenantId));
    expect(row?.user_id).toBe(fromPublicId("user", A.coach.userID));
  });

  it("academy B reads none of A's requests; A reads its own only", async () => {
    const orm = await getOrm();
    const read = (tenantID: string) =>
      withTenant(orm, { tenantID }, (em) =>
        em.execute<{ reply_to: string }[]>(`SELECT reply_to FROM app_requests`),
      );
    const inA = (await read(A.tenantId)).map((r) => r.reply_to);
    const inB = (await read(B.tenantId)).map((r) => r.reply_to);
    expect(inA).toContain(emailA);
    expect(inA).not.toContain(emailB);
    expect(inA).not.toContain(emailNone);
    expect(inB).toContain(emailB);
    expect(inB).not.toContain(emailA);
    expect(inB).not.toContain(emailNone);
  });

  it("B cannot write a request into A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO app_requests (id, tenant_id, user_id, tool, purpose, reply_to, source, locale)
           VALUES (?::uuid, ?::uuid, ?::uuid, 'Zoom', 'Taken from another academy', 'x@y.example', 'store', 'en')`,
          [uuidv7(), fromPublicId("tenant", A.tenantId), fromPublicId("user", B.coach.userID)],
          "run",
        ),
      ),
    ).rejects.toThrow();
  });

  it("a request without an academy cannot be written from inside one", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO app_requests (id, tenant_id, user_id, tool, purpose, reply_to, source, locale)
           VALUES (?::uuid, NULL, NULL, 'Zoom', 'A row that hides from its academy', 'x@y.example', 'store', 'en')`,
          [uuidv7()],
          "run",
        ),
      ),
    ).rejects.toThrow();
  });

  it("RLS fail-closed: with no tenant set, no request is readable, with or without an academy", async () => {
    const n = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM app_requests`),
    );
    expect(Number(n[0]?.n ?? "-1")).toBe(0);
    // The rows are there: the privileged read finds them.
    expect(await rowsFor(emailA)).toHaveLength(1);
    expect(await rowsFor(emailNone)).toHaveLength(1);
  });

  it("app_requests is RLS ENABLE + FORCE with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("app_requests")).toMatchObject({
      enabled: true,
      forced: true,
      has_policy: true,
      has_tenant_id: true,
    });
  });
});

describe("app requests: signed out and member", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld("aprm");
  });

  it("signed out: no academy and no user, and a reference to quote", async () => {
    const address = email();
    const r = await support.requestAppPublic(words(address, { source: "store" }));
    expect(r.reference).toMatch(/^AR-[0-9A-F]{8}$/);
    const [row] = await rowsFor(address);
    expect(row).toMatchObject({ tenant_id: null, user_id: null, tool: "Zoom", source: "store" });
  });

  it("the public path ignores a session sent with it: still no academy and no user", async () => {
    const address = email();
    await support.requestAppPublic(words(address), { authData: W.owner });
    const [row] = await rowsFor(address);
    expect(row).toMatchObject({ tenant_id: null, user_id: null });
  });

  it("member: the user and the session's academy", async () => {
    const address = email();
    await support.requestApp(
      { ...words(address), idempotencyKey: idem(), withAcademy: true },
      { authData: W.admin },
    );
    const [row] = await rowsFor(address);
    expect(row).toMatchObject({
      tenant_id: fromPublicId("tenant", W.tenantId),
      user_id: fromPublicId("user", W.admin.userID),
    });
  });

  it("member who removed the academy: the user only", async () => {
    const address = email();
    await support.requestApp(
      { ...words(address), idempotencyKey: idem(), withAcademy: false },
      { authData: W.admin },
    );
    const [row] = await rowsFor(address);
    expect(row).toMatchObject({ tenant_id: null, user_id: fromPublicId("user", W.admin.userID) });
  });

  it("member with no active academy: the user only, whatever withAcademy says", async () => {
    const address = email();
    const noAcademy = { ...W.admin, tenantID: null };
    await support.requestApp(
      { ...words(address), idempotencyKey: idem(), withAcademy: true },
      { authData: noAcademy },
    );
    const [row] = await rowsFor(address);
    expect(row).toMatchObject({ tenant_id: null, user_id: fromPublicId("user", W.admin.userID) });
  });

  it("the member path needs a session", async () => {
    await expect(
      support.requestApp({ ...words(email()), idempotencyKey: idem(), withAcademy: true }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("a replay with the same key answers the same reference and stores one row", async () => {
    const address = email();
    const key = idem();
    const body = { ...words(address), idempotencyKey: key, withAcademy: true };
    const first = await support.requestApp(body, { authData: W.coach });
    const again = await support.requestApp(body, { authData: W.coach });
    expect(again.reference).toBe(first.reference);
    expect(await rowsFor(address)).toHaveLength(1);
  });

  it("the mail to the team is tried at once and waits for the retry when it did not go", async () => {
    const address = email();
    await support.requestAppPublic(words(address));
    const [row] = await rowsFor(address);
    // Under `encore test` the provider is not configured: the attempt is counted, not lost.
    expect(Number(row?.attempts)).toBe(1);
  });
});

describe("app requests: refusals and validation", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld("aprv");
  });

  it("each wrong field is invalid_argument with the request's own code", async () => {
    for (const over of [
      { tool: "Z" },
      { purpose: "short" },
      { email: "not-an-email" },
      { email: "a@b.example\r\nBcc: x@y.example" },
      { source: "console" },
      { locale: "de" },
    ]) {
      await expect(support.requestAppPublic(words(email(), over))).rejects.toMatchObject({
        code: "invalid_argument",
      });
    }
    await expect(
      support.requestApp(
        { ...words("nope"), idempotencyKey: idem(), withAcademy: true },
        { authData: W.coach },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a filled honeypot looks accepted and stores nothing", async () => {
    const address = email();
    const r = await support.requestAppPublic({
      ...words(address),
      website: "https://spam.example",
    });
    expect(r.reference).toMatch(/^AR-/);
    expect(await rowsFor(address)).toHaveLength(0);
  });

  it("refused inside a support session (an operator acting as the member)", async () => {
    const inside: AuthData = {
      ...W.owner,
      actingFor: {
        operatorUserID: W.operator.userID,
        operatorName: "Sam Support",
        grantID: "sag_x",
        grantScope: "academy",
        sessionID: "ims_x",
        special: false,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    };
    await expect(
      support.requestApp(
        { ...words(email()), idempotencyKey: idem(), withAcademy: true },
        { authData: inside },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("refused for an academy API key (a person's request only)", async () => {
    const key: AuthData = { ...W.admin, method: "api_key", apiKeyAccess: "write" };
    await expect(
      support.requestApp(
        { ...words(email()), idempotencyKey: idem(), withAcademy: true },
        { authData: key },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("app requests: rate limits", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld("aprl");
  });

  it("per member: the sixth request in an hour is refused with rate_limited", async () => {
    const send = () =>
      support.requestApp(
        { ...words(email()), idempotencyKey: idem(), withAcademy: false },
        { authData: W.coach },
      );
    for (let i = 0; i < APP_REQUEST_RULES.member.max; i += 1) await send();
    await expect(send()).rejects.toMatchObject({ code: "resource_exhausted" });
  });

  it("per email: the fourth request for one address in an hour is refused", async () => {
    const address = email();
    for (let i = 0; i < APP_REQUEST_RULES.email.max; i += 1)
      await support.requestAppPublic(words(address));
    await expect(support.requestAppPublic(words(address))).rejects.toMatchObject({
      code: "resource_exhausted",
    });
    expect(await rowsFor(address)).toHaveLength(APP_REQUEST_RULES.email.max);
  });

  it("per network: an address (and its IPv6 /64) gets five, then nothing", async () => {
    const now = Date.now();
    const meter = (ip: string) =>
      meterAppRequest({ ip, email: email(), owner: PUBLIC_OWNER }, true, now);
    for (let i = 0; i < APP_REQUEST_RULES.network.max; i += 1) await meter("203.0.113.71");
    await expect(meter("203.0.113.71")).rejects.toMatchObject({ code: "resource_exhausted" });
    // Another address is counted on its own.
    await expect(meter("203.0.113.72")).resolves.toBeUndefined();
    // Every address of one IPv6 /64 shares one allowance.
    for (let i = 0; i < APP_REQUEST_RULES.network.max; i += 1)
      await meter(`2001:db8:7:1::${(i + 1).toString(16)}`);
    await expect(meter("2001:db8:7:1::ff")).rejects.toMatchObject({ code: "resource_exhausted" });
  });
});

describe("app requests: retention and erasure", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld("aprr");
  });

  it("a request older than 90 days is deleted; a newer one stays", async () => {
    const old = email();
    const fresh = email();
    await support.requestAppPublic(words(old));
    await support.requestAppPublic(words(fresh));
    await withPrivileged((em) =>
      em.execute(
        `UPDATE app_requests SET created_at = now() - (? * interval '1 day') WHERE reply_to = ?`,
        [APP_REQUEST_RETENTION_DAYS + 1, old],
        "run",
      ),
    );
    const r = await support.appRequestRetention();
    expect(r.deleted).toBeGreaterThanOrEqual(1);
    expect(await rowsFor(old)).toHaveLength(0);
    expect(await rowsFor(fresh)).toHaveLength(1);
  });

  it("an erased account takes its own requests and nobody else's", async () => {
    const mine = email();
    const theirs = email();
    await support.requestApp(
      { ...words(mine), idempotencyKey: idem(), withAcademy: true },
      { authData: W.coach },
    );
    await support.requestApp(
      { ...words(theirs), idempotencyKey: idem(), withAcademy: true },
      { authData: W.admin },
    );
    const r = await onAccountErasedAppRequests({ version: 1, userId: W.coach.userID });
    expect(r.deleted).toBe(1);
    expect(await rowsFor(mine)).toHaveLength(0);
    expect(await rowsFor(theirs)).toHaveLength(1);
  });

  it("an erased academy takes its requests with it (the tenant policy finds the table)", async () => {
    const s = await rlsState(await getOrm());
    // lib/tenant-erasure deletes every table whose policy is on app.tenant_id.
    expect(s.get("app_requests")?.has_tenant_id).toBe(true);
  });
});
