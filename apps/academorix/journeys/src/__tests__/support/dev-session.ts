import { request, type Page } from "@playwright/test";

import { devSessionAllowed } from "./dev-session-guard";

/*
 * Signs a seeded persona into the console WITHOUT the demo password, for a local stack only.
 *
 *   1. `POST /dev/sign-in` — a bearer session for the seeded account (local-only on the server:
 *      services/platform/identity/accounts/src/modules/identity/actions/dev-sign-in.action.ts), exactly as the API suite mints its personas;
 *   2. `identity/switch-tenant` to the wanted academy (a hint the server checks);
 *   3. `POST /identity/console-handoff` — the one-time "Open in console" token (row 4.39);
 *   4. the console's own `/handoff#token=…` page redeems it into the normal HttpOnly cookie.
 *
 * So the browser ends up with the same cookie session a password sign-in gives, through product
 * paths only. Refused on the client too unless the API is on this machine and no password is set
 * (dev-session-guard.ts). The token and the session are never printed, logged or written.
 */

export class DevSessionRefused extends Error {}

/** Mint, switch and hand off; resolves once the console has navigated to `next`. */
export async function devConsoleSignIn(
  page: Page,
  opts: { apiUrl: string; email: string; academy?: string; next?: string },
): Promise<void> {
  const { apiUrl, email } = opts;
  if (!devSessionAllowed(apiUrl, process.env.ACADEMORIX_DEMO_PASSWORD))
    throw new DevSessionRefused(
      `the password-less sign-in runs only against a local API with no ACADEMORIX_DEMO_PASSWORD (API: ${apiUrl})`,
    );
  const ctx = await request.newContext({ baseURL: apiUrl });
  try {
    const minted = await ctx.post("/dev/sign-in", { data: { email } });
    const token = minted.ok() ? ((await minted.json()) as { token?: unknown }).token : undefined;
    if (typeof token !== "string")
      throw new Error(
        `dev sign-in as ${email} failed (${minted.status()}): is the backend local and seeded? (POST /dev/seed)`,
      );
    const auth = { Authorization: `Bearer ${token}` };

    const meRes = await ctx.get("/identity/me", { headers: auth });
    if (!meRes.ok()) throw new Error(`/identity/me for ${email} failed (${meRes.status()})`);
    const me = (await meRes.json()) as {
      activeTenantId?: string | null;
      memberships?: { tenant?: { id?: string; name?: string } }[];
    };
    const memberships = me.memberships ?? [];
    const wanted = opts.academy
      ? memberships.find((m) => m.tenant?.name === opts.academy)
      : me.activeTenantId
        ? undefined
        : memberships[0];
    if (opts.academy && !wanted) throw new Error(`${email} is not a member of ${opts.academy}`);
    const wantedId = wanted?.tenant?.id;
    if (wantedId && wantedId !== me.activeTenantId) {
      const sw = await ctx.post("/identity/switch-tenant", {
        headers: { ...auth, "Idempotency-Key": crypto.randomUUID() },
        data: { tenantId: wantedId },
      });
      if (!sw.ok()) throw new Error(`switch-tenant for ${email} failed (${sw.status()})`);
    }

    const handoff = await ctx.post("/identity/console-handoff", { headers: auth, data: {} });
    const once = handoff.ok() ? ((await handoff.json()) as { token?: unknown }).token : undefined;
    if (typeof once !== "string")
      throw new Error(`console hand-off for ${email} failed (${handoff.status()})`);

    const next = opts.next ?? "/";
    await page.goto(`/handoff#token=${encodeURIComponent(once)}&to=${encodeURIComponent(next)}`);
    // The page redeems the token, then leaves for `next` with a full load.
    await page.waitForURL((u) => u.pathname !== "/handoff", { timeout: 30_000 });
  } finally {
    await ctx.dispose();
  }
}
