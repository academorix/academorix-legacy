import { beforeAll, describe, expect, it } from "vitest";
import { marketing } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academy/people/src/__tests__/testing";
import { db } from "../../../infra/database";
import { isSignedShortCode, newShortCode } from "../services/short-link-codes";
import { resolveShortCode } from "../actions/short-links";

/*
 * Short links (11.7 slice 2): signed codes, UTM applied at creation, scans counted per UTC day
 * only, revocation and expiry stop resolution, and academy B never sees or revokes A's links.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: TestWorld;
let B: TestWorld;

beforeAll(async () => {
  A = await buildTestWorld("sla");
  B = await buildTestWorld("slb");
});

const create = (w: TestWorld, extra: Record<string, unknown> = {}) =>
  marketing.createShortLink(
    {
      idempotencyKey: idem(),
      label: "Spring trials poster",
      targetUrl: "https://example.com/trials?utm_source=old",
      utm: { source: "qr", medium: "print", campaign: "spring-trials" },
      ...extra,
    },
    { authData: w.owner },
  );

describe("short-link codes", () => {
  it("verifies its own codes and rejects a tampered one", () => {
    const c = newShortCode();
    expect(c).toHaveLength(14);
    expect(isSignedShortCode(c)).toBe(true);
    const flipped = c.slice(0, 3) + (c[3] === "a" ? "b" : "a") + c.slice(4);
    expect(isSignedShortCode(flipped)).toBe(false);
    expect(isSignedShortCode("short")).toBe(false);
  });
});

describe("short links", () => {
  it("applies UTM, resolves, and counts one scan per resolve for the UTC day", async () => {
    const link = await create(A);
    expect(link.targetUrl).toBe(
      "https://example.com/trials?utm_source=qr&utm_medium=print&utm_campaign=spring-trials",
    );
    expect(link.status).toBe("active");
    // #15: on the shared short-link origin (`<api>/go` without one in tests).
    expect(link.url.endsWith(`/go/l/${link.code}`)).toBe(true);

    expect(await resolveShortCode(link.code)).toEqual({ status: "active", url: link.targetUrl });
    await resolveShortCode(link.code);
    const scans = await marketing.shortLinkScans({ linkId: link.id }, { authData: A.owner });
    expect(scans.items).toEqual([{ day: new Date().toISOString().slice(0, 10), scans: 2 }]);
    const list = await marketing.shortLinks({ authData: A.owner });
    expect(list.items.find((l) => l.id === link.id)?.scans).toBe(2);
  });

  it("rejects non-http targets, bad UTM slugs and past expiries", async () => {
    expect(await code(create(A, { targetUrl: "javascript:alert(1)" }))).toBe("invalid_argument");
    expect(
      await code(create(A, { utm: { source: "QR Code", medium: "print", campaign: "x" } })),
    ).toBe("invalid_argument");
    expect(await code(create(A, { expiresAt: "2000-01-01T00:00:00Z" }))).toBe("invalid_argument");
  });

  it("stops resolving once revoked (a repeat revoke is a no-op) or expired", async () => {
    const link = await create(A);
    const revoked = await marketing.revokeShortLink(
      { linkId: link.id, idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(revoked.status).toBe("revoked");
    const again = await marketing.revokeShortLink(
      { linkId: link.id, idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(again.revokedAt).toBe(revoked.revokedAt);
    expect(await resolveShortCode(link.code)).toEqual({ status: "revoked" });

    const soon = await create(A, { expiresAt: new Date(Date.now() + 60_000).toISOString() });
    expect(await resolveShortCode(soon.code, new Date(Date.now() + 120_000))).toEqual({
      status: "expired",
    });
  });

  it("answers not_found for unsigned or unknown codes", async () => {
    expect(await resolveShortCode("not-a-code")).toEqual({ status: "not_found" });
    expect(await resolveShortCode(newShortCode())).toEqual({ status: "not_found" });
  });

  it("keeps academies apart", async () => {
    const link = await create(A);
    const listB = await marketing.shortLinks({ authData: B.owner });
    expect(listB.items.some((l) => l.id === link.id)).toBe(false);
    expect(
      await code(
        marketing.revokeShortLink(
          { linkId: link.id, idempotencyKey: idem() },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(await code(marketing.shortLinkScans({ linkId: link.id }, { authData: B.owner }))).toBe(
      "not_found",
    );
  });

  it("stores no scanner data: the scan table has only link, day and a count", async () => {
    const cols = await db.rawQueryAll<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'short_link_scans'
        ORDER BY column_name`,
    );
    expect(cols.map((c) => c.column_name)).toEqual(["day", "id", "link_id", "scans", "tenant_id"]);
  });
});
