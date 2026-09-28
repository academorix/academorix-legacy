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
