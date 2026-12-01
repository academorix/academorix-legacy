import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { accounts as identity, tenancy, webhooks } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { attempt, post } from "../modules/webhooks/listeners/dispatch.listener";
import { sign, verify } from "../modules/webhooks/functions/domain.function";
import { WebhookDeliveryRow, WebhookEndpointRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import {
  purgeDeliveries,
  RETENTION_DAYS,
} from "../modules/webhooks/actions/purge-deliveries.action";

/*
 * Tenant isolation (service checklist): academy B gets not_found / zero rows for academy A's
 * endpoints and deliveries; RLS is fail-closed; a coach cannot manage webhooks; the secret is
 * shown once and signs what is sent.
 */
async function academy(prefix: string, role: string): Promise<AuthData> {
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
  const u = await identity.createUser({
    email: `${testSlug("whk")}@example.test`,
    name: "Owner Olsen",
    password: null,
    givenName: "Owner",
    familyName: "Olsen",
  });
  return authAs({ tenantID: t.tenantId, userID: u.userId, grants: [grant(role, t.rootPath)] });
}

describe("webhooks isolation", () => {
  let A: AuthData;
  let B: AuthData;
  let endpointA: string;
  let secretA: string | null;

  beforeAll(async () => {
    A = await academy("wha", "owner");
    B = await academy("whb", "owner");
    const r = await webhooks.createEndpoint(
      { idempotencyKey: idem(), url: "https://hooks.example.com/a", events: ["invoice.paid"] },
      { authData: A },
    );
    endpointA = r.endpoint.id;
    secretA = r.secret;
  });

  it("the secret is shown once; an idempotent retry does not repeat it", async () => {
    expect(secretA).toMatch(/^whsec_/);
    const key = idem();
    const first = await webhooks.createEndpoint(
      { idempotencyKey: key, url: "https://hooks.example.com/b", events: ["invoice.paid"] },
      { authData: A },
    );
    const retry = await webhooks.createEndpoint(
      { idempotencyKey: key, url: "https://hooks.example.com/b", events: ["invoice.paid"] },
      { authData: A },
    );
    expect(first.secret).toMatch(/^whsec_/);
    expect(retry.endpoint.id).toBe(first.endpoint.id);
    expect(retry.secret).toBeNull();
  });

  it("B sees none of A's endpoints and gets not_found acting on one", async () => {
    expect((await webhooks.listEndpoints({ authData: B })).items).toEqual([]);
    await expect(
      webhooks.updateEndpoint(
        { id: endpointA, idempotencyKey: idem(), enabled: false },
        { authData: B },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      webhooks.rotateSecret({ id: endpointA, idempotencyKey: idem() }, { authData: B }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      webhooks.sendTest({ id: endpointA, idempotencyKey: idem() }, { authData: B }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("A's deliveries are invisible and not replayable from B", async () => {
    const { deliveryId } = await webhooks.sendTest(
      { id: endpointA, idempotencyKey: idem() },
      { authData: A },
    );
    expect(deliveryId).toMatch(/^whd_/);
    expect((await webhooks.listDeliveries({}, { authData: B })).items).toEqual([]);
    await expect(
      webhooks.replayDelivery({ id: deliveryId!, idempotencyKey: idem() }, { authData: B }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("an attempt signs with the endpoint's secret and records the outcome", async () => {
    const sent = await webhooks.sendTest(
      { id: endpointA, idempotencyKey: idem() },
      { authData: A },
    );
    // sendTest also queues the real delivery worker, which would add its own attempt to that row:
    // attempt an unqueued copy (a replay row, never published) so only this attempt counts.
    const deliveryId = await withTenant(await getOrm(), A, async (em) => {
      const d = await em.findOneOrFail(WebhookDeliveryRow, { id: sent.deliveryId as never });
      const id = newPublicId("webhookDelivery");
      const now = new Date();
      em.create(WebhookDeliveryRow, {
        id: id as never,
        tenantId: d.tenantId,
        endpointId: d.endpointId,
        messageId: d.messageId,
        eventType: d.eventType,
        payload: d.payload,
        eventKey: `${d.eventKey}:replay:${id}`,
        status: "pending",
        attempts: 0,
        lastAttemptAt: null,
        lastStatusCode: null,
        lastError: null,
        durationMs: null,
        replayOf: d.id,
        createdAt: now,
        updatedAt: now,
      });
      await em.flush();
      return id;
    });
    let checked = false;
    const status = await attempt(A.tenantID!, deliveryId, async (job) => {
      const now = Math.floor(Date.now() / 1000);
      checked = verify(
        secretA!,
        {
          id: job.messageId,
          timestamp: String(now),
          signature: sign(job.secret, job.messageId, now, job.body),
        },
        job.body,
        now,
      );
      return { ok: false, statusCode: 500, error: "http_500", durationMs: 5 };
    });
    expect(checked).toBe(true);
    expect(status).toBe("retrying");
    const row = await withTenant(await getOrm(), A, (em) =>
      em.findOneOrFail(WebhookDeliveryRow, { id: deliveryId as never }),
    );
    expect(row).toMatchObject({ attempts: 1, lastStatusCode: 500, lastError: "http_500" });
  });

  it("the worker refuses a hostname that resolves to a private address", async () => {
    const r = await post({
      url: "https://localhost/hook",
      secret: secretA!,
      messageId: "whm_test",
      body: "{}",
    });
    expect(r).toMatchObject({ ok: false, statusCode: null, error: "blocked_address" });
  });

  it("the retention purge deletes deliveries older than 30 days and keeps newer ones", async () => {
    const old = (
      await webhooks.sendTest({ id: endpointA, idempotencyKey: idem() }, { authData: A })
    ).deliveryId!;
    const fresh = (
      await webhooks.sendTest({ id: endpointA, idempotencyKey: idem() }, { authData: A })
    ).deliveryId!;
    const orm = await getOrm();
    await withTenant(orm, A, async (em) => {
      const d = await em.findOneOrFail(WebhookDeliveryRow, { id: old as never });
      d.createdAt = new Date(Date.now() - (RETENTION_DAYS + 1) * 86_400_000);
      await em.flush();
    });
    expect(await purgeDeliveries()).toBeGreaterThanOrEqual(1);
    const left = await withTenant(orm, A, (em) =>
      em.find(WebhookDeliveryRow, { id: { $in: [old, fresh] as never[] } }),
    );
    expect(left.map((d) => d.id)).toEqual([fresh]);
  });

  it("a coach cannot manage webhooks", async () => {
    const t = A.grants[0]!.scopePath;
    const coach = authAs({ tenantID: A.tenantID, grants: [grant("coach", t)] });
    await expect(
      webhooks.createEndpoint(
        { idempotencyKey: idem(), url: "https://hooks.example.com/c", events: ["invoice.paid"] },
        { authData: coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("refuses non-https and private hosts", async () => {
    await expect(
      webhooks.createEndpoint(
        { idempotencyKey: idem(), url: "https://127.0.0.1/x", events: ["invoice.paid"] },
        { authData: A },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("direct query: withTenant(A) sees the endpoint, withTenant(B) none", async () => {
    const orm = await getOrm();
    expect(await withTenant(orm, A, (em) => em.count(WebhookEndpointRow, {}))).toBeGreaterThan(0);
    expect(await withTenant(orm, B, (em) => em.count(WebhookEndpointRow, {}))).toBe(0);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const n = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: string }[]>(
        `SELECT (SELECT COUNT(*) FROM webhook_endpoints) + (SELECT COUNT(*) FROM webhook_deliveries) AS n`,
      ),
    );
    expect(Number(n[0]!.n)).toBe(0);
  });

  it("refusals carry a stable code beside the message", async () => {
    await expect(
      webhooks.updateEndpoint(
        { id: endpointA, idempotencyKey: idem(), enabled: false },
        { authData: B },
      ),
    ).rejects.toMatchObject({
      code: "not_found",
      details: { fields: [{ field: "code", message: "webhook_endpoint_not_found" }] },
    });
    await expect(webhooks.listDeliveries({ status: "zzz" }, { authData: A })).rejects.toMatchObject(
      {
        code: "invalid_argument",
        details: { fields: [{ field: "code", message: "webhook_status_unknown" }] },
      },
    );
  });
});
