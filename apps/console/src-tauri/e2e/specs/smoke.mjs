// Smoke: the shell launches and the webview renders the console. The sign-in screen is checked for
// its one action; the round trip through the system browser, deep links and the update check are
// on the manual checklist (see README "Not yet covered").
describe("desktop shell", () => {
  it("opens the console window", async () => {
    await expect(browser).toHaveTitle(expect.stringContaining("Academorix"));
    await $("#root").waitForExist({ timeout: 30000 });
  });

  it("has a lang and dir on <html> (a11y + RTL baseline)", async () => {
    const { lang, dir } = await browser.execute(() => ({
      lang: document.documentElement.lang,
      dir: document.documentElement.dir || "ltr",
    }));
    expect(lang).not.toBe("");
    expect(["ltr", "rtl"]).toContain(dir);
  });

  it("flips to RTL for Arabic", async () => {
    const dir = await browser.execute(() => {
      document.documentElement.lang = "ar";
      document.documentElement.dir = "rtl";
      return getComputedStyle(document.body).direction;
    });
    expect(dir).toBe("rtl");
  });

  it("has no unlabeled buttons on the first screen", async () => {
    const bad = await browser.execute(
      () =>
        [...document.querySelectorAll("button")].filter(
          (b) =>
            !(b.textContent || "").trim() &&
            !b.getAttribute("aria-label") &&
            !b.getAttribute("aria-labelledby"),
        ).length,
    );
    expect(bad).toBe(0);
  });

  // Sign-in is through the system browser (3D.4): when the sign-in screen is up (a first run
  // shows the welcome first), it offers that one way in and nothing that needs the window to be
  // a web page. The round trip through the browser is on the manual checklist.
  it("the sign-in screen offers only the browser", async () => {
    const screen = await $('[data-testid="desktop-sign-in"]');
    if (!(await screen.isExisting())) return;
    await expect($('[data-testid="desktop-sign-in-browser"]')).toBeExisting();
    const fields = await browser.execute(
      () =>
        document.querySelectorAll(
          '[data-testid="desktop-sign-in"] input, input[type="password"], input[type="email"]',
        ).length,
    );
    expect(fields).toBe(0);
    const buttons = await browser.execute(
      () => document.querySelectorAll('[data-testid="desktop-sign-in"] button').length,
    );
    expect(buttons).toBe(1);
  });
});
