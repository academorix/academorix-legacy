import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import { idem } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import { countsScans, resolveShortLink, shorten } from "../actions/short-links.action";

const codeOf = (url: string) => url.split("/").pop()!;
const TARGET = "http://localhost:3200/notifications";

describe("short links (row 20.21)", () => {
  let A: World;
  let B: World;

  beforeAll(async () => {
    A = await makeWorld("sla");
    B = await makeWorld("slb");
  });

  it("redirects an active link and counts the scan by day only", async () => {
    const { url } = await notifications.createShortLink(
      { idempotencyKey: idem(), target: TARGET, channel: "qr" },
      { authData: A.owner },
    );
    const code = codeOf(url);
    expect(await resolveShortLink(code, new Date())).toEqual({ status: 302, location: TARGET });
    await resolveShortLink(code, new Date());
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ scans: number }[]>("SELECT scans FROM short_link_scans WHERE code = ?", [code]),
    );
    expect(rows).toEqual([{ scans: 2 }]);
  });

  it("answers 410 once revoked or expired, 404 for an unknown code", async () => {
    const { url } = await notifications.createShortLink(
      { idempotencyKey: idem(), target: TARGET, channel: "sms" },
      { authData: A.owner },
    );
    const code = codeOf(url);
    expect((await resolveShortLink(code, new Date(Date.now() + 100 * 86_400_000))).status).toBe(
      302,
    );
    await notifications.revokeShortLink({ idempotencyKey: idem(), code }, { authData: A.owner });
    expect((await resolveShortLink(code, new Date())).status).toBe(410);
    expect((await resolveShortLink("zzzzzzzzzz", new Date())).status).toBe(404);
    expect((await resolveShortLink("../etc", new Date())).status).toBe(404);
  });

  it("refuses email, off-site targets and other academies' codes", async () => {
    await expect(
      notifications.createShortLink(
        { idempotencyKey: idem(), target: TARGET, channel: "email" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      notifications.createShortLink(
        { idempotencyKey: idem(), target: "https://evil.example/phish", channel: "qr" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const { url } = await notifications.createShortLink(
      { idempotencyKey: idem(), target: TARGET, channel: "qr" },
      { authData: A.owner },
    );
    await expect(
      notifications.revokeShortLink(
        { idempotencyKey: idem(), code: codeOf(url) },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await resolveShortLink(codeOf(url), new Date())).status).toBe(302);
  });

  it("#15: a link whose target carries a secret gets a ~131-bit code that still resolves", async () => {
    const url = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      shorten(em, { target: TARGET, channel: "sms", expiresAt: null, secure: true }),
    );
    expect(codeOf(url)).toHaveLength(22);
    expect(await resolveShortLink(codeOf(url), new Date())).toEqual({
      status: 302,
      location: TARGET,
    });
  });

  it("ACA-2146: a message link or a secure code is never tracked; only a public QR counts", async () => {
    expect(countsScans("abcdefghij", "qr")).toBe(true);
    expect(countsScans("abcdefghij", "sms")).toBe(false);
    expect(countsScans("abcdefghij", "whatsapp")).toBe(false);
    expect(countsScans("abcdefghij", "push")).toBe(false);
    expect(countsScans("abcdefghijklmnopqrstuv", "qr")).toBe(false);
    const message = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      shorten(em, { target: TARGET, channel: "sms", expiresAt: null }),
    );
    const secure = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      shorten(em, { target: TARGET, channel: "qr", expiresAt: null, secure: true }),
    );
    for (const url of [message, secure]) {
      expect((await resolveShortLink(codeOf(url), new Date())).status).toBe(302);
      const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute<{ scans: number }[]>("SELECT scans FROM short_link_scans WHERE code = ?", [
          codeOf(url),
        ]),
      );
      expect(rows).toEqual([]);
    }
  });
});
