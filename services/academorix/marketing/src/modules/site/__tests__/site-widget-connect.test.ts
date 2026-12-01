import { createHash } from "node:crypto";

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { WIDGET_CONNECT_SECRET_PATTERN, WIDGET_KEY_PATTERN } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { identity, marketing, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { opsWorld, type OpsWorld } from "../../../../../scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";
import { hit } from "#lib/rate-limit";
import { sendLimits } from "../../../infra/cache";
import {
  leftProofFor,
  leftProofMatches,
  START_ALL,
  sweepConnectRequests,
} from "../actions/site-widget-connect.action";
import {
  SITE_CONNECT_BODY_LIMIT,
  SITE_POLL_BODY_LIMIT,
} from "../services/site-worker-auth.service";

/*
 * Connecting a WordPress plugin or a Shopify app (boards EmbedWordPress, EmbedShopify;
 * apps/academorix/docs/src/internal/integrations/connect-contract.md): a public ask with a code and a poll value (only hashes
 * stored), an admin's yes in the console that makes a new key with the shop's address in one
 * transaction, single use, ending after 10 minutes, Cancel, the key limit, Disconnect, the
 * shop's own "I left" mark and its proof (ACA-2625), and tenant isolation.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};
const as = (a: AuthData) => ({ authData: a });
const fresh = (a: AuthData): AuthData => ({ ...a, secondFactorAt: new Date().toISOString() });

interface World extends OpsWorld {
  host: string;
}

async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  return { ...w, host: `${academy!.slug}.sites.academorix.test` };
}

const SHOP = "https://www.elitesports.example";

const ask = (shop = SHOP, platform: "wordpress" | "shopify" = "wordpress", returnPath?: string) =>
  marketing.startWidgetConnect({ platform, shop, ...(returnPath ? { returnPath } : {}) });
const poll = (r: { code: string; poll: string }) =>
  marketing.pollWidgetConnect({ code: r.code, poll: r.poll });
const allow = (w: World, r: { code: string }) =>
  marketing.approveWidgetConnect({ idempotencyKey: idem(), code: r.code }, as(w.owner));
const access = (host: string, key: string) => marketing.widgetAccess({ host, key });
const keys = (w: World) => marketing.listWidgetKeys(as(w.owner));

/** Stop every working key of an academy (a clean start for a case). */
async function revokeAll(w: World) {
  for (const k of (await keys(w)).keys)
    await marketing.revokeWidgetKey({ idempotencyKey: idem(), id: k.id }, as(fresh(w.owner)));
}

/** Time passing: the request ended a while ago. */
async function endRequest(r: { code: string }, ago = "1 minute") {
  await withGlobal(await getOrm(), (em) =>
    em.execute(
      `UPDATE site_connect_requests SET expires_at = now() - ?::interval WHERE code_hash = ?`,
      [ago, createHash("sha256").update(r.code).digest("hex")],
    ),
  );
}

let A: World;
let B: World;
beforeAll(async () => {
  A = await world("wca");
  B = await world("wcb");
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("asking to connect (public)", () => {
  it("answers a code, a poll value and the console's approval address; ends in 10 minutes", async () => {
    const r = await ask(SHOP, "wordpress", "/wp-admin/options-general.php?page=academorix");
    expect(r.code).toMatch(WIDGET_CONNECT_SECRET_PATTERN);
    expect(r.poll).toMatch(WIDGET_CONNECT_SECRET_PATTERN);
    expect(r.code).not.toBe(r.poll);
    expect(r.approveUrl).toMatch(/\/connect\/wordpress\?code=/);
    expect(r.approveUrl.endsWith(`code=${r.code}`)).toBe(true);
    const minutes = (Date.parse(r.expiresAt) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9.5);
    expect(minutes).toBeLessThanOrEqual(10);
    expect(await poll(r)).toEqual({ state: "pending" });
    // Shopify has its own page.
    expect((await ask("shop.elitesports.example", "shopify")).approveUrl).toMatch(
      /\/connect\/shopify\?code=/,
    );
  });

  it("stores only a hash of the code and of the poll value", async () => {
    const r = await ask("https://hashes.elitesports.example");
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<Record<string, string | null>[]>(
        `SELECT * FROM site_connect_requests WHERE shop = ?`,
        ["https://hashes.elitesports.example"],
      ),
    );
    expect(rows).toHaveLength(1);
    const values = Object.values(rows[0]!).map(String);
    expect(values).not.toContain(r.code);
    expect(values).not.toContain(r.poll);
    expect(rows[0]!.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]!.poll_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses a bad platform, a bad shop address and a bad way back, with codes", async () => {
    expect(await code(marketing.startWidgetConnect({ platform: "wix", shop: SHOP }))).toBe(
      "invalid_argument",
    );
    for (const shop of [
      "",
      "not a url",
      "http://www.elitesports.example",
      "https://www.elitesports.example/shop",
      "https://*.elitesports.example",
      "https://10.0.0.1",
      "https://elitesports.sites.academorix.com",
    ])
      expect(await code(ask(shop)), shop).toBe("invalid_argument");
    for (const path of ["//evil.example", "https://evil.example", "wp-admin"])
      expect(await code(ask(SHOP, "wordpress", path)), path).toBe("invalid_argument");
  });

  it("at most five requests of one shop wait at the same time: the oldest end, the new one always gets in (ACA-929)", async () => {
    const shop = "https://waiting.elitesports.example";
    const rs = [];
    for (let i = 0; i < 6; i++) rs.push(await ask(shop));
    // The platform setting's default is 5: the first of the six has ended, the other five wait.
    expect((await poll(rs[0]!)).state).toBe("expired");
    for (const r of rs.slice(1)) expect((await poll(r)).state).toBe("pending");
    // Another shop's places are its own.
    const other = await ask("https://other-waiting.elitesports.example");
    expect((await poll(other)).state).toBe("pending");
    expect((await poll(rs[5]!)).state).toBe("pending");
    // A request that was already approved is not touched when later ones push the count up.
    const approvedShop = "https://approved-waiting.elitesports.example";
    const first = await ask(approvedShop);
    await allow(A, first);
    for (let i = 0; i < 5; i++) await ask(approvedShop);
    expect((await poll(first)).state).toBe("approved");
    await revokeAll(A);
  });

  it("limits how often one shop address can ask", async () => {
    const shop = "https://busy.elitesports.example";
    for (let i = 0; i < 6; i++) await ask(shop);
    expect(await code(ask(shop))).toBe("resource_exhausted");
  });
});

describe("the poll needs the code and the poll value", () => {
  it("a wrong poll value, a copied code alone and nonsense all read 'expired'", async () => {
    const r = await ask("https://poll.elitesports.example");
    const other = await ask("https://poll2.elitesports.example");
    for (const bad of [
      { code: r.code, poll: other.poll },
      { code: r.code, poll: r.code },
      { code: r.code, poll: "" },
      { code: "x", poll: r.poll },
      { code: "A".repeat(43), poll: "A".repeat(43) },
    ])
      expect(await marketing.pollWidgetConnect(bad)).toEqual({ state: "expired" });
    expect(await poll(r)).toEqual({ state: "pending" });
  });
});

describe("the admin's yes (console)", () => {
  it("Allow makes a new live key with the shop's address; the poll hands it to the plugin", async () => {
    const asked = Date.now();
    const r = await ask(SHOP, "wordpress", "/wp-admin/options-general.php?page=academorix");
    const preview = await marketing.previewWidgetConnect({ code: r.code }, as(A.owner));
    // The admin sees the shop's host and when it asked before granting anything (ACA-2451).
    expect(Math.abs(Date.parse(preview.requestedAt) - asked)).toBeLessThan(60_000);
    expect(Date.parse(preview.requestedAt)).toBeLessThan(Date.parse(preview.expiresAt));
    expect(preview).toMatchObject({
      platform: "wordpress",
      shop: SHOP,
      state: "pending",
      keyName: "WordPress site",
      alreadyConnected: false,
      canManage: true,
      backTo: `${SHOP}/wp-admin/options-general.php?page=academorix`,
    });
    expect(preview.academyName).toBeTruthy();

    const c = await allow(A, r);
    expect(c).toMatchObject({
      platform: "wordpress",
      shop: SHOP,
      keyName: "WordPress site",
      shopLeftAt: null,
      ending: false,
    });
    expect(c.keyId).toMatch(/^wk_/);
    expect(Number.isNaN(Date.parse(c.approvedAt))).toBe(false);

    const list = await keys(A);
    const key = list.keys.find((k) => k.id === c.keyId)!;
    expect(key).toMatchObject({ name: "WordPress site", kind: "live", status: "unused" });
    expect(key.key).toMatch(WIDGET_KEY_PATTERN);
    expect(key.sites.map((s) => s.site)).toEqual([SHOP]);
    expect(list.connections).toEqual([c]);
    expect(await access(A.host, key.key)).toEqual({ sites: [SHOP], test: false });

    const answer = await poll(r);
    expect(answer).toMatchObject({
      state: "approved",
      key: key.key,
      kind: "live",
      shop: SHOP,
      academyName: preview.academyName,
      approvedAt: c.approvedAt,
    });
    expect(answer.siteHost).toBe(A.host);
    // The approver's name stays with the academy unless they chose to show it (finding 48).
    expect(answer).not.toHaveProperty("approvedByName");
    // No edge header in a test call: the region is not known, and the preview says so.
    expect(preview.requestRegion).toBeNull();
    await revokeAll(A);
  });

  it("shows the approver's name to the shop's side only when Allow asked for it", async () => {
    await revokeAll(A);
    // The name is read from identity, and the world's owner is a synthetic caller with no identity
    // row: answer the read with a name, the way the staff declaration tests do.
    vi.spyOn(identity, "contacts").mockImplementation((async (req: { userIds: string[] }) => ({
      contacts: req.userIds.map((userId) => ({ userId, name: "Olivia Owner" })),
    })) as never);
    const r = await ask("https://names.elitesports.example");
    const c = await marketing.approveWidgetConnect(
      { idempotencyKey: idem(), code: r.code, showApproverName: true },
      as(A.owner),
    );
    expect(c.approvedByName).toBe("Olivia Owner");
    expect((await poll(r)).approvedByName).toBe("Olivia Owner");
    // The default, spelled out, keeps it back.
    const q = await ask("https://quiet.elitesports.example");
    await marketing.approveWidgetConnect(
      { idempotencyKey: idem(), code: q.code, showApproverName: false },
      as(A.owner),
    );
    expect((await poll(q)).approvedByName).toBeUndefined();
    await revokeAll(A);
  });

  it("the approval page reads the coarse region stored when the shop asked, never an address", async () => {
    const r = await ask("https://region.elitesports.example");
    await withGlobal(await getOrm(), (em) =>
      em.execute(`UPDATE site_connect_requests SET request_region = ? WHERE code_hash = ?`, [
        "United Arab Emirates",
        createHash("sha256").update(r.code).digest("hex"),
      ]),
    );
    const preview = await marketing.previewWidgetConnect({ code: r.code }, as(A.owner));
    expect(preview.requestRegion).toBe("United Arab Emirates");
    // The row holds a country name and nothing address-like.
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<Record<string, unknown>[]>(
        `SELECT * FROM site_connect_requests WHERE code_hash = ?`,
        [createHash("sha256").update(r.code).digest("hex")],
      ),
    );
    expect(Object.keys(rows[0]!).filter((k) => /ip|addr/i.test(k))).toEqual([]);
    await marketing.declineWidgetConnect({ idempotencyKey: idem(), code: r.code }, as(A.owner));
  });

  it("is single use: a second Allow is the same connection, never a second key", async () => {
    await revokeAll(A);
    const r = await ask("https://once.elitesports.example", "shopify");
    const first = await allow(A, r);
    const again = await allow(A, r);
    expect(again.keyId).toBe(first.keyId);
    expect((await keys(A)).keys.filter((k) => k.name === "Shop")).toHaveLength(1);
    // Another academy cannot use the same request.
    expect(await code(allow(B, r))).toBe("failed_precondition");
    expect((await keys(B)).keys).toHaveLength(0);
    // The shop asks again from the same plugin: the connection is the same key.
    const second = await ask("https://once.elitesports.example", "shopify");
    expect(
      (await marketing.previewWidgetConnect({ code: second.code }, as(A.owner))).alreadyConnected,
    ).toBe(true);
    expect((await allow(A, second)).keyId).toBe(first.keyId);
    expect((await keys(A)).keys.filter((k) => k.name === "Shop")).toHaveLength(1);
    await revokeAll(A);
  });

  it("only a website editor says yes; a coach reads the question but cannot answer it", async () => {
    const r = await ask("https://coach.elitesports.example");
    expect((await marketing.previewWidgetConnect({ code: r.code }, as(A.coach))).canManage).toBe(
      false,
    );
    expect(await code(allow({ ...A, owner: A.coach }, r))).toBe("permission_denied");
    expect(
      await code(
        marketing.declineWidgetConnect({ idempotencyKey: idem(), code: r.code }, as(A.coach)),
      ),
    ).toBe("permission_denied");
    expect(await poll(r)).toEqual({ state: "pending" });
    expect(await code(marketing.previewWidgetConnect({ code: "A".repeat(43) }, as(A.owner)))).toBe(
      "not_found",
    );
    expect(await code(marketing.previewWidgetConnect({ code: "short" }, as(A.owner)))).toBe(
      "not_found",
    );
  });

  it("ends after 10 minutes: no answer, no yes", async () => {
    const r = await ask("https://late.elitesports.example");
    await endRequest(r);
    expect(await poll(r)).toEqual({ state: "expired" });
    expect((await marketing.previewWidgetConnect({ code: r.code }, as(A.owner))).state).toBe(
      "expired",
    );
    expect(await code(allow(A, r))).toBe("failed_precondition");
    expect(
      (await keys(A)).keys.find((k) => k.sites.some((s) => s.site.includes("late."))),
    ).toBeUndefined();
    // An approved answer is readable until the request ends, then it is gone.
    const ok = await ask("https://ends.elitesports.example");
    await allow(A, ok);
    expect((await poll(ok)).state).toBe("approved");
    await endRequest(ok);
    expect(await poll(ok)).toEqual({ state: "expired" });
    await revokeAll(A);
  });

  it("Cancel is read as 'declined' and closes the request", async () => {
    const r = await ask("https://no.elitesports.example");
    expect(
      await marketing.declineWidgetConnect({ idempotencyKey: idem(), code: r.code }, as(A.owner)),
    ).toEqual({ declined: true });
    expect(await poll(r)).toEqual({ state: "declined" });
    expect(await code(allow(A, r))).toBe("failed_precondition");
    expect(
      await marketing.declineWidgetConnect({ idempotencyKey: idem(), code: r.code }, as(A.owner)),
    ).toEqual({ declined: false });
  });

  it("five working keys at most: Allow is refused, the request stays open for later", async () => {
    await revokeAll(A);
    for (let i = 1; i <= 5; i++)
      await marketing.createWidgetKey(
        { idempotencyKey: idem(), name: `Key ${i}`, kind: "live", sites: [] },
        as(A.owner),
      );
    const r = await ask("https://full.elitesports.example");
    expect(await code(allow(A, r))).toBe("failed_precondition");
    expect(await poll(r)).toEqual({ state: "pending" });
    const [one] = (await keys(A)).keys;
    await marketing.revokeWidgetKey({ idempotencyKey: idem(), id: one!.id }, as(fresh(A.owner)));
    expect((await allow(A, r)).platform).toBe("wordpress");
    await revokeAll(A);
  });
});

describe("disconnecting", () => {
  it("removes the shop's address; a key left with no site is stopped", async () => {
    const r = await ask("https://leave.elitesports.example");
    const c = await allow(A, r);
    const key = (await keys(A)).keys.find((k) => k.id === c.keyId)!.key;
    const after = await marketing.disconnectWidgetConnection(
      { idempotencyKey: idem(), id: c.keyId },
      as(A.owner),
    );
    expect(after.connections).toEqual([]);
    expect(after.keys.map((k) => k.id)).not.toContain(c.keyId);
    expect(after.old.find((o) => o.id === c.keyId)).toMatchObject({ status: "stopped" });
    expect(await code(access(A.host, key))).toBe("not_found");
    // The plugin's poll reads nothing once the key stopped.
    expect(await poll(r)).toEqual({ state: "expired" });
    // Disconnecting twice, or a key nobody connected, is refused.
    expect(
      await code(
        marketing.disconnectWidgetConnection({ idempotencyKey: idem(), id: c.keyId }, as(A.owner)),
      ),
    ).toBe("not_found");
  });

  it("a key an admin added other sites to keeps working for them", async () => {
    const r = await ask("https://shared.elitesports.example");
    const c = await allow(A, r);
    await marketing.changeWidgetKeySites(
      { idempotencyKey: idem(), id: c.keyId, add: "blog.elitesports.example" },
      as(A.owner),
    );
    const after = await marketing.disconnectWidgetConnection(
      { idempotencyKey: idem(), id: c.keyId },
      as(A.owner),
    );
    const key = after.keys.find((k) => k.id === c.keyId)!;
    expect(key.sites.map((s) => s.site)).toEqual(["https://blog.elitesports.example"]);
    expect(await access(A.host, key.key)).toMatchObject({
      sites: ["https://blog.elitesports.example"],
    });
    expect(after.connections).toEqual([]);
    await revokeAll(A);
  });

  it("refuses a key made by hand, a coach, and another academy's key", async () => {
    const made = await marketing.createWidgetKey(
      { idempotencyKey: idem(), name: "By hand", kind: "live", sites: ["a.elitesports.example"] },
      as(A.owner),
    );
    expect(
      await code(
        marketing.disconnectWidgetConnection({ idempotencyKey: idem(), id: made.id }, as(A.owner)),
      ),
    ).toBe("failed_precondition");
    const c = await allow(A, await ask("https://mine.elitesports.example"));
    expect(
      await code(
        marketing.disconnectWidgetConnection({ idempotencyKey: idem(), id: c.keyId }, as(A.coach)),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        marketing.disconnectWidgetConnection({ idempotencyKey: idem(), id: c.keyId }, as(B.owner)),
      ),
    ).toBe("not_found");
    expect((await keys(A)).connections.map((x) => x.keyId)).toContain(c.keyId);
    await revokeAll(A);
  });
});

/** The `left` mark as stored (tenant-scoped read, as the service does). */
async function leftMark(w: World, keyId: string) {
  const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute<{ left_at: Date | null; proven: boolean }[]>(
      `SELECT connect_left_at AS left_at, connect_left_proven AS proven
         FROM site_widget_keys WHERE tenant_id = ?::uuid AND id = ?`,
      [fromPublicId("tenant", w.tenantId), keyId],
    ),
  );
  return rows[0] ?? null;
}

describe("the shop says it left (public, advisory)", () => {
  it("records an unproven left but shows no warning on the console's card (CTO 28 Nov)", async () => {
    const r = await ask("https://gone.elitesports.example", "shopify");
    const c = await allow(A, r);
    const { key } = (await keys(A)).keys.find((k) => k.id === c.keyId)!;
    // Wrong shop, wrong host, a made-up key: the same answer, no mark.
    for (const body of [
      { host: A.host, key, shop: "https://other.elitesports.example" },
      { host: B.host, key, shop: "https://gone.elitesports.example" },
      {
        host: A.host,
        key: `pk_live_ae1_${"Z".repeat(32)}`,
        shop: "https://gone.elitesports.example",
      },
      { host: A.host, key: "nope", shop: "https://gone.elitesports.example" },
    ])
      expect(await marketing.widgetConnectionLeft(body)).toEqual({ ok: true });
    expect((await keys(A)).connections[0]!.shopLeftAt).toBeNull();
    expect(
      await marketing.widgetConnectionLeft({
        host: A.host,
        key,
        shop: "https://gone.elitesports.example",
      }),
    ).toEqual({ ok: true });
    // Recorded, unproven: the call proves nothing, so the card says nothing.
    const mark = await leftMark(A, c.keyId);
    expect(mark?.left_at).toBeTruthy();
    expect(mark?.proven).toBe(false);
    const card = (await keys(A)).connections.find((x) => x.keyId === c.keyId);
    expect(card?.shopLeftAt).toBeNull();
    // Only a proven signal reaches the card (the plugin release brings the proof).
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE site_widget_keys SET connect_left_proven = true WHERE tenant_id = ?::uuid AND id = ?`,
        [fromPublicId("tenant", A.tenantId), c.keyId],
      ),
    );
    const proven = (await keys(A)).connections.find((x) => x.keyId === c.keyId);
    expect(proven?.shopLeftAt).toBeTruthy();
    // Access is untouched: only an admin removes the address.
    expect(await access(A.host, key)).toEqual({
      sites: ["https://gone.elitesports.example"],
      test: false,
    });
    await revokeAll(A);
  });
});

/** The left proof's binding as stored on the key (tenant-scoped read, as the service does). */
async function proofBinding(w: World, keyId: string) {
  const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute<{ hash: string | null; request: string | null }[]>(
      `SELECT connect_left_hash AS hash, connect_left_request AS request
         FROM site_widget_keys WHERE tenant_id = ?::uuid AND id = ?`,
      [fromPublicId("tenant", w.tenantId), keyId],
    ),
  );
  return rows[0] ?? null;
}

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

/** Ask, Allow in A, and read the approved answer once: the plugin's side of a connection. */
async function connected(shop: string, platform: "wordpress" | "shopify" = "wordpress") {
  const r = await ask(shop, platform);
  const c = await allow(A, r);
  const answer = await poll(r);
  const key = answer.key ?? "";
  expect(key).toMatch(WIDGET_KEY_PATTERN);
  return { r, c, key, proof: answer.leftProof ?? "" };
}

const leave = (key: string, shop: string, leftProof?: string) =>
  marketing.widgetConnectionLeft({
    host: A.host,
    key,
    shop,
    ...(leftProof === undefined ? {} : { leftProof }),
  });

const card = async (keyId: string) =>
  (await keys(A)).connections.find((x) => x.keyId === keyId) ?? null;

describe("the left proof (ACA-2625)", () => {
  it("the approved poll hands the connection's proof, the same on every poll; only its SHA-256 is kept", async () => {
    await revokeAll(A);
    const shop = "https://proof.elitesports.example";
    const r = await ask(shop);
    // Nothing before the yes.
    expect(await poll(r)).toEqual({ state: "pending" });
    const c = await allow(A, r);
    const first = await poll(r);
    expect(first.state).toBe("approved");
    expect(first.leftProof).toMatch(WIDGET_CONNECT_SECRET_PATTERN);
    // Worked out from the poll value only the plugin holds: a lost answer is read again, unchanged.
    expect(first.leftProof).toBe(leftProofFor(r.poll));
    expect((await poll(r)).leftProof).toBe(first.leftProof);
    expect(first.leftProof).not.toBe(r.poll);
    expect(first.leftProof).not.toBe(r.code);
    // The key holds the SHA-256 of the proof and of the request that bound it, never the proof.
    const binding = await proofBinding(A, c.keyId);
    expect(binding).toEqual({ hash: sha(first.leftProof ?? ""), request: sha(r.code) });
    const row = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<Record<string, unknown>[]>(
        `SELECT * FROM site_widget_keys WHERE tenant_id = ?::uuid AND id = ?`,
        [fromPublicId("tenant", A.tenantId), c.keyId],
      ),
    );
    expect(Object.values(row[0] ?? {}).map(String)).not.toContain(first.leftProof);
    // The console's card and the key list never carry the proof.
    expect(JSON.stringify(await keys(A))).not.toContain(first.leftProof ?? "-");
    // A wrong poll value reads nothing, so it gets no proof either.
    expect(await marketing.pollWidgetConnect({ code: r.code, poll: "P".repeat(43) })).toEqual({
      state: "expired",
    });
    await revokeAll(A);
  });

  it("a left that carries the proof is proven: the card shows it; access is untouched", async () => {
    await revokeAll(A);
    const shop = "https://proven.elitesports.example";
    const { c, key, proof } = await connected(shop, "shopify");
    expect(proof).toMatch(WIDGET_CONNECT_SECRET_PATTERN);
    const before = Date.now();
    expect(await leave(key, shop, proof)).toEqual({ ok: true });
    const mark = await leftMark(A, c.keyId);
    expect(mark?.proven).toBe(true);
    expect(Math.abs(new Date(mark?.left_at ?? 0).getTime() - before)).toBeLessThan(60_000);
    const shown = await card(c.keyId);
    expect(shown?.shopLeftAt).toBe(new Date(mark?.left_at ?? 0).toISOString());
    // Only an admin removes the address.
    expect(await access(A.host, key)).toEqual({ sites: [shop], test: false });
    // A second proven call keeps the first date.
    await leave(key, shop, proof);
    expect((await card(c.keyId))?.shopLeftAt).toBe(shown?.shopLeftAt);
    await revokeAll(A);
  });

  it("no proof, a wrong proof, a malformed one or another connection's proof stays unproven", async () => {
    await revokeAll(A);
    const shop = "https://unproven.elitesports.example";
    const other = await connected("https://other-proof.elitesports.example");
    const { c, key, proof } = await connected(shop);
    for (const wrong of [
      undefined,
      "",
      "Z".repeat(43),
      `${proof}x`,
      proof.slice(1),
      other.proof,
      // The poll value itself is not the proof.
      leftProofFor("Q".repeat(43)),
    ]) {
      expect(await leave(key, shop, wrong)).toEqual({ ok: true });
      expect((await leftMark(A, c.keyId))?.proven, String(wrong)).toBe(false);
      expect((await card(c.keyId))?.shopLeftAt ?? null).toBeNull();
    }
    // The right proof sent for the wrong shop or through another academy's host changes nothing.
    await marketing.widgetConnectionLeft({
      host: A.host,
      key,
      shop: "https://elsewhere.elitesports.example",
      leftProof: proof,
    });
    await marketing.widgetConnectionLeft({ host: B.host, key, shop, leftProof: proof });
    expect((await leftMark(A, c.keyId))?.proven).toBe(false);
    // An unproven mark (anyone may have sent it) is replaced by the proven call.
    expect(await leave(key, shop, proof)).toEqual({ ok: true });
    expect((await leftMark(A, c.keyId))?.proven).toBe(true);
    // An unproven call after it never takes the proof back.
    await leave(key, shop);
    await leave(key, shop, "Y".repeat(43));
    expect((await leftMark(A, c.keyId))?.proven).toBe(true);
    expect((await card(c.keyId))?.shopLeftAt).toBeTruthy();
    await revokeAll(A);
  });

  it("a renewed connection binds a new proof: the old one stops proving and the old mark goes", async () => {
    await revokeAll(A);
    const shop = "https://renewed.elitesports.example";
    const old = await connected(shop);
    await leave(old.key, shop, old.proof);
    expect((await card(old.c.keyId))?.shopLeftAt).toBeTruthy();
    // The shop connects again (a new install): the same key, a new request.
    const next = await ask(shop);
    expect((await allow(A, next)).keyId).toBe(old.c.keyId);
    // The old mark belonged to the connection that ended.
    expect(await leftMark(A, old.c.keyId)).toEqual({ left_at: null, proven: false });
    expect((await card(old.c.keyId))?.shopLeftAt).toBeNull();
    const answer = await poll(next);
    expect(answer.leftProof).toBe(leftProofFor(next.poll));
    expect(answer.leftProof).not.toBe(old.proof);
    expect(await proofBinding(A, old.c.keyId)).toEqual({
      hash: sha(answer.leftProof ?? ""),
      request: sha(next.code),
    });
    // The older request still reads its answer, but without a proof: it can never bind one again.
    const stale = await poll(old.r);
    expect(stale.state).toBe("approved");
    expect(stale).not.toHaveProperty("leftProof");
    expect((await proofBinding(A, old.c.keyId))?.hash).toBe(sha(answer.leftProof ?? ""));
    // The old proof proves nothing now; the new one does.
    await leave(old.key, shop, old.proof);
    expect((await leftMark(A, old.c.keyId))?.proven).toBe(false);
    await leave(old.key, shop, answer.leftProof);
    expect((await leftMark(A, old.c.keyId))?.proven).toBe(true);
    await revokeAll(A);
  });

  it("Disconnect in the console forgets the proof with the connection", async () => {
    await revokeAll(A);
    const shop = "https://forget.elitesports.example";
    const { c } = await connected(shop);
    await marketing.changeWidgetKeySites(
      { idempotencyKey: idem(), id: c.keyId, add: "blog2.elitesports.example" },
      as(A.owner),
    );
    expect((await proofBinding(A, c.keyId))?.hash).toMatch(/^[0-9a-f]{64}$/);
    await marketing.disconnectWidgetConnection(
      { idempotencyKey: idem(), id: c.keyId },
      as(A.owner),
    );
    expect(await proofBinding(A, c.keyId)).toEqual({ hash: null, request: null });
    await revokeAll(A);
  });

  it("a key connected before the release has no proof: its left stays unproven", async () => {
    await revokeAll(A);
    const shop = "https://before.elitesports.example";
    const r = await ask(shop);
    const c = await allow(A, r);
    // As a key made before migration 50: no request binds it.
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE site_widget_keys SET connect_left_request = NULL, connect_left_hash = NULL
          WHERE tenant_id = ?::uuid AND id = ?`,
        [fromPublicId("tenant", A.tenantId), c.keyId],
      ),
    );
    const answer = await poll(r);
    expect(answer.state).toBe("approved");
    expect(answer).not.toHaveProperty("leftProof");
    expect(await proofBinding(A, c.keyId)).toEqual({ hash: null, request: null });
    await leave(answer.key ?? "", shop, leftProofFor(r.poll));
    expect((await leftMark(A, c.keyId))?.proven).toBe(false);
    await revokeAll(A);
  });

  it("the proof's shape and the timing-safe check (unit)", () => {
    const pollValue = "a".repeat(43);
    const proof = leftProofFor(pollValue);
    expect(proof).toMatch(WIDGET_CONNECT_SECRET_PATTERN);
    expect(leftProofFor(pollValue)).toBe(proof);
    expect(leftProofFor("b".repeat(43))).not.toBe(proof);
    const stored = sha(proof);
    expect(leftProofMatches(proof, stored)).toBe(true);
    expect(leftProofMatches(leftProofFor("b".repeat(43)), stored)).toBe(false);
    expect(leftProofMatches(proof, null)).toBe(false);
    expect(leftProofMatches(proof, undefined)).toBe(false);
    expect(leftProofMatches(proof, "")).toBe(false);
    expect(leftProofMatches(proof, stored.toUpperCase())).toBe(false);
    expect(leftProofMatches(proof, stored.slice(2))).toBe(false);
    expect(leftProofMatches("", stored)).toBe(false);
    expect(leftProofMatches(`${proof}=`, stored)).toBe(false);
  });
});

describe("tenant isolation and clean-up", () => {
  it("B sees none of A's connections and cannot read the poll without the poll value", async () => {
    const r = await ask("https://iso.elitesports.example");
    await allow(A, r);
    expect((await keys(B)).connections).toEqual([]);
    expect(await marketing.pollWidgetConnect({ code: r.code, poll: "B".repeat(43) })).toEqual({
      state: "expired",
    });
    await revokeAll(A);
  });

  it("deletes requests that ended more than a day ago", async () => {
    const old = await ask("https://old.elitesports.example");
    const recent = await ask("https://recent.elitesports.example");
    await endRequest(old, "2 days");
    await endRequest(recent, "1 hour");
    expect(await sweepConnectRequests()).toBeGreaterThanOrEqual(1);
    const left = await withGlobal(await getOrm(), (em) =>
      em.execute<{ shop: string }[]>(
        `SELECT shop FROM site_connect_requests WHERE shop IN (?, ?)`,
        ["https://old.elitesports.example", "https://recent.elitesports.example"],
      ),
    );
    expect(left.map((x) => x.shop)).toEqual(["https://recent.elitesports.example"]);
  });
});

describe("a ceiling on all connect asks (follow-up 16)", () => {
  it("stops the (max+1)th ask of a window from any source, and is not a per-shop counter", async () => {
    const key = `ceiling-test-${Date.now()}`;
    const rule = { ...START_ALL, bucket: `${START_ALL.bucket}-test`, max: 5 };
    for (let i = 0; i < rule.max; i++) await hit(sendLimits, rule, key);
    await expect(hit(sendLimits, rule, key)).rejects.toBeTruthy();
    // The real rule counts all asks together under one key: a shop's own allowance is START_SHOP's job.
    expect(START_ALL.max).toBeGreaterThan(100);
    expect(START_ALL.bucket).not.toContain("shop");
  });
});

describe("the poll's body cap (ACA-2451)", () => {
  it("an oversized poll is refused; the plugin's own poll still reads its answer", async () => {
    const r = await ask("https://cap.elitesports.example");
    expect(
      await code(
        marketing.pollWidgetConnect({
          code: r.code,
          poll: `${r.poll}${"x".repeat(SITE_POLL_BODY_LIMIT)}`,
        }),
      ),
    ).toBe("invalid_argument");
    expect((await poll(r)).state).toBe("pending");
  });
});

describe("the start's and the leave's body cap (ACA-2451)", () => {
  const pad = "x".repeat(SITE_CONNECT_BODY_LIMIT);
  const shop = "https://capped.elitesports.example";

  it("an oversized start makes no request", async () => {
    const pending = async () => {
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM site_connect_requests WHERE shop = ?`,
          [shop],
        ),
      );
      return rows[0]?.n ?? 0;
    };
    expect(
      await code(
        marketing.startWidgetConnect({ platform: "wordpress", shop, returnPath: `/${pad}` }),
      ),
    ).toBe("invalid_argument");
    expect(await pending()).toBe(0);
  });

  it("an oversized leave records nothing", async () => {
    const r = await ask(shop, "shopify");
    const c = await allow(A, r);
    const key = (await keys(A)).keys.find((k) => k.id === c.keyId)?.key ?? "";
    expect(key).not.toBe("");
    expect(
      await code(marketing.widgetConnectionLeft({ host: A.host, key, shop: `${shop}/${pad}` })),
    ).toBe("invalid_argument");
    expect((await leftMark(A, c.keyId))?.left_at).toBeNull();
    await revokeAll(A);
  });
});
