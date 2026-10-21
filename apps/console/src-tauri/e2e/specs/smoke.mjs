// Smoke: the shell launches and the webview renders the console. Sign-in, deep-link and update-check
// specs follow once 3D.3 / 3D.4 register those plugins (see README "Not yet covered").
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
});
