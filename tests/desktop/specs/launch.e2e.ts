import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

/*
 * The signed-out desktop app: it launches, shows the browser sign-in screen, routes a deep link
 * through the sign-in gate, answers the update check, and passes axe in LTR and RTL.
 */

const APP = process.env.DESKTOP_APP_PATH ?? "";
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

async function heading(): Promise<string> {
  const h1 = await $("h1");
  await h1.waitForDisplayed({ timeout: 30_000 });
  return h1.getText();
}

describe("Academorix desktop", () => {
  it("launches to the browser sign-in screen", async () => {
    expect(await heading()).toMatch(/Academy console/);
    // The only way in is the system browser: one button, no password field in the webview.
    await expect($("[data-testid=desktop-sign-in]")).toBeDisplayed();
    await expect($("button*=Continue in your browser")).toBeDisplayed();
    await expect($("input[type=password]")).not.toExist();
  });

  it("sends an academorix:// link through the sign-in gate and keeps its destination", async () => {
    // A second launch with a link is forwarded to the running instance (single-instance + deep-link);
    // the shell maps it to the in-app path /people/athletes (src-tauri links.rs).
    await new Promise<void>((done) =>
      execFile(APP, ["academorix://people/athletes"], () => done()),
    );
    await browser.waitUntil(async () => (await browser.getUrl()).includes("/sign-in"), {
      timeout: 15_000,
    });
    expect(decodeURIComponent(await browser.getUrl())).toContain("next=/people/athletes");
  });

  it("answers the shell's ready call and the keychain read", async () => {
    const outcome = await browser.execute(async () => {
      const w = window as unknown as {
        __TAURI__: { core: { invoke(c: string): Promise<unknown> } };
      };
      const call = async (c: string) => {
        try {
          await w.__TAURI__.core.invoke(c);
          return "ok";
        } catch (e) {
          return String(e);
        }
      };
      return { ready: await call("desktop_ready"), token: await call("auth_get_token") };
    });
    // The main window may ask the shell what arrived before it listened, and read the keychain session.
    expect(outcome.ready).toBe("ok");
    expect(outcome.token).toBe("ok");
  });

  for (const dir of ["ltr", "rtl"] as const) {
    it(`has no serious accessibility violations and no sideways overflow (${dir})`, async () => {
      await browser.execute((d: string) => {
        document.documentElement.dir = d;
      }, dir);
      const overflow = await browser.execute(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
      await browser.execute(axeSource);
      const violations = await browser.execute(async () => {
        const axe = (
          window as unknown as {
            axe: { run(): Promise<{ violations: { impact: string; id: string }[] }> };
          }
        ).axe;
        const r = await axe.run();
        return r.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map((v) => v.id);
      });
      expect(violations).toEqual([]);
    });
  }
});
