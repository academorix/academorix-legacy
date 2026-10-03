import { test as base, expect, type Page } from "@playwright/test";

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
});

export { expect };

/** Open a console page with a full load (fresh fixture data), waiting for the shell. */
export async function openConsole(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
}
