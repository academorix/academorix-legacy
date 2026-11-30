import { test as base, expect, type Page } from "@playwright/test";

import { API_URL } from "../api/support/env";
import { ConsoleSignIn } from "./console-auth";
import { storageStatePath, type ConsolePersona } from "./personas";
import { spaGoto } from "./spa";

interface ConsoleFixtures {
  /** Which signed-in console persona the test runs as (storage state from auth.setup.ts). */
  persona: ConsolePersona | null;
  signInPage: ConsoleSignIn;
  /** Client-side navigation that keeps the in-memory fixture data. */
  go: (path: string) => Promise<void>;
  /** Page errors collected during the test; asserted empty after each test. */
  pageErrors: string[];
  /** Keeps a test's language choice in its own browser (see the fixture). */
  localeStaysLocal: void;
}

export const test = base.extend<ConsoleFixtures>({
  persona: ["owner", { option: true }],
  storageState: async ({ persona }, provide) => {
    await provide(persona ? storageStatePath(persona) : { cookies: [], origins: [] });
  },
  signInPage: async ({ page }, provide) => {
    await provide(new ConsoleSignIn(page));
  },
  go: async ({ page }, provide) => {
    await provide((path) => spaGoto(page, path));
  },
  pageErrors: [
    async ({ page }, provide) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await provide(errors);
      expect(errors, "uncaught page errors").toEqual([]);
    },
    { auto: true },
  ],
  localeStaysLocal: [
    async ({ page }, provide) => {
      // The personas are accounts shared by every worker. A test that picks Arabic (localStorage
      // or the header menu) would save it to the account (LocaleSync, apps/academorix/console/src/components/i18n/i18n.tsx)
      // and every later test signed in as that persona would hydrate to Arabic.
      await page.route("**/settings/values", (route) => {
        const req = route.request();
        let key = "";
        try {
          key = (req.postDataJSON() as { key?: string } | null)?.key ?? "";
        } catch {
          /* not JSON: not a locale write */
        }
        if (req.method() === "PUT" && /^appearance\.(locale|digits)$/.test(key))
          return route.abort();
        return route.fallback();
      });
      await provide();
    },
    { auto: true },
  ],
});

export { expect };

/** Open a console page with a full load (fresh fixture data), waiting for the shell. */
export async function openConsole(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
}

/**
 * The id of a seeded athlete, by full name. The seed's `ath_adam`-style keys are not ids: the
 * backend mints real public ids (`ath_<26 chars>`), so a test looks the athlete up.
 */
export async function athleteId(page: Page, name: string): Promise<string> {
  const r = await page.request.get(`${API_URL}/people/athletes`, {
    params: { q: name, limit: 10 },
  });
  if (!r.ok()) throw new Error(`athlete lookup "${name}": ${r.status()} ${await r.text()}`);
  const { items } = (await r.json()) as {
    items: { athlete: { id: string; firstName: string; lastName: string } }[];
  };
  const hit = items.find((i) => `${i.athlete.firstName} ${i.athlete.lastName}` === name);
  if (!hit) throw new Error(`athlete "${name}" is not in the seed`);
  return hit.athlete.id;
}
