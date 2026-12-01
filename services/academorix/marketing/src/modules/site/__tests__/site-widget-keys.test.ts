import { withGlobal, withTenant } from "@academorix/db";
import { WIDGET_KEY_PATTERN, type WidgetKeyWire } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { marketing, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { opsWorld, type OpsWorld } from "../../../../../scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";
import {
  countWidgetEvent,
  inspectPage,
  OTHER_ORIGIN,
  UNLISTED_ORIGINS_PER_DAY,
  UNLISTED_ORIGINS_PER_DAY_ACADEMY,
  pageNet,
  pageReader,
  privateAddress,
  publicLookup,
  sweepWidgetKeys,
} from "../actions/site-widget-keys.action";
import {
  setSitesWorkerTokenForTests,
  SITE_SEEN_BODY_LIMIT,
} from "../services/site-worker-auth.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * Publishable widget keys (study 03-embed-widgets §8 to §10; canvas EmbedKeys, EmbedSnippet,
 * EmbedUsage): allowed sites are origins (https, a public name, one level of wildcard; http only
 * for a test key on localhost), five working keys at most, ten sites per key, rotation with the
 * 7-day grace (or none), revoke at once behind a fresh second factor, "seen on a site not on your
 * list" and "Not ours", usage with small numbers kept vague, Check my site, the sites Worker's
 * access read, and tenant isolation (endpoints, the public host and RLS fail-closed).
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
/** The same member, having just proved a second factor. */
const fresh = (a: AuthData): AuthData => ({ ...a, secondFactorAt: new Date().toISOString() });

interface World extends OpsWorld {
  host: string;
}

async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  return { ...w, host: `${academy!.slug}.sites.academorix.test` };
}

const create = (w: World, name: string, sites: string[] = [], kind: "live" | "test" = "live") =>
  marketing.createWidgetKey({ idempotencyKey: idem(), name, kind, sites }, as(w.owner));

const access = (host: string, key: string) => marketing.widgetAccess({ host, key });

/** Move a rotated key's grace into the past (time passing). */
async function endGrace(w: World, id: string) {
  await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute(
      `UPDATE site_widget_keys SET grace_until = now() - interval '1 minute'
        WHERE tenant_id = ?::uuid AND id = ?`,
      [tid(em), id],
    ),
  );
}

/** Revoke every working key of an academy (a clean start for a case). */
async function revokeAll(w: World) {
  const list = await marketing.listWidgetKeys(as(w.owner));
  for (const k of list.keys)
    await marketing.revokeWidgetKey({ idempotencyKey: idem(), id: k.id }, as(fresh(w.owner)));
}

let A: World;
let B: World;
beforeAll(async () => {
  A = await world("wka");
  B = await world("wkb");
});
afterEach(() => vi.restoreAllMocks());

describe("making a key", () => {
  it("a live key: the whole key once made, sites as origins, listed with who made it", async () => {
    const k = await create(A, " Main  website ", [
      "www.elitesports.example",
      "HTTPS://Shop.EliteSports.example/",
      "https://*.camps.example",
    ]);
    expect(k.name).toBe("Main website");
    expect(k.key).toMatch(WIDGET_KEY_PATTERN);
    expect(k.key.startsWith("pk_live_ae1_")).toBe(true);
    expect(k.prefix).toBe(k.key.slice(0, 16));
    expect(k.sites.map((s) => s.site)).toEqual([
      "https://www.elitesports.example",
      "https://shop.elitesports.example",
      "https://*.camps.example",
    ]);
    expect(k.sites.every((s) => s.lastSeenAt === null)).toBe(true);
    expect(k.status).toBe("unused");
    const list = await marketing.listWidgetKeys(as(A.owner));
    expect(list).toMatchObject({ limit: 5, siteLimit: 10, canManage: true });
    expect(list.keys.map((x) => x.id)).toContain(k.id);
    expect(await access(A.host, k.key)).toEqual({
      sites: k.sites.map((s) => s.site),
      test: false,
    });
    await revokeAll(A);
  });

  it("refuses http, paths, IP addresses and bare wildcards; a test key takes localhost", async () => {
    for (const site of [
      "http://blog.elitesports.example",
      "https://elitesports.example/free-trial",
      "https://10.0.0.8",
      "localhost:3000",
      "*",
      "https://*.com",
    ])
      expect(await code(create(A, "Bad", [site])), site).toBe("invalid_argument");
    const t = await create(A, "Testing", ["localhost:3000", "http://127.0.0.1:8080"], "test");
    expect(t.kind).toBe("test");
    expect(t.status).toBe("test");
    expect(t.key.startsWith("pk_test_ae1_")).toBe(true);
    expect(t.sites.map((s) => s.site)).toEqual(["http://localhost:3000", "http://127.0.0.1:8080"]);
    expect(await access(A.host, t.key)).toMatchObject({ test: true });
    expect(
      await code(
        marketing.changeWidgetKeySites(
          { idempotencyKey: idem(), id: t.id, add: "http://blog.elitesports.example" },
          as(A.owner),
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        marketing.createWidgetKey(
          { idempotencyKey: idem(), name: "", kind: "live", sites: [] },
          as(A.owner),
        ),
      ),
    ).toBe("invalid_argument");
    await revokeAll(A);
  });

  it("five working keys at most; ten sites per key", async () => {
    const made: WidgetKeyWire[] = [];
    for (let i = 1; i <= 5; i++) made.push(await create(A, `Key ${i}`));
    expect(await code(create(A, "Sixth"))).toBe("failed_precondition");
    // A rotated key running out does not count, and its replacement takes its place.
    await marketing.rotateWidgetKey(
      { idempotencyKey: idem(), id: made[0]!.id, grace: true },
      as(A.owner),
    );
    expect(await code(create(A, "Sixth"))).toBe("failed_precondition");
    // A revoked key frees a place.
    await marketing.revokeWidgetKey(
      { idempotencyKey: idem(), id: made[1]!.id },
      as(fresh(A.owner)),
    );
    const sixth = await create(A, "Sixth");
    for (let i = 1; i <= 10; i++)
      await marketing.changeWidgetKeySites(
        { idempotencyKey: idem(), id: sixth.id, add: `site${i}.elitesports.example` },
        as(A.owner),
      );
    expect(
      await code(
        marketing.changeWidgetKeySites(
          { idempotencyKey: idem(), id: sixth.id, add: "site11.elitesports.example" },
          as(A.owner),
        ),
      ),
    ).toBe("failed_precondition");
    const removed = await marketing.changeWidgetKeySites(
      { idempotencyKey: idem(), id: sixth.id, remove: "https://site1.elitesports.example" },
      as(A.owner),
    );
    expect(removed.sites).toHaveLength(9);
    await revokeAll(A);
  });

  it("only website editors manage keys", async () => {
    expect(await code(marketing.listWidgetKeys(as(A.coach)))).toBe("permission_denied");
    expect(
      await code(
        marketing.createWidgetKey(
          { idempotencyKey: idem(), name: "Mine", kind: "live", sites: [] },
          as(A.coach),
        ),
      ),
    ).toBe("permission_denied");
    expect(await code(marketing.widgetUsage({ days: "30" }, as(A.guardian)))).toBe(
      "permission_denied",
    );
  });
});

describe("rotating and revoking", () => {
  it("rotate with grace: the old key keeps working 7 days, then stops", async () => {
    const old = await create(A, "Summer camp blog", ["blog.elitesports.example"]);
    const next = await marketing.rotateWidgetKey(
      { idempotencyKey: idem(), id: old.id, grace: true },
      as(A.owner),
    );
    expect(next.key).not.toBe(old.key);
    expect(next.name).toBe(old.name);
    expect(next.sites.map((s) => s.site)).toEqual(old.sites.map((s) => s.site));
    expect(await access(A.host, old.key)).toMatchObject({
      sites: ["https://blog.elitesports.example"],
    });
    expect(await access(A.host, next.key)).toMatchObject({ test: false });
    const list = await marketing.listWidgetKeys(as(A.owner));
    const ending = list.old.find((o) => o.id === old.id)!;
    expect(ending).toMatchObject({ status: "ending", replacedBy: next.id, revokedAt: null });
    const days = (Date.parse(ending.endsAt!) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    expect(list.keys.map((k) => k.id)).not.toContain(old.id);
    // A rotated key can't be rotated again.
    expect(
      await code(
        marketing.rotateWidgetKey({ idempotencyKey: idem(), id: old.id, grace: true }, as(A.owner)),
      ),
    ).toBe("not_found");
    await endGrace(A, old.id);
    expect(await code(access(A.host, old.key))).toBe("not_found");
    expect(
      (await marketing.listWidgetKeys(as(A.owner))).old.find((o) => o.id === old.id),
    ).toMatchObject({ status: "stopped" });
    await revokeAll(A);
  });

  it("rotate without grace stops the old key at once", async () => {
    const old = await create(A, "Shop", ["shop.elitesports.example"]);
    await marketing.rotateWidgetKey(
      { idempotencyKey: idem(), id: old.id, grace: false },
      as(A.owner),
    );
    expect(await code(access(A.host, old.key))).toBe("not_found");
    await revokeAll(A);
  });

  it("revoke needs a fresh second factor, stops at once and is never back on", async () => {
    const k = await create(A, "Open day page", ["www.elitesports.example"]);
    expect(
      await code(marketing.revokeWidgetKey({ idempotencyKey: idem(), id: k.id }, as(A.owner))),
    ).toBe("permission_denied");
    expect(await access(A.host, k.key)).toBeTruthy();
    const after = await marketing.revokeWidgetKey(
      { idempotencyKey: idem(), id: k.id, reason: "Shop closed for the season" },
      as(fresh(A.owner)),
    );
    expect(after.keys.map((x) => x.id)).not.toContain(k.id);
    expect(after.old.find((o) => o.id === k.id)).toMatchObject({ status: "stopped" });
    expect(await code(access(A.host, k.key))).toBe("not_found");
    // A second revoke changes nothing; the key can't take sites again.
    expect(
      await code(
        marketing.revokeWidgetKey({ idempotencyKey: idem(), id: k.id }, as(fresh(A.owner))),
      ),
    ).toBe("ok");
    expect(
      await code(
        marketing.changeWidgetKeySites(
          { idempotencyKey: idem(), id: k.id, add: "elitesports.example" },
          as(A.owner),
        ),
      ),
    ).toBe("not_found");
    // "Stop it now" on a rotated key running out is a revoke too.
    const r = await create(A, "Rotated");
    await marketing.rotateWidgetKey({ idempotencyKey: idem(), id: r.id, grace: true }, as(A.owner));
    await marketing.revokeWidgetKey({ idempotencyKey: idem(), id: r.id }, as(fresh(A.owner)));
    expect(await code(access(A.host, r.key))).toBe("not_found");
    await revokeAll(A);
  });

  it("stopped keys are deleted 90 days on", async () => {
    const k = await create(A, "Gone");
    await marketing.revokeWidgetKey({ idempotencyKey: idem(), id: k.id }, as(fresh(A.owner)));
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE site_widget_keys SET revoked_at = now() - interval '91 days'
          WHERE tenant_id = ?::uuid AND id = ?`,
        [tid(em), k.id],
      ),
    );
    const r = await sweepWidgetKeys(A.tenantId);
    expect(r.keys).toBeGreaterThanOrEqual(1);
    expect((await marketing.listWidgetKeys(as(A.owner))).old.map((o) => o.id)).not.toContain(k.id);
  });
});

describe("where widgets opened", () => {
  it("counts views per site; a site not on the list is reported until 'Not ours'", async () => {
    const k = await create(A, "Main website", ["www.elitesports.example"]);
    const view = (parent: string, widget = "trial") =>
      countWidgetEvent({ host: A.host, key: k.key, widget, parent, event: "view" });
    for (let i = 0; i < 12; i++) await view("https://www.elitesports.example");
    for (let i = 0; i < 3; i++) await view("https://blog.elitesports.example");
    await countWidgetEvent({
      host: A.host,
      key: k.key,
      widget: "trial",
      parent: "https://www.elitesports.example",
      event: "sent",
    });
    // "Book a place" pressed in the frame: ten counted here, one through the Worker's endpoint.
    for (let i = 0; i < 10; i++)
      await countWidgetEvent({
        host: A.host,
        key: k.key,
        widget: "trial",
        parent: "https://www.elitesports.example",
        event: "book",
      });
    await marketing.widgetSeen({
      host: A.host,
      key: k.key,
      widget: "trial",
      parent: "https://www.elitesports.example",
      event: "book",
    });
    // Junk is dropped: a made-up widget word, not an origin, another academy's host.
    await countWidgetEvent({
      host: A.host,
      key: k.key,
      widget: "<x>",
      parent: "https://a.example",
      event: "view",
    });
    await countWidgetEvent({
      host: A.host,
      key: k.key,
      widget: "trial",
      parent: "nope",
      event: "view",
    });
    await countWidgetEvent({
      host: B.host,
      key: k.key,
      widget: "trial",
      parent: "https://www.elitesports.example",
      event: "view",
    });

    const list = await marketing.listWidgetKeys(as(A.owner));
    const mine = list.keys.find((x) => x.id === k.id)!;
    expect(mine.status).toBe("working");
    expect(mine.sites[0]!.lastSeenAt).not.toBeNull();
    expect(mine.seenElsewhere).toEqual([{ host: "blog.elitesports.example", times: null }]);

    const usage = await marketing.widgetUsage({ days: "30" }, as(A.owner));
    expect(usage.days).toBe(30);
    expect(usage.views).toBe(12);
    // One request: under 10, so said vaguely.
    expect(usage.requests).toBeNull();
    // The second KPI row (EmbedUsage): the branch filter and "Book a place", with their Before totals.
    expect(usage).toMatchObject({ filtered: 0, filteredBefore: 0, booked: 11, bookedBefore: 0 });
    expect(usage.sitesShowing).toBe(1);
    expect(usage.sitesAllowed).toBe(1);
    const www = usage.bySite.find((s) => s.host === "www.elitesports.example")!;
    expect(www).toMatchObject({ views: 12, listed: true, widgets: ["trial"] });
    const blog = usage.bySite.find((s) => s.host === "blog.elitesports.example")!;
    expect(blog).toMatchObject({ views: 0, listed: false, linkShown: null });
    expect(usage.byWidget).toEqual([
      { widget: "trial", views: 12, started: 0, sent: null, filtered: 0, booked: 11 },
    ]);
    expect(JSON.stringify(usage)).not.toMatch(/\d+\.\d+\.\d+\.\d+|usr_|ath_|@/);

    await marketing.dismissWidgetHost(
      { idempotencyKey: idem(), id: k.id, host: "blog.elitesports.example" },
      as(A.owner),
    );
    expect(
      (await marketing.listWidgetKeys(as(A.owner))).keys.find((x) => x.id === k.id)!.seenElsewhere,
    ).toEqual([]);
    // B counted nothing of A's.
    expect((await marketing.widgetUsage({ days: "30" }, as(B.owner))).bySite).toEqual([]);
    await revokeAll(A);
  });
});

describe("a stranger naming origins", () => {
  it("counts at most 50 distinct unlisted origins a day for a key and folds the rest into one bucket; listed sites are never folded", async () => {
    const w = await world("wko");
    const k = await create(w, "Main website", ["www.elitesports.example"]);
    const view = (parent: string) =>
      countWidgetEvent({ host: w.host, key: k.key, widget: "trial", parent, event: "view" });
    for (let i = 0; i < UNLISTED_ORIGINS_PER_DAY + 7; i++) await view(`https://s${i}.junk.example`);
    // A site already counted today keeps its own row; the listed site is counted by its name.
    await view("https://s0.junk.example");
    await view("https://www.elitesports.example");
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ origin: string; listed: boolean; n: number }[]>(
        `SELECT origin, listed, sum(n)::int AS n FROM site_widget_counts
          WHERE tenant_id = ?::uuid AND key_id = ? GROUP BY origin, listed`,
        [tid(em), k.id],
      ),
    );
    const unlisted = rows.filter((r) => !r.listed);
    expect(unlisted.length).toBe(UNLISTED_ORIGINS_PER_DAY + 1);
    expect(unlisted.find((r) => r.origin === OTHER_ORIGIN)?.n).toBe(7);
    expect(unlisted.find((r) => r.origin === "https://s0.junk.example")?.n).toBe(2);
    expect(rows.find((r) => r.listed)?.origin).toBe("https://www.elitesports.example");
    await revokeAll(w);
  });
});

describe("Check my site", () => {
  it("finds the code with the academy's key and says whether the site is listed", async () => {
    const k = await create(A, "Main website", ["www.elitesports.example"]);
    const page = (key: string, src = "https://elite.sites.academorix.com/embed/v1/loader.js") =>
      `<html><body><script async\n  src="${src}"\n  data-key="${key}"></script></body></html>`;
    const read = vi.spyOn(pageReader, "read");

    read.mockResolvedValueOnce(page(k.key));
    expect(
      await marketing.checkWidgetPage(
        { url: "www.elitesports.example/free-trial?x=1#top" },
        as(A.owner),
      ),
    ).toMatchObject({
      outcome: "found",
      url: "https://www.elitesports.example/free-trial",
      version: "1.2.0",
      kind: "live",
      keyId: k.id,
    });
    read.mockResolvedValueOnce(
      page(k.key, "https://elite.sites.academorix.com/embed/v1.4.2/loader.js"),
    );
    expect(
      await marketing.checkWidgetPage(
        { url: "https://blog.elitesports.example/summer-camp" },
        as(A.owner),
      ),
    ).toMatchObject({
      outcome: "not_listed",
      version: "1.4.2",
      site: "https://blog.elitesports.example",
    });
    read.mockResolvedValueOnce("<html><body>No code here</body></html>");
    expect(
      await marketing.checkWidgetPage({ url: "https://elitesports.example/camps" }, as(A.owner)),
    ).toMatchObject({ outcome: "not_found", version: null });
    // Another academy's key on the page is not this academy's code.
    const theirs = await create(B, "Theirs", ["www.elitesports.example"]);
    read.mockResolvedValueOnce(page(theirs.key));
    expect(
      await marketing.checkWidgetPage({ url: "https://www.elitesports.example/" }, as(A.owner)),
    ).toMatchObject({ outcome: "not_found", keyId: null });
    read.mockResolvedValueOnce(null);
    expect(
      await marketing.checkWidgetPage({ url: "https://www.elitesports.example/" }, as(A.owner)),
    ).toMatchObject({ outcome: "unreachable" });
    // Never http, an address or a local name: the server is never pointed inside.
    for (const url of [
      "http://www.elitesports.example",
      "https://127.0.0.1/",
      "https://localhost/",
      "https://intranet/",
    ])
      expect(await code(marketing.checkWidgetPage({ url }, as(A.owner))), url).toBe(
        "invalid_argument",
      );
    expect(read).toHaveBeenCalledTimes(5);
    await revokeAll(A);
    await revokeAll(B);
  });

  it("reads the loader and its key from script tags only; private addresses are refused", () => {
    expect(
      inspectPage(`<p>/embed/v1/loader.js data-key="pk_live_ae1_${"a".repeat(32)}"</p>`),
    ).toEqual([]);
    expect(inspectPage(`<script src=/embed/v1/loader.js></script>`)).toEqual([
      { version: "1.2.0", key: null },
    ]);
    for (const ip of [
      "10.1.2.3",
      "127.0.0.1",
      "169.254.169.254",
      "172.20.0.1",
      "192.168.1.1",
      "100.64.0.1",
      "::1",
      "fd00::1",
      "fe80::1",
      "::ffff:10.0.0.1",
      "0.0.0.0",
      // IPv4 carried in IPv6, in every spelling (SI23)
      "::ffff:7f00:1",
      "::ffff:a00:1",
      "0:0:0:0:0:ffff:7f00:1",
      "::ffff:169.254.169.254",
      "[::1]",
      "not-an-ip",
    ])
      expect(privateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "2606:4700::1111", "::ffff:5db8:d822"])
      expect(privateAddress(ip), ip).toBe(false);
  });

  it("the page reader never opens an IP literal, IPv6 in brackets included (SI23)", async () => {
    for (const url of [
      "https://[::1]/",
      "https://[fd00::1]/",
      "https://[::ffff:7f00:1]/",
      "https://[2606:4700::1111]/",
      "https://127.0.0.1/",
      "https://93.184.216.34/",
    ])
      expect(await pageReader.read(url), url).toBeNull();
  });

  it("a redirect to an IP literal is not followed: one request, no second hop (SI23)", async () => {
    const seen: string[] = [];
    const request = vi.spyOn(pageNet, "request").mockImplementation(((
      u: URL,
      _o: unknown,
      cb: (r: unknown) => void,
    ) => {
      seen.push(u.toString());
      const res = {
        statusCode: 302,
        headers: { location: "https://[::1]/" },
        resume() {},
        on() {},
      };
      queueMicrotask(() => cb(res));
      return { on: () => undefined, end() {}, destroy() {} };
    }) as never);
    try {
      expect(await pageReader.read("https://www.elitesports.example/")).toBeNull();
      expect(seen).toEqual(["https://www.elitesports.example/"]);
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      request.mockRestore();
    }
  });

  it("the connection's lookup answers in the shape Node asked for, public addresses only (SI23)", async () => {
    const answer = (opts: unknown, host = "www.elitesports.example") =>
      new Promise<unknown[]>((resolve) =>
        publicLookup(host, opts, (...args: unknown[]) => resolve(args)),
      );
    const resolves = vi.spyOn(pageNet, "lookup");
    try {
      resolves.mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
      // `all: true` answers an array, otherwise address and family
      expect(await answer({ all: true })).toEqual([
        null,
        [{ address: "93.184.216.34", family: 4 }],
      ]);
      expect(await answer({})).toEqual([null, "93.184.216.34", 4]);
      // a name that resolves inside is refused, IPv4 carried in IPv6 included, in either shape
      for (const address of ["127.0.0.1", "::ffff:7f00:1", "::1", "10.0.0.5"])
        for (const opts of [{ all: true }, {}]) {
          resolves.mockResolvedValue([{ address, family: address.includes(":") ? 6 : 4 }] as never);
          const [err] = await answer(opts);
          expect(err, `${address} ${JSON.stringify(opts)}`).toBeInstanceOf(Error);
        }
      // one private address among public ones refuses the name (no rebinding to the inside)
      resolves.mockResolvedValue([
        { address: "93.184.216.34", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ] as never);
      expect((await answer({ all: true }))[0]).toBeInstanceOf(Error);
      // a failed lookup is passed on
      resolves.mockRejectedValue(new Error("ENOTFOUND"));
      expect((await answer({}))[0]).toBeInstanceOf(Error);
    } finally {
      resolves.mockRestore();
    }
  });
});

describe("tenant isolation", () => {
  it("B never reads, changes or uses A's keys; A's key on B's host is not found", async () => {
    const k = await create(A, "Main website", ["www.elitesports.example"]);
    expect((await marketing.listWidgetKeys(as(B.owner))).keys.map((x) => x.id)).not.toContain(k.id);
    for (const call of [
      () =>
        marketing.changeWidgetKeySites(
          { idempotencyKey: idem(), id: k.id, add: "x.example" },
          as(B.owner),
        ),
      () =>
        marketing.rotateWidgetKey({ idempotencyKey: idem(), id: k.id, grace: false }, as(B.owner)),
      () => marketing.revokeWidgetKey({ idempotencyKey: idem(), id: k.id }, as(fresh(B.owner))),
      () =>
        marketing.dismissWidgetHost(
          { idempotencyKey: idem(), id: k.id, host: "x.example" },
          as(B.owner),
        ),
    ])
      expect(await code(call())).toBe("not_found");
    expect(await access(A.host, k.key)).toBeTruthy();
    // The same not_found for another academy's host, an unknown host, a made-up or malformed key.
    for (const [host, key] of [
      [B.host, k.key],
      ["nobody.sites.academorix.test", k.key],
      [A.host, `pk_live_ae1_${"Z".repeat(32)}`],
      [A.host, "pk_live_short"],
      ["", k.key],
    ] as const)
      expect(await code(access(host, key)), `${host} ${key}`).toBe("not_found");
    await revokeAll(A);
  });

  it("RLS is fail-closed: a query outside withTenant sees no keys and no counts", async () => {
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(
        `SELECT (SELECT count(*) FROM site_widget_keys) + (SELECT count(*) FROM site_widget_counts) AS n`,
      ),
    );
    expect(Number(rows[0]!.n)).toBe(0);
  });
});

describe("a stranger across the academy's keys (F8)", () => {
  it("counts at most 200 distinct unlisted origins a day for the whole academy, whatever the key", async () => {
    const w = await world("wka");
    const k = await create(w, "Main website", ["www.elitesports.example"]);
    const orm = await getOrm();
    // Other keys of the academy have filled the day's room: 200 (key, origin) rows already.
    await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_widget_counts (tenant_id, day, key_id, origin, widget, listed, event, n)
         SELECT ?::uuid, current_date, 'key-' || (g % 4), 'https://pre' || g || '.junk.example',
                'trial', false, 'view', 1
           FROM generate_series(1, ?) AS g`,
        [tid(em), UNLISTED_ORIGINS_PER_DAY_ACADEMY],
      ),
    );
    await countWidgetEvent({
      host: w.host,
      key: k.key,
      widget: "trial",
      parent: "https://fresh.junk.example",
      event: "view",
    });
    const rows = await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.execute<{ origin: string }[]>(
        `SELECT origin FROM site_widget_counts WHERE tenant_id = ?::uuid AND key_id = ?`,
        [tid(em), k.id],
      ),
    );
    expect(rows.map((r) => r.origin)).toEqual([OTHER_ORIGIN]);
    await revokeAll(w);
  });
});

describe("a wildcard site cannot grow the table (F8)", () => {
  it("counts at most 50 distinct origins a day under a wildcard site for a key, folds the rest into one listed bucket, and never folds a site named exactly", async () => {
    const w = await world("wkc");
    const k = await create(w, "Camps", ["https://*.camps.example", "www.elitesports.example"]);
    const view = (parent: string) =>
      countWidgetEvent({ host: w.host, key: k.key, widget: "trial", parent, event: "view" });
    for (let i = 0; i < UNLISTED_ORIGINS_PER_DAY + 7; i++)
      await view(`https://r${i}.camps.example`);
    // An origin already counted today keeps its own row; a site named exactly is counted by name.
    await view("https://r0.camps.example");
    await view("https://www.elitesports.example");
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ origin: string; listed: boolean; n: number }[]>(
        `SELECT origin, listed, sum(n)::int AS n FROM site_widget_counts
          WHERE tenant_id = ?::uuid AND key_id = ? GROUP BY origin, listed`,
        [tid(em), k.id],
      ),
    );
    expect(rows.every((r) => r.listed)).toBe(true);
    const wild = rows.filter((r) => r.origin.endsWith(".camps.example"));
    expect(wild.length).toBe(UNLISTED_ORIGINS_PER_DAY);
    expect(rows.find((r) => r.origin === OTHER_ORIGIN)?.n).toBe(7);
    expect(rows.find((r) => r.origin === "https://r0.camps.example")?.n).toBe(2);
    expect(rows.find((r) => r.origin === "https://www.elitesports.example")?.n).toBe(1);
    expect(rows.length).toBe(UNLISTED_ORIGINS_PER_DAY + 2);
    await revokeAll(w);
  });

  it("counts at most 200 distinct wildcard origins a day for the whole academy, whatever the key", async () => {
    const w = await world("wkd");
    const k = await create(w, "Camps", ["https://*.camps.example"]);
    const orm = await getOrm();
    await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_widget_counts (tenant_id, day, key_id, origin, widget, listed, event, n)
         SELECT ?::uuid, current_date, 'key-' || (g % 4), 'https://pre' || g || '.camps.example',
                'trial', true, 'view', 1
           FROM generate_series(1, ?) AS g`,
        [tid(em), UNLISTED_ORIGINS_PER_DAY_ACADEMY],
      ),
    );
    await countWidgetEvent({
      host: w.host,
      key: k.key,
      widget: "trial",
      parent: "https://fresh.camps.example",
      event: "view",
    });
    const rows = await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.execute<{ origin: string; listed: boolean }[]>(
        `SELECT origin, listed FROM site_widget_counts WHERE tenant_id = ?::uuid AND key_id = ?`,
        [tid(em), k.id],
      ),
    );
    expect(rows).toEqual([{ origin: OTHER_ORIGIN, listed: true }]);
    await revokeAll(w);
  });
});

describe("the public counter counts only known widgets (SI24)", () => {
  it("ignores a widget name that is not one of the eight, and counts a real one", async () => {
    const w = await world("wkw");
    const k = await create(w, "Main website", ["www.elitesports.example"]);
    const view = (widget: string) =>
      countWidgetEvent({
        host: w.host,
        key: k.key,
        widget,
        parent: "https://www.elitesports.example",
        event: "view",
      });
    await view("zzzzzzzzzzzzzzzzzzzzzzzz");
    await view("made-up");
    await view("trial");
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ widget: string }[]>(
        `SELECT widget FROM site_widget_counts WHERE tenant_id = ?::uuid AND key_id = ?`,
        [tid(em), k.id],
      ),
    );
    expect(rows.map((r) => r.widget)).toEqual(["trial"]);
    await revokeAll(w);
  });
});

describe("the public counter takes only the sites Worker's calls (ACA-2451)", () => {
  const TOKEN = "fake-sites-worker-token-for-the-test";
  const SITE = "https://www.elitesports.example";

  it("without the bearer it is not_found and counts nothing; with it the render is counted", async () => {
    const w = await world("wks");
    const k = await create(w, "Main website", ["www.elitesports.example"]);
    const counted = async () =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
        const [r] = await em.execute<{ n: number }[]>(
          `SELECT coalesce(sum(n), 0)::int AS n FROM site_widget_counts
            WHERE tenant_id = ?::uuid AND key_id = ?`,
          [tid(em), k.id],
        );
        if (!r) throw new Error("the count query returned no row");
        return r.n;
      });
    const seen = (workerToken?: string) =>
      marketing.widgetSeen({
        workerToken,
        host: w.host,
        key: k.key,
        widget: "trial",
        parent: SITE,
      });
    setSitesWorkerTokenForTests(TOKEN);
    try {
      expect(await code(seen())).toBe("not_found");
      expect(await code(seen("not-the-token"))).toBe("not_found");
      expect(await counted()).toBe(0);
      expect(await seen(TOKEN)).toEqual({ ok: true });
      expect(await counted()).toBe(1);
    } finally {
      setSitesWorkerTokenForTests(null);
    }
    await revokeAll(w);
  });

  it("an oversized count is refused and counts nothing", async () => {
    const w = await world("wkz");
    const k = await create(w, "Main website", ["www.elitesports.example"]);
    expect(
      await code(
        marketing.widgetSeen({
          host: w.host,
          key: k.key,
          widget: "trial",
          parent: `${SITE}/${"x".repeat(SITE_SEEN_BODY_LIMIT)}`,
        }),
      ),
    ).toBe("invalid_argument");
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM site_widget_counts WHERE tenant_id = ?::uuid AND key_id = ?`,
        [tid(em), k.id],
      ),
    );
    expect(rows[0]?.n).toBe(0);
    await revokeAll(w);
  });
});

/*
 * ACA-925 (SITE-T02): the origin caps held by the table itself, migration
 * site_widget_counts_cap. Threat model for a public, unauthenticated counter that writes through a
 * trigger, a CHECK and an advisory lock:
 *   1. check flooding: the counter is rate limited per key, and what passes leaves a bounded
 *      number of rows per academy and day (50 origins a key, 200 an academy, then "other");
 *   2. lock contention: a new origin waits at most the function's lock_timeout and is then
 *      folded, never failed; a counted origin and a full day take no lock at all; one lock key
 *      per academy and day, so academies never wait for each other;
 *   3. past the caps a new origin is stored as "other", by the table and not only by the code,
 *      and the origin string itself is stored nowhere.
 * Plus the purge: no row for a future day or a day the 400-day sweep already deleted, and a
 * counted row's key columns cannot be renamed past the cap or out of the sweep's reach.
 */
describe("the table holds the origin caps itself (ACA-925, migration site_widget_counts_cap)", () => {
  const TOKEN = "fake-sites-worker-token-for-the-test";
  /** SEEN_KEY in site-widget-keys.ts: widget-seen calls a key admits a minute from one address. */
  const SEEN_KEY_PER_MINUTE = 240;

  const countsOf = async (w: World, keyId: string) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ origin: string; listed: boolean; n: number }[]>(
        `SELECT origin, listed, sum(n)::int AS n FROM site_widget_counts
          WHERE tenant_id = ?::uuid AND key_id = ? GROUP BY origin, listed`,
        [tid(em), keyId],
      ),
    );

  /** A write straight to the table, as service code that skipped countWidgetEvent would make it. */
  const insertRow = async (
    w: World,
    keyId: string,
    origin: string,
    listed: boolean,
    dayOffset = 0,
  ) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_widget_counts (tenant_id, day, key_id, origin, widget, listed, event, n)
         VALUES (?::uuid, current_date + ?::int, ?, ?, 'trial', ?, 'view', 1)
         ON CONFLICT (tenant_id, day, key_id, origin, widget, listed, event)
         DO UPDATE SET n = site_widget_counts.n + 1`,
        [tid(em), dayOffset, keyId, origin, listed],
      ),
    );

  /** Every distinct origin string an academy holds for a day (all keys, both flags). */
  const originsOf = async (w: World) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) =>
      (
        await em.execute<{ origin: string }[]>(
          `SELECT DISTINCT origin FROM site_widget_counts
            WHERE tenant_id = ?::uuid AND day = current_date`,
          [tid(em)],
        )
      ).map((r) => r.origin),
    );

  it("new origins arriving at once never pass 50 for a key: the read-then-insert race is closed", async () => {
    const w = await world("wke");
    const k = await create(w, "Main website", ["www.elitesports.example"]);
    const sent = Array.from(
      { length: UNLISTED_ORIGINS_PER_DAY + 10 },
      (_, i) => `https://race${i}.junk.example`,
    );
    // Every call reads the day's count before any of them inserts; the trigger decides under its lock.
    await Promise.all(
      sent.map((parent) =>
        countWidgetEvent({ host: w.host, key: k.key, widget: "trial", parent, event: "view" }),
      ),
    );
    const rows = await countsOf(w, k.id);
    // Never past 50 named origins. Exactly 50 unless the machine is so slow that a waiter hits
    // the lock_timeout, which folds it into "other" too: the bound only ever tightens.
    const named = rows.filter((r) => r.origin !== OTHER_ORIGIN).length;
    expect(named).toBeLessThanOrEqual(UNLISTED_ORIGINS_PER_DAY);
    expect(rows.find((r) => r.origin === OTHER_ORIGIN)?.n).toBe(sent.length - named);
    expect(rows.reduce((sum, r) => sum + r.n, 0)).toBe(sent.length);
    // The folded origins are stored nowhere: every string held is one of those counted by name.
    const held = (await originsOf(w)).filter((o) => o !== OTHER_ORIGIN);
    expect(held.length).toBe(named);
    expect(held.every((o) => sent.includes(o))).toBe(true);
    await revokeAll(w);
  });

  it("a write that skips the code is folded the same way; a site named exactly is never folded; a path is refused", async () => {
    const w = await world("wkf");
    const k = await create(w, "Main website", ["www.elitesports.example"]);
    for (let i = 0; i < UNLISTED_ORIGINS_PER_DAY + 3; i++)
      await insertRow(w, k.id, `https://direct${i}.junk.example`, false);
    await insertRow(w, k.id, "https://direct0.junk.example", false);
    await insertRow(w, k.id, "https://www.elitesports.example", true);
    const rows = await countsOf(w, k.id);
    const unlisted = rows.filter((r) => !r.listed);
    expect(unlisted.length).toBe(UNLISTED_ORIGINS_PER_DAY + 1);
    expect(unlisted.find((r) => r.origin === OTHER_ORIGIN)?.n).toBe(3);
    expect(unlisted.find((r) => r.origin === "https://direct0.junk.example")?.n).toBe(2);
    expect(rows.find((r) => r.listed)).toEqual({
      origin: "https://www.elitesports.example",
      listed: true,
      n: 1,
    });
    // The three past the cap left no trace of their own.
    const held = await originsOf(w);
    for (let i = UNLISTED_ORIGINS_PER_DAY; i < UNLISTED_ORIGINS_PER_DAY + 3; i++)
      expect(held).not.toContain(`https://direct${i}.junk.example`);
    // The shape is checked on a key with room (a full key would fold any new origin to "other").
    for (const bad of [
      "https://x.junk.example/a/path",
      "javascript:alert(1)",
      "https://a b.junk.example",
    ])
      expect(await code(insertRow(w, "key-shape", bad, false)), bad).not.toBe("ok");
    await revokeAll(w);
  });

  it("the academy holds at most 200 origins a day across its keys, in one statement too; another academy is not touched", async () => {
    const w = await world("wkg");
    const other = await world("wkh");
    const orm = await getOrm();
    // 205 new origins over five keys in ONE statement (41 a key, under the key cap): the table
    // stops at the academy's 200 and folds the last five (one "other" row for each key).
    await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_widget_counts (tenant_id, day, key_id, origin, widget, listed, event, n)
         SELECT ?::uuid, current_date, 'key-' || (g % 5), 'https://bulk' || g || '.junk.example',
                'trial', false, 'view', 1
           FROM generate_series(1, ?) AS g`,
        [tid(em), UNLISTED_ORIGINS_PER_DAY_ACADEMY + 5],
      ),
    );
    await insertRow(w, "key-9", "https://late.junk.example", false);
    const [totals] = await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.execute<{ origins: number; folded: number; n: number }[]>(
        `SELECT count(DISTINCT (key_id, origin)) FILTER (WHERE origin <> 'other')::int AS origins,
                coalesce(sum(n) FILTER (WHERE origin = 'other'), 0)::int AS folded,
                sum(n)::int AS n
           FROM site_widget_counts WHERE tenant_id = ?::uuid AND day = current_date`,
        [tid(em)],
      ),
    );
    expect(totals).toEqual({
      origins: UNLISTED_ORIGINS_PER_DAY_ACADEMY,
      folded: 6,
      n: UNLISTED_ORIGINS_PER_DAY_ACADEMY + 6,
    });
    expect(await originsOf(w)).not.toContain("https://late.junk.example");
    // The other academy's day is its own: same key name, same origin, counted by name.
    await insertRow(other, "key-9", "https://late.junk.example", false);
    expect(await originsOf(other)).toEqual(["https://late.junk.example"]);
  });

  it("a flood through the public counter is rate limited per key, and what passes keeps 50 origins of the key", async () => {
    const w = await world("wki");
    const k = await create(w, "Main website", ["www.elitesports.example"]);
    let admitted = 0;
    let refused = "";
    setSitesWorkerTokenForTests(TOKEN);
    try {
      // A fixed window admits up to twice its allowance across a boundary, never more.
      for (let i = 0; i <= 2 * SEEN_KEY_PER_MINUTE && refused === ""; i++) {
        const r = await code(
          marketing.widgetSeen({
            workerToken: TOKEN,
            host: w.host,
            key: k.key,
            widget: "trial",
            parent: `https://flood${i}.junk.example`,
          }),
        );
        if (r === "ok") admitted++;
        else refused = r;
      }
    } finally {
      setSitesWorkerTokenForTests(null);
    }
    expect(refused).toBe("resource_exhausted");
    expect(admitted).toBeGreaterThanOrEqual(SEEN_KEY_PER_MINUTE);
    expect(admitted).toBeLessThanOrEqual(2 * SEEN_KEY_PER_MINUTE);
    const rows = await countsOf(w, k.id);
    expect(rows.filter((r) => r.origin !== OTHER_ORIGIN).length).toBe(UNLISTED_ORIGINS_PER_DAY);
    expect(rows.find((r) => r.origin === OTHER_ORIGIN)?.n).toBe(
      admitted - UNLISTED_ORIGINS_PER_DAY,
    );
    expect(rows.reduce((sum, r) => sum + r.n, 0)).toBe(admitted);
    await revokeAll(w);
  }, 180_000);

  it("a new origin waits at most the lock_timeout for the academy's lock, then is folded; a counted origin never waits", async () => {
    const w = await world("wkj");
    const k = await create(w, "Main website", ["www.elitesports.example"]);
    const view = (parent: string) =>
      countWidgetEvent({ host: w.host, key: k.key, widget: "trial", parent, event: "view" });
    await view("https://known.junk.example");
    const orm = await getOrm();
    let held: () => void = () => undefined;
    const lockHeld = new Promise<void>((resolve) => {
      held = () => resolve();
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = () => resolve();
    });
    // Another transaction holds the academy's lock for today (as a slow writer would).
    const holder = withTenant(orm, { tenantID: w.tenantId }, async (em) => {
      await em.execute(
        `SELECT pg_advisory_xact_lock(hashtextextended(
           'site_widget_counts:' || ?::uuid::text || ':' || to_char(current_date, 'YYYY-MM-DD'), 0))`,
        [tid(em)],
      );
      held();
      await gate;
    });
    await lockHeld;
    // A safety net only: if the wait were unbounded, the holder lets go after 10 s and the
    // assertions below fail instead of the test hanging.
    const safety = setTimeout(release, 10_000);
    const started = Date.now();
    await view("https://blocked.junk.example");
    await view("https://known.junk.example");
    const waited = Date.now() - started;
    clearTimeout(safety);
    release();
    await holder;
    expect(waited).toBeLessThan(5_000);
    const rows = await countsOf(w, k.id);
    expect(rows.find((r) => r.origin === OTHER_ORIGIN)?.n).toBe(1);
    expect(rows.find((r) => r.origin === "https://known.junk.example")?.n).toBe(2);
    expect(await originsOf(w)).not.toContain("https://blocked.junk.example");
    // The bound is the function's own setting, not the caller's.
    const [fn] = await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.execute<{ config: string[] | null }[]>(
        `SELECT proconfig AS config FROM pg_proc WHERE proname = 'site_widget_counts_cap'`,
      ),
    );
    expect(fn?.config ?? []).toContain("lock_timeout=1s");
    await revokeAll(w);
  }, 60_000);

  it("only a new origin below the cap takes the lock: a counted origin and a full day take none", async () => {
    const w = await world("wkk");
    const orm = await getOrm();
    /** Insert in a transaction and say whether it now holds an advisory lock. */
    const locksAfter = (keyId: string, origin: string) =>
      withTenant(orm, { tenantID: w.tenantId }, async (em) => {
        await em.execute(
          `INSERT INTO site_widget_counts (tenant_id, day, key_id, origin, widget, listed, event, n)
           VALUES (?::uuid, current_date, ?, ?, 'trial', false, 'view', 1)
           ON CONFLICT (tenant_id, day, key_id, origin, widget, listed, event)
           DO UPDATE SET n = site_widget_counts.n + 1`,
          [tid(em), keyId, origin],
        );
        const [r] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM pg_locks
            WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted`,
        );
        return r?.n ?? 0;
      });
    expect(await locksAfter("key-1", "https://first.junk.example")).toBe(1);
    expect(await locksAfter("key-1", "https://first.junk.example")).toBe(0);
    for (let i = 1; i < UNLISTED_ORIGINS_PER_DAY; i++)
      await insertRow(w, "key-1", `https://fill${i}.junk.example`, false);
    // The key's day is full: a flood of new origins folds at once, without queueing on the lock.
    expect(await locksAfter("key-1", "https://past.junk.example")).toBe(0);
    expect(await originsOf(w)).not.toContain("https://past.junk.example");
  });

  it("refuses a row the 400-day purge could not reach; the sweep keeps the window and drops a deleted key's counts", async () => {
    const w = await world("wkl");
    const k = await create(w, "Main website", ["www.elitesports.example"]);
    const site = "https://www.elitesports.example";
    expect(await code(insertRow(w, k.id, site, true, 1))).not.toBe("ok");
    expect(await code(insertRow(w, k.id, site, true, 3650))).not.toBe("ok");
    expect(await code(insertRow(w, k.id, site, true, -401))).not.toBe("ok");
    expect(await code(insertRow(w, k.id, site, true, -400))).toBe("ok");
    expect(await code(insertRow(w, k.id, site, true, 0))).toBe("ok");
    const orm = await getOrm();
    const days = async () =>
      withTenant(orm, { tenantID: w.tenantId }, async (em) =>
        (
          await em.execute<{ age: number }[]>(
            `SELECT (current_date - day)::int AS age FROM site_widget_counts
              WHERE tenant_id = ?::uuid AND key_id = ? ORDER BY age`,
            [tid(em), k.id],
          )
        ).map((r) => r.age),
      );
    // A counted row cannot be renamed or moved out of the window afterwards; its count still moves.
    const update = (set: string) =>
      withTenant(orm, { tenantID: w.tenantId }, (em) =>
        em.execute(
          `UPDATE site_widget_counts SET ${set} WHERE tenant_id = ?::uuid AND key_id = ?`,
          [tid(em), k.id],
        ),
      );
    expect(await code(update(`origin = 'https://renamed.junk.example'`))).not.toBe("ok");
    expect(await code(update(`day = current_date + 30`))).not.toBe("ok");
    expect(await code(update(`listed = false`))).not.toBe("ok");
    expect(await code(update(`key_id = 'key-elsewhere'`))).not.toBe("ok");
    expect(await code(update(`n = n + 1`))).toBe("ok");
    await sweepWidgetKeys(w.tenantId);
    expect(await days()).toEqual([0, 400]);
    // A key stopped 90 days ago is deleted with every count it holds.
    await marketing.revokeWidgetKey({ idempotencyKey: idem(), id: k.id }, as(fresh(w.owner)));
    await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.execute(
        `UPDATE site_widget_keys SET revoked_at = now() - interval '91 days'
          WHERE tenant_id = ?::uuid AND id = ?`,
        [tid(em), k.id],
      ),
    );
    const swept = await sweepWidgetKeys(w.tenantId);
    expect(swept.counts).toBeGreaterThanOrEqual(2);
    expect(await days()).toEqual([]);
  });
});
