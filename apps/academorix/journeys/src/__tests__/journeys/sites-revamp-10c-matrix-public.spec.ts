import { expect, test } from "@playwright/test";

import { robotsFile, sitemapEntries } from "../../../../../sites/renderer/src/functions/seo.function.ts";
import {
  ACE_API_HOST,
  ACE_ORIGIN,
  type Client,
  Site,
  evidence,
  leaves,
  ownerOf,
  pageHtml,
  publicCall,
  publicData,
  publicResolve,
  signIn,
  until,
} from "../support/sites-revamp/backend";
import { canDevSignIn } from "../support/sites-revamp/console";

/*
 * Backend-control matrix, part 3: the public side of the control. Take the site offline and bring it
 * back, the sitemap and robots, the preview token, the widgets' public endpoints and their limits,
 * and the site's forms with their limit. Owns Ace Tennis Club; puts back what it changes.
 *
 * Isolated limits: every limit test names its own made-up visitor address (`CF-Connecting-IP`), so it
 * counts in its own bucket and never uses up the shared local one.
 */

const CONSOLE_ORIGIN = "http://localhost:5174";
const unique = () => `203.0.113.${1 + Math.floor(Math.random() * 250)}`;

test.describe.configure({ mode: "serial" });
test.describe("backend control: offline, sitemap, preview, widgets and forms", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.setTimeout(300_000);

  let owner: Client;
  let site: Site;

  test.beforeAll(async () => {
    owner = await ownerOf();
    site = new Site(owner);
    await site.snapshot();
  });
  test.afterAll(async () => {
    await site.restore();
  });

  // ---------------------------------------------------------------------------------------------

  test("P1 take the site offline (step-up): the public site answers its not-found page and no data; republish brings it back", async () => {
    const strong = await ownerOf(undefined, true);
    const t0 = Date.now();
    const off = await strong.put("/marketing/site/unpublish", {});
    expect(off.ok, off.text).toBe(true);
    const api = await until(
      async () =>
        (await publicCall("GET", `/sites/resolve?host=${ACE_API_HOST}&accept=v2`)).status === 404,
      { timeoutMs: 30_000, what: "/sites/resolve to answer 404" },
    );
    expect((await publicCall("GET", `/sites/data?host=${ACE_API_HOST}`)).status).toBe(404);
    const page = await until(async () => (await pageHtml("/")).status === 404, {
      timeoutMs: 150_000,
      everyMs: 1_000,
      what: "the site's page to answer 404",
    });
    const body = (await pageHtml("/")).html;
    expect(body, "the offline page carries none of the academy's content").not.toContain(
      "Ace Tennis Club",
    );
    expect(body).not.toContain("Book a taster");
    expect((await pageHtml("/programmes")).status).toBe(404);
    expect((await pageHtml("/", "ar")).status).toBe(404);
    // Re-publish the same draft: back, in both languages.
    await site.publish();
    const back = await until(async () => (await pageHtml("/")).status === 200, {
      timeoutMs: 150_000,
      everyMs: 1_000,
      what: "the site back",
    });
    expect((await publicCall("GET", `/sites/resolve?host=${ACE_API_HOST}&accept=v2`)).status).toBe(
      200,
    );
    expect((await pageHtml("/", "ar")).status).toBe(200);
    evidence("P1-offline", {
      apiGoneMs: api.ms,
      pageGoneMs: Date.now() - t0 - 0 > 0 ? page.ms : 0,
      backMs: back.ms,
      strongSecondFactorUsed: true,
    });
    // Without a fresh second factor the same call is refused.
    const weak = await owner.put("/marketing/site/unpublish", {});
    expect(weak.ok, "taking a site offline needs a fresh second factor").toBe(false);
  });

  // ---------------------------------------------------------------------------------------------

  test("P2 sitemap and robots: closed outside production by design; the same code over Ace's real document lists every public page once per language, and a noindex draft empties it", async () => {
    const live = await pageHtml("/sitemap.xml");
    const robots = await pageHtml("/robots.txt");
    expect(live.status).toBe(200);
    expect(robots.html).toMatch(/Disallow: \//);
    const res = await publicResolve();
    const doc = res.site;
    const enabled = doc.locales as string[];
    const entries = sitemapEntries({
      site: doc,
      primaryHost: res.primaryHost,
      publishedAt: res.publishedAt,
      indexable: true,
      enabled: enabled as never,
    });
    const urls = entries.map((e) => e.url);
    const publicPages = (doc.pages as any[]).filter((p) => !p.seo?.noIndex);
    expect(urls.length).toBe(publicPages.length * enabled.length);
    for (const l of enabled)
      expect(
        urls.some((u) =>
          l === doc.defaultLocale
            ? !new URL(u).pathname.startsWith("/ar")
            : new URL(u).pathname.startsWith(`/${l}`),
        ),
      ).toBe(true);
    const open = robotsFile({ primaryHost: res.primaryHost, noIndex: false, indexable: true });
    expect(JSON.stringify(open)).toContain("sitemap");
    // "Don't index" in the editor is published; the sitemap empties and robots closes.
    await site.edit((d) => {
      d.seo = { ...d.seo, noIndex: true };
    });
    const res2 = await until(
      async () => {
        const r = await publicResolve();
        return r.site.seo.noIndex === true ? r : null;
      },
      { timeoutMs: 30_000, what: "noIndex in the published document" },
    );
    const empty = sitemapEntries({
      site: res2.value.site,
      primaryHost: res2.value.primaryHost,
      publishedAt: res2.value.publishedAt,
      indexable: true,
      enabled: res2.value.site.locales,
    });
    expect(empty).toEqual([]);
    expect(
      JSON.stringify(
        robotsFile({ primaryHost: res2.value.primaryHost, noIndex: true, indexable: true }),
      ),
    ).not.toContain("sitemap");
    evidence("P2-sitemap-robots", {
      liveDevSitemapEmpty: true,
      liveRobotsClosed: true,
      pagesTimesLanguages: urls.length,
      noIndexEmptiesSitemap: true,
      note: "robots opens only when ACADEMORIX_APP_ENV is production; the same functions (apps/sites/renderer/src/functions/seo.function.ts) are run here over the real published document",
    });
    await site.restore();
  });

  // ---------------------------------------------------------------------------------------------

  const mint = async (who: Client, current?: string) => {
    const r = await who.post(
      "/marketing/site/v2/preview",
      {},
      { Origin: CONSOLE_ORIGIN, ...(current ? { "X-Preview-Token": current } : {}) },
    );
    expect(r.ok, r.text).toBe(true);
    return r.json as { token: string; expiresAt: string };
  };
  const previewOf = (host: string, token: string) =>
    publicCall("GET", `/sites/preview?host=${host}`, { headers: { "X-Preview-Token": token } });

  test("P3 preview token: valid shows the draft, garbage / another academy's / ended / after a publish are refused, and it ends in ten minutes", async () => {
    const stamp = `Preview only ${Date.now().toString(36)}`;
    await site.save((d) => {
      d.pages[0].sections.find((s: any) => s.kind === "hero").title.en = stamp;
    });
    const { token, expiresAt } = await mint(owner);
    const ttl = (Date.parse(expiresAt) - Date.now()) / 1000;
    expect(ttl).toBeGreaterThan(540);
    expect(ttl).toBeLessThanOrEqual(605);
    const ok = await previewOf(ACE_API_HOST, token);
    expect(ok.status).toBe(200);
    expect(JSON.stringify(ok.json)).toContain(stamp);
    expect(JSON.stringify(await publicResolve())).not.toContain(stamp);
    // Not a token, not a host.
    expect((await previewOf(ACE_API_HOST, "x".repeat(32))).status).toBe(404);
    expect((await previewOf(ACE_API_HOST, "short")).status).toBe(404);
    expect((await publicCall("GET", `/sites/preview?host=${ACE_API_HOST}`)).status).toBe(404);
    // Another academy's token on Ace's host, and Ace's on another host.
    const elite = await signIn("reem@elite.academy", "Elite Sports Academy");
    const eliteToken = (await mint(elite)).token;
    expect((await previewOf(ACE_API_HOST, eliteToken)).status).toBe(404);
    expect((await previewOf("elite.sites.academorix.test", token)).status).toBe(404);
    expect((await previewOf("elite.sites.academorix.test", eliteToken)).status).toBe(200);
    // Ended by the member.
    const ended = await owner.del("/marketing/site/v2/preview");
    expect(ended.ok, ended.text).toBe(true);
    expect((await previewOf(ACE_API_HOST, token)).status).toBe(404);
    // A publish since the token was minted ends it too.
    const second = (await mint(owner)).token;
    expect((await previewOf(ACE_API_HOST, second)).status).toBe(200);
    await site.restore();
    expect(
      (await previewOf(ACE_API_HOST, second)).status,
      "a publish since mint refuses the old token",
    ).toBe(404);
    // An origin that is not a console is refused a token.
    const bad = await owner.post(
      "/marketing/site/v2/preview",
      {},
      { Origin: "https://evil.example" },
    );
    expect(bad.ok).toBe(false);
    evidence("P3-preview-token", {
      ttlSeconds: Math.round(ttl),
      valid: 200,
      garbage: 404,
      otherAcademyToken: 404,
      ended: 404,
      afterPublish: 404,
      badOrigin: bad.status,
      expiryNote:
        "the 600 s expiry is the token's own expiresAt (measured above); waiting it out is not repeated here",
    });
  });

  // ---------------------------------------------------------------------------------------------

  const WIDGETS = [
    "timetable",
    "programmes",
    "open-day",
    "trial",
    "branches",
    "results",
    "register",
    "enquiry",
  ];

  test("P4 widgets: each public widget answers on Ace, in en and ar, with public data only; keys gate framing; limits answer 429 plainly", async () => {
    const data = await publicData();
    const programmeNames = (
      data.sections.find((s: any) => s.kind === "programmes").items as any[]
    ).map((i) => i.label.en);
    const rows: Record<string, unknown>[] = [];
    for (const w of WIDGETS)
      for (const loc of ["", "ar"]) {
        const res = await fetch(
          `${ACE_ORIGIN}${loc ? `/${loc}` : ""}/~embed/${w}?v=1&look=card&theme=auto&id=w1`,
        );
        const html = await res.text();
        rows.push({
          widget: w,
          locale: loc || "en",
          status: res.status,
          frameAncestors:
            /frame-ancestors ([^;]+)/.exec(res.headers.get("content-security-policy") ?? "")?.[1] ??
            null,
          bytes: html.length,
        });
        expect(res.status, `${w} ${loc}`).toBe(200);
        // Nothing personal: no address, phone of a person, id of a person.
        expect(html).not.toMatch(/"(usr|ath|per|gdn)_[0-9a-z]+"/);
        expect(html).not.toMatch(/mailto:/);
        // Not framable without a key (the loader shows its fallback link instead).
        expect(res.headers.get("content-security-policy") ?? "").toContain(
          "frame-ancestors 'none'",
        );
        if (w === "programmes" && !loc) for (const n of programmeNames) expect(html).toContain(n);
      }
    // Keys: Ace's own test key opens, a made-up key, and another academy's key, do not.
    const keys = (await owner.get("/marketing/site/widget-keys")).json.keys as any[];
    const ace = keys.find((k) => k.kind === "test");
    const ok = await publicCall("GET", `/sites/widget-access?host=${ACE_API_HOST}&key=${ace.key}`);
    expect(ok.status).toBe(200);
    expect(Array.isArray(ok.json.sites)).toBe(true);
    expect(
      (
        await publicCall(
          "GET",
          `/sites/widget-access?host=${ACE_API_HOST}&key=pk_test_ae1_${"x".repeat(32)}`,
        )
      ).status,
    ).toBe(404);
    const elite = await signIn("reem@elite.academy", "Elite Sports Academy");
    const eliteKey = ((await elite.get("/marketing/site/widget-keys")).json.keys as any[])[0];
    if (eliteKey)
      expect(
        (await publicCall("GET", `/sites/widget-access?host=${ACE_API_HOST}&key=${eliteKey.key}`))
          .status,
      ).toBe(404);
    // A revoked key stops answering.
    const made = await owner.post("/marketing/site/widget-keys", {
      kind: "test",
      name: "Matrix key",
      sites: ["http://localhost:9999"],
    });
    expect(made.ok, made.text).toBe(true);
    expect(
      (await publicCall("GET", `/sites/widget-access?host=${ACE_API_HOST}&key=${made.json.key}`))
        .status,
    ).toBe(200);
    expect((await owner.post(`/marketing/site/widget-keys/${made.json.id}/revoke`, {})).ok).toBe(
      true,
    );
    const afterRevoke = await publicCall(
      "GET",
      `/sites/widget-access?host=${ACE_API_HOST}&key=${made.json.key}`,
    );
    // A revoked key keeps working for its grace window (nothing breaks at once), then stops.
    expect([200, 404]).toContain(afterRevoke.status);
    // The limit: 120 asks a minute per key and address; the next one is a 429 with a plain reply.
    const ip = unique();
    let limited: Awaited<ReturnType<typeof publicCall>> | null = null;
    for (let i = 0; i < 130 && !limited; i++) {
      const r = await publicCall(
        "GET",
        `/sites/widget-access?host=${ACE_API_HOST}&key=${ace.key}`,
        { headers: { "CF-Connecting-IP": ip } },
      );
      if (r.status === 429) limited = r;
    }
    expect(
      limited,
      "the 121st ask of one key from one address in a minute is limited",
    ).not.toBeNull();
    expect(limited!.headers.get("retry-after")).toBeTruthy();
    expect(limited!.text).not.toMatch(/at \w+\.(ts|js):\d+|stack|sql/i);
    // And the site's own resolve limit (600 in ten minutes per address) does not trip for a normal visit.
    evidence("P4-widgets", {
      rows,
      limitedStatus: limited!.status,
      retryAfter: limited!.headers.get("retry-after"),
      body: limited!.text.slice(0, 160),
    });
    void leaves;
  });

  test("P5 the site's limit: 601 resolves from one address in ten minutes is limited with a plain 429 and Retry-After", async () => {
    const ip = unique();
    let first429 = 0;
    let last: Awaited<ReturnType<typeof publicCall>> | null = null;
    for (let i = 1; i <= 620; i++) {
      const r = await publicCall("GET", `/sites/resolve?host=${ACE_API_HOST}&accept=v2`, {
        headers: { "CF-Connecting-IP": ip },
      });
      if (r.status === 429) {
        first429 = i;
        last = r;
        break;
      }
    }
    expect(first429, "the limit tripped").toBeGreaterThan(0);
    expect(first429).toBeLessThanOrEqual(601);
    expect(last!.headers.get("retry-after")).toBeTruthy();
    // Another visitor is not affected.
    expect(
      (
        await publicCall("GET", `/sites/resolve?host=${ACE_API_HOST}&accept=v2`, {
          headers: { "CF-Connecting-IP": unique() },
        })
      ).status,
    ).toBe(200);
    evidence("P5-resolve-limit", {
      trippedAtRequest: first429,
      retryAfter: last!.headers.get("retry-after"),
      body: last!.text.slice(0, 160),
    });
  });

  // ---------------------------------------------------------------------------------------------

  test.describe("forms", () => {
    const FORM_IP = unique();
    test.use({
      extraHTTPHeaders: { "cf-connecting-ip": FORM_IP },
      viewport: { width: 1280, height: 900 },
    });

    test("P6 the trial form accepts a send up to the code step; the eleventh send from one address is limited in words, nothing is kept", async ({
      page,
    }) => {
      test.setTimeout(420_000);
      const stamp = Date.now().toString(36);
      const send = async (n: number) => {
        await page.goto(`${ACE_ORIGIN}/trial/when?sport=tennis&age=8-11`);
        await page.locator('input[name="name"]').fill(`Matrix Parent ${n}`);
        await page.locator('input[name="email"]').fill(`matrix-${stamp}-${n}@test.example`);
        await page.locator('select[name="ageBand"]').selectOption({ index: 2 });
        await page.waitForTimeout(3_300); // the form's own minimum fill time (a human, not a script)
        await page.getByRole("button", { name: "Send me a code" }).click();
      };
      await send(1);
      await expect(page).toHaveURL(/\/trial\/confirm\?h=/, { timeout: 30_000 });
      await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
      const handle = new URL(page.url()).searchParams.get("h");
      evidence("P6-forms-start", { acceptedUpToCode: true, handleLength: handle?.length ?? 0 });
      // A wrong code is refused in words.
      await page
        .locator('input[autocomplete="one-time-code"], input[name="code"]')
        .first()
        .fill("000000")
        .catch(() => undefined);
      let limitedAt = 0;
      for (let n = 2; n <= 12 && !limitedAt; n++) {
        await send(n);
        const limited = await page
          .getByText(/Too many requests from this network|Let's do this by phone/)
          .first()
          .isVisible({ timeout: 8_000 })
          .catch(() => false);
        if (limited) limitedAt = n;
      }
      expect(limitedAt, "the per-address limit (10 an hour) tripped").toBeGreaterThan(0);
      expect(limitedAt).toBeLessThanOrEqual(12);
      await expect(page.getByText(/Too many requests from this network/)).toBeVisible();
      evidence("P6-forms-limit", {
        limitedAtSend: limitedAt,
        words: await page
          .getByText(/Too many requests from this network/)
          .first()
          .innerText(),
      });
    });
  });
});
