import { randomUUID } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs, idem, testSlug } from "#lib/testing";
import {
  nextAllowed,
  onDataExportRequested,
  purgeExpiredExports,
} from "../actions/data-export.action";
import { accountExports } from "../../../infra/buckets";
import { db } from "../../../infra/database";

/*
 * Spec 057 V.30: `POST /identity/me/data-export` — one request per cooldown, the job builds the
 * file (account, academies, settings, people's records), stores it privately and marks the
 * request sent with the link's expiry; the daily purge deletes the file once the link expired.
 */

async function member() {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "Export group",
    slug: testSlug("dex"),
    name: "Export academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const u = await identity.createUser({
    email: `${testSlug("dex")}@example.test`,
    name: "Export Test",
    password: null,
    givenName: "Export",
    familyName: "Test",
  });
  await identity.addMembership({ userId: u.userId, tenantId: t.tenantId, personas: ["family"] });
  return { userId: u.userId, auth: authAs({ tenantID: t.tenantId, userID: u.userId }) };
}

describe("nextAllowed", () => {
  const now = new Date("2026-10-24T12:00:00Z");
  it("is now when never asked or the cooldown passed", () => {
    expect(nextAllowed(null, 24, now)).toBeNull();
    expect(nextAllowed(new Date("2026-10-23T11:00:00Z"), 24, now)).toBeNull();
  });
  it("is the end of the cooldown inside it", () => {
    expect(nextAllowed(new Date("2026-10-24T10:00:00Z"), 24, now)?.toISOString()).toBe(
      "2026-10-25T10:00:00.000Z",
    );
  });
});

describe("POST /identity/me/data-export", () => {
  it("queues one request per cooldown and refuses a second", async () => {
    const m = await member();
    const first = await identity.requestDataExport(
      { idempotencyKey: idem() },
      { authData: m.auth },
    );
    expect(first.last?.status).toBe("queued");
    expect(first.nextAllowedAt).not.toBeNull();
    await expect(
      identity.requestDataExport({ idempotencyKey: idem() }, { authData: m.auth }),
    ).rejects.toMatchObject({ code: "resource_exhausted" });
    const status = await identity.dataExportStatus({ authData: m.auth });
    expect(status.last?.requestedAt).toBe(first.last?.requestedAt);
  });

  it("the job stores the file, marks it sent, and the purge deletes it after expiry", async () => {
    const m = await member();
    await identity.requestDataExport({ idempotencyKey: idem() }, { authData: m.auth });
    const row = await db.queryRow<{ id: string }>`
      SELECT id FROM account_data_exports WHERE user_id = ${fromPublicId("user", m.userId)}::uuid`;
    const msg = {
      version: 1 as const,
      exportId: row!.id,
      userId: m.userId,
      linkHours: 1,
      requestedAt: new Date().toISOString(),
    };
    await onDataExportRequested(msg);
    await onDataExportRequested(msg); // a redelivery (or the topic's own) does nothing
    const sent = await identity.dataExportStatus({ authData: m.auth });
    expect(sent.last).toMatchObject({ status: "sent" });
    expect(sent.last?.expiresAt).not.toBeNull();
    const stored = await db.queryRow<{ object_key: string }>`
      SELECT object_key FROM account_data_exports WHERE id = ${row!.id}::uuid`;
    const doc = JSON.parse((await accountExports.download(stored!.object_key)).toString("utf8"));
    expect(doc).toMatchObject({
      format: "academorix.account-export",
      // ADR 0046: the export says where the account and each academy's data are held.
      dataRegion: "uae",
      account: { id: m.userId, name: "Export Test" },
    });
    expect(doc.academies).toHaveLength(1);
    expect(doc.academies[0].academy).toMatchObject({ name: "Export academy", dataRegion: "uae" });

    // The topic delivers this export too, maybe still in flight: whichever delivery won holds
    // the stored key (each delivery writes its own object; a loser removes only its own), so
    // nothing re-creates the file after the purge. Purge just after whatever expiry won.
    const row2 = await db.queryRow<{ expires_at: Date }>`
      SELECT expires_at FROM account_data_exports WHERE id = ${row!.id}::uuid`;
    const later = new Date(row2!.expires_at.getTime() + 60_000);
    const { purged } = await purgeExpiredExports(later);
    expect(purged).toBeGreaterThanOrEqual(1);
    const after = await identity.dataExportStatus({ authData: m.auth });
    expect(after.last?.status).toBe("expired");
    expect(await accountExports.exists(stored!.object_key)).toBe(false);
  });

  it("two concurrent deliveries: one wins, the loser leaves no file behind", async () => {
    // A row with no topic message, so only these two deliveries ever touch it.
    const m = await member();
    const userUuid = fromPublicId("user", m.userId);
    const exportId = randomUUID();
    await db.exec`
      INSERT INTO account_data_exports (id, user_id, requested_at, status)
      VALUES (${exportId}::uuid, ${userUuid}::uuid, now(), 'queued')`;
    const msg = {
      version: 1 as const,
      exportId,
      userId: m.userId,
      linkHours: 1,
      requestedAt: new Date().toISOString(),
    };
    await Promise.all([onDataExportRequested(msg), onDataExportRequested(msg)]);
    const row = await db.queryRow<{ status: string; object_key: string }>`
      SELECT status, object_key FROM account_data_exports WHERE id = ${exportId}::uuid`;
    expect(row?.status).toBe("sent");
    const files: string[] = [];
    for await (const e of accountExports.list({ prefix: `${userUuid}/${exportId}/` }))
      files.push(e.name);
    expect(files).toEqual([row!.object_key]);
  });
});
