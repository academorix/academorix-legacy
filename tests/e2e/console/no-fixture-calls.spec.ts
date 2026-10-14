import { expect, test } from "../support/console-test";
import { API_URL } from "../api/support/env";

/**
 * The e2e console is a local-development build (API on localhost), and such a build lists the dev
 * seed's accounts on the sign-in page (`demoAccounts`, packages/academorix/api http/client.ts); it is
 * `[]` and makes no request in a staging / production build. That one documented lookup is the only
 * `/dev/` call allowed; any other `/dev/` path or fixture path still fails.
 */
const DEV_SEED_LOOKUP = "/dev/demo-accounts";

test.describe("signed-out console makes no fixture or dev calls", () => {
  test.use({ persona: null });

  test("all requests go to console or API origin, none to /dev/ or fixture paths", async ({
    page,
  }) => {
    const requests: string[] = [];

    page.on("request", (r) => {
      requests.push(r.url());
    });

    await page.goto("/sign-in");
    await expect(page.getByRole("heading", { name: "Academy console", level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");

    const consoleOrigin = new URL(page.url()).origin;
    const apiOrigin = new URL(API_URL).origin;

    const badUrls: string[] = [];
    const extraOrigins = new Map<string, string[]>();

    for (const url of requests) {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        continue;
      }

      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        continue;
      }

      const origin = parsed.origin;
      const pathname = parsed.pathname;

      if (pathname === DEV_SEED_LOOKUP) continue;

      if (
        pathname.startsWith("/dev/") ||
        pathname.includes("fixture") ||
        pathname.includes("__recorded__")
      ) {
        badUrls.push(url);
      } else if (origin !== consoleOrigin && origin !== apiOrigin) {
        const existing = extraOrigins.get(origin) || [];
        existing.push(url);
        extraOrigins.set(origin, existing);
      }
    }

    if (badUrls.length > 0) {
      const message = ["Console made forbidden requests:", ...badUrls.map((u) => `  ${u}`)].join(
        "\n",
      );
      expect(badUrls, message).toHaveLength(0);
    }

    if (extraOrigins.size > 0) {
      const message = [
        "EXTRA ORIGINS:",
        ...Array.from(extraOrigins.entries()).map(([origin, urls]) => {
          return `${origin}\n${urls.map((u) => `  ${u}`).join("\n")}`;
        }),
      ].join("\n");
      expect(extraOrigins, message).toHaveLength(0);
    }
  });
});
