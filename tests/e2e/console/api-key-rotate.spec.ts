import { randomUUID } from "node:crypto";

import { API_URL } from "../api/support/env";
import { expect, openConsole, test } from "../support/console-test";

/*
 * E21 — Settings → Staff & access → API keys: Rotate (after a confirmation) makes a new key with
 * the same name and permissions, revokes the old one at once, and shows the new secret ONCE in
 * the "copy it now" panel. Once the panel is dismissed (or the page reloads) the secret is gone:
 * the list never carries a secret (GET /identity/api-keys).
 */

test("Rotate shows the new secret once and revokes the old key", async ({ page }) => {
  const name = `E2E rotate ${randomUUID().slice(0, 8)}`;
  const made = await page.request.post(`${API_URL}/identity/api-keys`, {
    headers: { "Idempotency-Key": randomUUID() },
    data: { name, permissions: { athletes: "read" } },
  });
  expect(made.ok(), `POST /identity/api-keys: ${made.status()}`).toBe(true);
  const first = (await made.json()) as { key: { id: string; prefix: string }; secret: string };

  await openConsole(page, "/settings/users?tab=api-keys");
  const grid = page.getByRole("grid", { name: "API keys" });
  const row = grid.getByRole("row").filter({ hasText: name }).first();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: "Rotate" }).click();

  const confirm = page.getByRole("alertdialog", { name: `Rotate “${name}”?` });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Rotate" }).click();
  await expect(confirm).toBeHidden();

  // The new secret, once: a fresh `amx_` key, not the one created above.
  const panel = page.getByRole("status").filter({ hasText: `Copy the key for “${name}” now` });
  await expect(panel).toBeVisible();
  const secret = (await panel.locator("code").first().innerText()).trim();
  expect(secret).toMatch(/^amx_[\w-]{20,}$/);
  expect(secret).not.toBe(first.secret);

  // The list now holds the old key revoked and a new active one under the same name.
  const listed = await page.request.get(`${API_URL}/identity/api-keys`);
  expect(listed.ok()).toBe(true);
  const body = await listed.text();
  expect(body, "the list never carries a secret").not.toContain(secret);
  const keys = (
    JSON.parse(body) as { keys: { id: string; name: string; revokedAt: string | null }[] }
  ).keys.filter((k) => k.name === name);
  expect(keys.find((k) => k.id === first.key.id)?.revokedAt, "the old key is revoked").toBeTruthy();
  expect(
    keys.filter((k) => k.revokedAt === null),
    "one active key with that name",
  ).toHaveLength(1);

  // Dismissed, the secret is gone from the page; a reload never shows it again.
  await panel.getByRole("button", { name: "I've copied it" }).click();
  await expect(page.getByText(secret)).toHaveCount(0);
  await openConsole(page, "/settings/users?tab=api-keys");
  await expect(grid.getByRole("row").filter({ hasText: name }).first()).toBeVisible();
  await expect(page.getByText(secret)).toHaveCount(0);
});
