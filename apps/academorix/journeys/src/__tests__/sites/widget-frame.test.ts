import type { ConsoleMessage, ElementHandle, Frame, Page } from "@playwright/test";

import { expect, FRAME_HEIGHT, KEY, test } from "./support/widget-site";

/*
 * Feature audit ST-9 / SI36: the Academy-sites widget frame, in a real browser (Chromium), embedded the
 * way a customer's own website embeds it. SI36 (HIGH-RISK-VERDICTS "The last five"): "The widget frame's
 * sandbox lacks `allow-forms`, so the register and question widgets cannot be sent from an academy's own
 * website. Add it, rebuild, new hashes, and one real-browser check that a form submits inside the frame."
 *
 * The REAL loader (latest 1.x and the pinned file with its integrity hash) and the REAL frame.js run here;
 * the frame's document is the stand-in described in support/widget-site.ts. The loader keeps its widget in
 * a CLOSED shadow root, so the page's own locators cannot see the frame: the spec reaches the frame through
 * `page.frames()` and `frame.frameElement()`, and the child link (light DOM) through its role.
 *
 * Run (no backend, no webServer): E2E_ONLY=sites pnpm --filter @academorix/journeys exec playwright test --project=sites
 */

const SANDBOX = [
  "allow-forms",
  "allow-popups",
  "allow-popups-to-escape-sandbox",
  "allow-same-origin",
  "allow-scripts",
];
const LINK = "Ask us a question";

/** The widget's frame (not the spoof frame, not a control frame), once the loader has made it. */
async function widgetFrame(page: Page): Promise<Frame> {
  await expect
    .poll(() => page.frames().some((f) => f !== page.mainFrame() && f.url().includes("/~embed/")))
    .toBe(true);
  const frame = page.frames().find((f) => f !== page.mainFrame() && f.url().includes("/~embed/"));
  if (!frame) throw new Error("no widget frame");
  return frame;
}

/**
 * The frame is ready when frame.js has said so: the loader then shows the frame (it is `visibility:hidden`
 * while loading and when down) and hides the child link. Waiting on the frame's visibility makes the later
 * "link is hidden" check a real one (a hidden link is also out of the accessibility tree).
 */
async function ready(page: Page): Promise<{ frame: Frame; iframe: ElementHandle<HTMLElement> }> {
  const frame = await widgetFrame(page);
  const iframe = (await frame.frameElement()) as ElementHandle<HTMLElement>;
  await expect.poll(() => iframe.evaluate((el) => getComputedStyle(el).visibility)).toBe("visible");
  await expect(page.getByRole("link", { name: LINK })).toBeHidden();
  await expect(frame.getByRole("textbox", { name: "Your question" })).toBeVisible();
  return { frame, iframe };
}

const heightOf = (iframe: ElementHandle<HTMLElement>) => iframe.evaluate((el) => el.style.height);

function watchConsole(page: Page): ConsoleMessage[] {
  const seen: ConsoleMessage[] = [];
  page.on("console", (m) => seen.push(m));
  return seen;
}

for (const variant of ["latest", "pinned"] as const) {
  test.describe(`the widgets loader, ${variant} file`, () => {
    test("builds a titled, sandboxed frame on the academy's own site and opens it on an allowed website", async ({
      page,
      site,
    }) => {
      const loader = variant === "latest" ? "v1" : `v${site.versions.latest}`;
      await page.goto(site.page(site.hostPage({ loader })));

      // The child link is the fallback until the frame says it is ready, then it is hidden (ready()).
      const { frame, iframe } = await ready(page);

      // The loader made ONE widget frame, from the academy's site, nothing else.
      expect(page.frames().filter((f) => f !== page.mainFrame())).toHaveLength(1);
      expect(new URL(frame.url()).origin).toBe(site.frameOrigin);
      expect(new URL(frame.url()).pathname).toBe("/~embed/register");

      // SI36: the sandbox is exactly these five words (allow-forms in; no top navigation, modals,
      // downloads, pointer lock, orientation lock or presentation).
      const sandbox = (await iframe.getAttribute("sandbox")) ?? "";
      expect(sandbox.split(/\s+/).sort()).toEqual(SANDBOX);
      expect(await iframe.getAttribute("title")).toBe(LINK);
      expect(await iframe.getAttribute("referrerpolicy")).toBe("strict-origin");
      expect(await iframe.getAttribute("allow")).toBe(
        "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'",
      );

      // What the frame's address and request carried: the key, the id, the look; the page's origin only.
      const hit = site.hits.find((h) => h.path === "/~embed/register" && h.method === "GET");
      expect(hit).toBeDefined();
      expect(Object.fromEntries(hit!.query)).toEqual({
        v: "1",
        look: "card",
        theme: "auto",
        id: "w1",
        key: KEY,
      });
      expect(hit!.fetchDest).toBe("iframe");
      expect(hit!.referer).toBe(`${site.allowedOrigin}/`);

      // The answer is framable by the embedding page's one origin and nobody else.
      expect(hit!.csp).toContain(`frame-ancestors ${site.allowedOrigin}`);
      expect(hit!.csp).not.toContain("frame-ancestors 'none'");
      expect(hit!.xFrameOptions).toBeNull();
      await expect(frame.locator("html")).toHaveAttribute("data-parent-origin", site.allowedOrigin);
    });

    test("SI36: a form submits inside the frame (allow-forms), and the page around it stays put", async ({
      page,
      site,
    }) => {
      const loader = variant === "latest" ? "v1" : `v${site.versions.latest}`;
      const url = site.page(site.hostPage({ loader }));
      await page.goto(url);
      const { frame } = await ready(page);

      await frame
        .getByRole("textbox", { name: "Your question" })
        .fill("Do you run a trial on Sunday?");
      await frame.getByRole("button", { name: "Send question" }).click();

      // The browser sent the form: the frame site received it, from the frame itself.
      await expect(frame.getByRole("heading", { name: "Question sent" })).toBeVisible();
      const posts = site.hits.filter((h) => h.method === "POST");
      expect(posts).toHaveLength(1);
      expect(posts[0]!.path).toBe("/~embed/register");
      expect(posts[0]!.contentType).toContain("application/x-www-form-urlencoded");
      expect(new URLSearchParams(posts[0]!.body).get("question")).toBe(
        "Do you run a trial on Sunday?",
      );
      expect(posts[0]!.fetchSite).toBe("same-origin");
      expect(posts[0]!.fetchDest).toBe("iframe");

      // Only the frame moved: the customer's page did not navigate.
      expect(page.url()).toBe(url);
      await expect(page.getByRole("heading", { name: "Elite Sports Academy" })).toBeVisible();
    });
  });
}

test("SI36 control: the same frame without allow-forms cannot send its form (the check can fail)", async ({
  page,
  site,
}) => {
  const consoleMessages = watchConsole(page);
  await page.goto(site.page(site.hostPage()));
  const { iframe } = await ready(page);

  // A second frame of the same address, with the loader's own sandbox minus the one word.
  const real = (await iframe.getAttribute("sandbox")) ?? "";
  const src = ((await iframe.getAttribute("src")) ?? "").replace("id=w1", "id=w9");
  const without = real
    .split(/\s+/)
    .filter((t) => t !== "allow-forms")
    .join(" ");
  expect(without.split(/\s+/)).not.toContain("allow-forms");
  await page.evaluate(
    ([s, sb]) => {
      const f = document.createElement("iframe");
      f.id = "control";
      f.title = "control";
      f.setAttribute("sandbox", sb!);
      f.setAttribute("referrerpolicy", "strict-origin");
      f.src = s!;
      document.body.appendChild(f);
    },
    [src, without],
  );
  const control = page.frameLocator("#control");
  await expect(control.getByRole("textbox", { name: "Your question" })).toBeVisible();
  await control.getByRole("textbox", { name: "Your question" }).fill("blocked?");
  await control.getByRole("button", { name: "Send question" }).click();

  // Chromium says so in the console; nothing reaches the frame site.
  await expect
    .poll(() => consoleMessages.some((m) => /Blocked form submission/i.test(m.text())))
    .toBe(true);
  expect(site.hits.filter((h) => h.method === "POST")).toHaveLength(0);
  await expect(control.getByRole("heading", { name: "Question sent" })).toHaveCount(0);
});

test.describe("the loader's message contract (origin, source, shape)", () => {
  test("a message from the wrong origin, the wrong window or the wrong shape is ignored; a good one is applied", async ({
    page,
    site,
  }) => {
    const spoof = `<iframe src="${site.frameOrigin}/spoof" title="spoof"></iframe>`;
    await page.goto(site.page(site.hostPage({ extra: spoof })));
    const { frame, iframe } = await ready(page);

    // frame.js posted its real height; the loader applied it.
    await expect.poll(() => heightOf(iframe)).toBe(`${FRAME_HEIGHT}px`);

    // Record every change of the frame's height from here on (old value of each change).
    await iframe.evaluate((el) => {
      const log: string[] = [];
      (window as unknown as { __heights: string[] }).__heights = log;
      new MutationObserver((records) => {
        for (const r of records) log.push(r.oldValue ?? "");
      }).observe(el, { attributes: true, attributeFilter: ["style"], attributeOldValue: true });
    });

    const resize = (over: Record<string, unknown>) => ({
      source: "academorix-embed",
      v: 1,
      id: "w1",
      type: "resize",
      height: 999,
      ...over,
    });

    // 1. The customer's own page (origin = the host, not the academy site): ignored.
    await page.evaluate((m) => window.postMessage(m, "*"), resize({}));

    // 2. A frame on the academy site's ORIGIN but not the widget's own window: ignored (event.source).
    const spoofFrame = page.frames().find((f) => f.url().endsWith("/spoof"));
    expect(spoofFrame).toBeDefined();
    await spoofFrame!.evaluate((m) => window.parent.postMessage(m, "*"), resize({}));

    // 3. The widget's own window, right origin, but a wrong shape: ignored.
    const invalid = [
      resize({ height: 20001 }),
      resize({ height: -1 }),
      resize({ height: "50" }),
      resize({ height: Number.NaN }),
      resize({ height: Number.POSITIVE_INFINITY }),
      resize({ v: 2 }),
      resize({ source: "someone-else" }),
      resize({ id: "w2" }),
      resize({ type: "explode" }),
    ];
    for (const m of invalid) {
      await frame.evaluate((msg) => {
        const origin = document.documentElement.getAttribute("data-parent-origin") ?? "";
        window.parent.postMessage(msg, origin);
      }, m);
    }

    // 4. The widget's own window with a good message: applied.
    await frame.evaluate(
      (msg) => {
        const origin = document.documentElement.getAttribute("data-parent-origin") ?? "";
        window.parent.postMessage(msg, origin);
      },
      resize({ height: 402 }),
    );
    await expect.poll(() => heightOf(iframe)).toBe("402px");

    // The only change the frame's height went through was the good one (its old value was 333px).
    const log = await page.evaluate(() => (window as unknown as { __heights: string[] }).__heights);
    expect(log.map((v) => /height:\s*(\d+)px/.exec(v)?.[1])).toEqual([String(FRAME_HEIGHT)]);
  });

  test("the theme attribute is posted back to the frame's origin only, and only as one of three words", async ({
    page,
    site,
  }) => {
    await page.goto(site.page(site.hostPage()));
    const { frame } = await ready(page);
    const root = frame.locator("[data-embed-root]");

    await page.locator("academorix-register").evaluate((el) => el.setAttribute("theme", "dark"));
    await expect(root).toHaveAttribute("data-embed-theme", "dark");
    await page.locator("academorix-register").evaluate((el) => el.setAttribute("theme", "light"));
    await expect(root).toHaveAttribute("data-embed-theme", "light");
    // Anything else becomes "auto" before it is posted.
    await page.locator("academorix-register").evaluate((el) => el.setAttribute("theme", "neon"));
    await expect(root).toHaveAttribute("data-embed-theme", "auto");
  });

  test("a message to the frame from a window that is not its parent is ignored (frame.js)", async ({
    page,
    site,
  }) => {
    const spoof = `<iframe src="${site.frameOrigin}/spoof" title="spoof"></iframe>`;
    await page.goto(site.page(site.hostPage({ extra: spoof })));
    const { frame } = await ready(page);
    const root = frame.locator("[data-embed-root]");
    await page.locator("academorix-register").evaluate((el) => el.setAttribute("theme", "light"));
    await expect(root).toHaveAttribute("data-embed-theme", "light");

    // Record every value the frame's theme takes from here on.
    await root.evaluate((el) => {
      const log: (string | null)[] = [];
      (window as unknown as { __themes: (string | null)[] }).__themes = log;
      new MutationObserver(() => log.push(el.getAttribute("data-embed-theme"))).observe(el, {
        attributes: true,
        attributeFilter: ["data-embed-theme"],
      });
    });

    // The spoof frame is a sibling: it reaches the widget through the top window's frame list.
    const spoofFrame = page.frames().find((f) => f.url().endsWith("/spoof"));
    expect(spoofFrame).toBeDefined();
    await spoofFrame!.evaluate(() => {
      for (let i = 0; i < window.parent.frames.length; i++) {
        window.parent.frames[i]?.postMessage(
          { source: "academorix-embed", v: 1, id: "w1", type: "theme", value: "dark" },
          "*",
        );
      }
    });
    // The parent's own message is applied; the spoofed one never was.
    await page.locator("academorix-register").evaluate((el) => el.setAttribute("theme", "auto"));
    await expect(root).toHaveAttribute("data-embed-theme", "auto");
    const log = await frame.evaluate(
      () => (window as unknown as { __themes: (string | null)[] }).__themes,
    );
    expect(log).toEqual(["auto"]);
  });
});

test.describe("the frame refuses what the design says it refuses", () => {
  test("a website that is not on the key's allowed sites is refused; the link stays and a console line says why", async ({
    page,
    site,
  }) => {
    // The loader waits four seconds for the frame, then says so once.
    const warned = page.waitForEvent("console", {
      predicate: (m) => m.type() === "warning" && /Academorix widgets/.test(m.text()),
      timeout: 20_000,
    });
    await page.goto(site.page(site.hostPage(), "other"));
    const warn = await warned;
    expect(warn.text()).toMatch(/no answer from http:\/\/127\.0\.0\.1:\d+/);
    expect(warn.text()).toContain(
      `${site.otherOrigin} may not be allowed for key ${KEY.slice(0, 16)}`,
    );
    expect(warn.text()).not.toContain(KEY); // only the first sixteen characters of the key

    await expect(page.getByRole("link", { name: LINK })).toBeVisible();
    // The academy site answered, but unframable: 'none' and X-Frame-Options, never a wildcard.
    const hit = site.hits.find((h) => h.path === "/~embed/register");
    expect(hit?.csp).toContain("frame-ancestors 'none'");
    expect(hit?.xFrameOptions).toBe("DENY");
  });

  test("a page without a data-key never opens the frame", async ({ page, site }) => {
    const warned = page.waitForEvent("console", {
      predicate: (m) => m.type() === "warning" && /Academorix widgets/.test(m.text()),
      timeout: 20_000,
    });
    await page.goto(site.page(site.hostPage({ key: null })));
    const warn = await warned;
    expect(warn.text()).toContain("no data-key");
    await expect(page.getByRole("link", { name: LINK })).toBeVisible();
    const hit = site.hits.find((h) => h.path === "/~embed/register");
    expect(hit?.query.has("key")).toBe(false);
    expect(hit?.csp).toContain("frame-ancestors 'none'");
  });

  test("a malformed data-key is dropped by the loader before it is sent", async ({
    page,
    site,
  }) => {
    await page.goto(site.page(site.hostPage({ key: "pk_test_ae1_short" })));
    await expect.poll(() => site.hits.some((h) => h.path === "/~embed/register")).toBe(true);
    const hit = site.hits.find((h) => h.path === "/~embed/register");
    expect(hit?.query.has("key")).toBe(false);
  });

  test("a direct visit to the frame's address is a 404 (only a frame may load it)", async ({
    page,
    site,
  }) => {
    const res = await page.goto(
      `${site.frameOrigin}/~embed/register?v=1&look=card&theme=auto&id=w1&key=${KEY}`,
    );
    expect(res?.status()).toBe(404);
  });
});

test.describe("language and direction", () => {
  const cases: [string, string, string][] = [
    ["ar", "/ar/~embed/register", "rtl"],
    ["pt-br", "/pt-BR/~embed/register", ""],
    ["zh-CN", "/zh-Hans/~embed/register", ""],
    ["tl", "/fil/~embed/register", ""],
    ["zh-TW", "/~embed/register", ""],
  ];
  for (const [lang, path, dir] of cases) {
    test(`lang="${lang}" asks the frame for ${path}`, async ({ page, site }) => {
      await page.goto(site.page(site.hostPage({ attrs: { lang }, htmlLang: "" })));
      await expect
        .poll(() => site.hits.some((h) => h.path === path && h.method === "GET"))
        .toBe(true);
      const el = page.locator("academorix-register");
      if (dir) await expect(el).toHaveAttribute("dir", dir);
      else await expect(el).not.toHaveAttribute("dir", /.+/);
    });
  }

  test('lang="auto" follows the host page\'s own language', async ({ page, site }) => {
    await page.goto(site.page(site.hostPage({ attrs: { lang: "auto" }, htmlLang: "ar-AE" })));
    await expect
      .poll(() => site.hits.some((h) => h.path === "/ar/~embed/register" && h.method === "GET"))
      .toBe(true);
    await expect(page.locator("academorix-register")).toHaveAttribute("dir", "rtl");
  });
});
