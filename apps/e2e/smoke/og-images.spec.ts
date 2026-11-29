import { expect, test, type APIRequestContext } from "@playwright/test";

import { smokeEnv } from "./support/env";

/*
 * Link previews (ACA-2093). A pasted link shows a blank file icon when its page has no `og:image`,
 * or one X, WhatsApp and Slack cannot fetch: they run no script and ignore a relative address. So
 * for every public app this reads the served HTML (no browser, like a scraper), and checks that
 * `og:image` and `twitter:image` are absolute, `twitter:card` is `summary_large_image`, the card
 * has its size, and the image answers 200 as `image/png`.
 *
 * Console, landing, and (when `SMOKE_DOCS_URL` / `SMOKE_SITES_URL` are set; otherwise their tests
 * skip and say so) the help centre and a published academy site are checked. Read-only; no sign-in.
 * Two strengths: the console's and the help centre's cards are ours, so they must be the full
 * 1200 x 630 PNG card ("card"); the landing and an academy site may legitimately show an academy's
 * own picture or logo, so they need an absolute address that answers 200 as an image ("image").
 */

const trimSlash = (s: string): string => s.replace(/\/+$/, "");
const DOCS = trimSlash(process.env.SMOKE_DOCS_URL ?? "");
const SITES = trimSlash(process.env.SMOKE_SITES_URL ?? "");

/** Every `<meta>` of the page as { property | name → content }, whatever the attribute order. */
function metaTags(html: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attr = (name: string) =>
      new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag[0]);
    const key = attr("property") ?? attr("name");
    const content = attr("content");
    if (key && content && !out.has((key[1] ?? key[2])!))
      out.set((key[1] ?? key[2])!, (content[1] ?? content[2])!.replaceAll("&amp;", "&"));
  }
  return out;
}

async function expectShareCard(
  request: APIRequestContext,
  pageUrl: string,
  strength: "card" | "image" = "card",
): Promise<void> {
  const page = await request.get(pageUrl);
  expect(page.status(), `${pageUrl} answers 200`).toBe(200);
  const meta = metaTags(await page.text());

  const image = meta.get("og:image");
  expect(image, `${pageUrl} has an og:image`).toBeTruthy();
  expect(image, "og:image is an absolute https address").toMatch(/^https:\/\/[^/]+\//);
  if (strength === "card") {
    expect(meta.get("twitter:image"), "twitter:image is absolute too").toMatch(
      /^https:\/\/[^/]+\//,
    );
    expect(meta.get("twitter:card"), "the large card").toBe("summary_large_image");
    expect(meta.get("og:image:width"), "the card's width").toBe("1200");
    expect(meta.get("og:image:height"), "the card's height").toBe("630");
    expect(meta.get("og:image:alt"), "the card's alt text").toBeTruthy();
  }

  const card = await request.get(image!);
  expect(card.status(), `${image} answers 200`).toBe(200);
  expect(card.headers()["content-type"], `${image} is an image`).toMatch(
    strength === "card" ? /^image\/png\b/ : /^image\//,
  );
}

test.describe("link previews", () => {
  test("console sign-in has an absolute share card", async ({ request }) => {
    await expectShareCard(request, `${smokeEnv().SMOKE_CONSOLE_URL}/sign-in`);
  });

  test("console dashboard route has an absolute share card", async ({ request }) => {
    await expectShareCard(request, `${smokeEnv().SMOKE_CONSOLE_URL}/`);
  });

  test("landing has an absolute share card", async ({ request }) => {
    await expectShareCard(request, `${smokeEnv().SMOKE_WEB_URL}/en`, "image");
  });

  for (const lang of ["en", "ar", "ru"])
    test(`help centre /${lang} has an absolute share card`, async ({ request }) => {
      test.skip(!DOCS, "SMOKE_DOCS_URL is not set");
      await expectShareCard(request, `${DOCS}/${lang}`);
    });

  test("an academy site page has an absolute share card", async ({ request }) => {
    test.skip(!SITES, "SMOKE_SITES_URL is not set");
    await expectShareCard(request, SITES, "image");
  });
});
