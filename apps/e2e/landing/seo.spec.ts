import { expect, test } from "@playwright/test";

test.describe("SEO surface", () => {
  test("robots.txt allows the site, hides /api and names the sitemap", async ({ request }) => {
    const res = await request.get("/robots.txt");
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toMatch(/User-Agent: \*/i);
    expect(body).toMatch(/Disallow: \/api\//);
    expect(body).toMatch(/Sitemap: https?:\/\/\S+\/sitemap\.xml/);
  });

  test("sitemap.xml lists English and Arabic pages with hreflang alternates", async ({
    request,
  }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("xml");
    const xml = await res.text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
    expect(locs.length).toBeGreaterThan(10);
    expect(locs.some((l) => l.endsWith("/pricing"))).toBe(true);
    expect(locs.some((l) => /\/ar(\/|$)/.test(l))).toBe(true);
    expect(xml).toContain('hreflang="ar"');
  });

  for (const path of ["/", "/pricing", "/ar"]) {
    test(`JSON-LD is present and parses on ${path}`, async ({ page }) => {
      await page.goto(path);
      const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
      expect(blocks.length).toBeGreaterThan(0);
      const types = blocks.flatMap((b) => {
        const data = JSON.parse(b) as unknown;
        const nodes = Array.isArray(data)
          ? data
          : ((data as { "@graph"?: unknown[] })["@graph"] ?? [data]);
        return (nodes as { "@type"?: string | string[] }[]).flatMap((n) => n["@type"] ?? []);
      });
      expect(types.length).toBeGreaterThan(0);
      await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
    });
  }
});

test.describe("App link association files", () => {
  for (const path of ["/.well-known/apple-app-site-association", "/.well-known/assetlinks.json"]) {
    test(`${path} is JSON, 200, no redirect`, async ({ request }) => {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status()).toBe(200);
      expect(res.headers()["content-type"]).toContain("application/json");
      expect(await res.json()).toBeTruthy();
    });
  }

  test("AASA covers share, magic-link and join paths", async ({ request }) => {
    const body = (await (await request.get("/.well-known/apple-app-site-association")).json()) as {
      applinks: { details: { components: { "/": string }[] }[] };
    };
    const paths = body.applinks.details[0]!.components.map((c) => c["/"]);
    expect(paths).toEqual(expect.arrayContaining(["/s/*", "/auth/magic*", "/join/*"]));
  });

  test("assetlinks names the Android app with handle_all_urls and get_login_creds", async ({
    request,
  }) => {
    const [stmt] = (await (await request.get("/.well-known/assetlinks.json")).json()) as {
      relation: string[];
      target: { package_name: string; sha256_cert_fingerprints: string[] };
    }[];
    expect(stmt!.relation).toEqual([
      "delegate_permission/common.handle_all_urls",
      "delegate_permission/common.get_login_creds",
    ]);
    expect(stmt!.target.package_name).toBe("app.academorix.mobile");
    expect(stmt!.target.sha256_cert_fingerprints[0]).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  });
});
