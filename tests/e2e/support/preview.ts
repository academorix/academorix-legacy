/*
 * A client for a PR preview's recorded inbox and webhook replay (docs/plans/provider-fakes.md,
 * services/platform/notifications/test-inbox.ts) — the Mailpit-style window a Playwright run
 * uses to read "the SMS the guardian got" and type the code from it.
 *
 * Environment (names only, from the shell; nothing baked in):
 *   PREVIEW_API_URL   the preview's API origin, e.g. https://pr123-<app-id>.encr.app
 *   PREVIEW_SEED_KEY  the preview environment's SeedKey (the same key `seed-env.sh` uses)
 * The endpoints answer `not_found` in staging / production — they only exist in previews.
 */

export type InboxChannel = "email" | "sms" | "whatsapp" | "push";

export interface InboxMessage {
  id: string;
  /** Public tenant id; null for mail sent before any academy (sign-in codes, magic links). */
  tenantId: string | null;
  channel: InboxChannel;
  provider: string;
  to: string;
  subject: string | null;
  body: string;
  metadata: Record<string, string | number | boolean | null>;
  recordedAt: string;
}

export interface ReplayResult {
  fixture: string;
  path: string;
  status: number;
  body: string;
}

export interface InboxFilter {
  channel?: InboxChannel;
  to?: string;
  tenantId?: string;
  limit?: number;
}

export function previewEnv(): { api: string; key: string } {
  const api = process.env.PREVIEW_API_URL;
  const key = process.env.PREVIEW_SEED_KEY;
  const missing = [!api && "PREVIEW_API_URL", !key && "PREVIEW_SEED_KEY"].filter(Boolean);
  if (missing.length > 0)
    throw new Error(`Preview inbox is not configured. Set: ${missing.join(", ")}`);
  return { api: (api as string).replace(/\/+$/, ""), key: key as string };
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const { api, key } = previewEnv();
  const res = await fetch(`${api}${path}`, {
    method,
    headers: { "x-seed-key": key, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok)
    throw new Error(
      `${method} ${path} answered ${res.status} (not_found = wrong key, or not a preview)`,
    );
  return (await res.json()) as T;
}

/** The recorded messages, newest first. */
export async function inbox(filter: InboxFilter = {}): Promise<InboxMessage[]> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v !== undefined) q.set(k, String(v));
  const qs = q.size ? `?${q}` : "";
  return (await call<{ messages: InboxMessage[] }>("GET", `/ops/test/inbox${qs}`)).messages;
}

/** Forget the recorded messages (one academy, or all) — call before the flow under test. */
export async function clearInbox(tenantId?: string): Promise<number> {
  return (
    await call<{ cleared: number }>("POST", "/ops/test/inbox/clear", tenantId ? { tenantId } : {})
  ).cleared;
}

/** Poll until a message matching `filter` (and `where`) arrives; throws on timeout. */
export async function waitForMessage(
  filter: InboxFilter,
  where: (m: InboxMessage) => boolean = () => true,
  timeoutMs = 30_000,
): Promise<InboxMessage> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const hit = (await inbox(filter)).find(where);
    if (hit) return hit;
    if (Date.now() > deadline)
      throw new Error(`no ${filter.channel ?? "message"} arrived within ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 1_000));
  }
}

/** The first run of `digits` digits in a message body (a one-time code), or null. */
export const codeFrom = (m: InboxMessage, digits = 6): string | null =>
  new RegExp(`\\b\\d{${digits}}\\b`).exec(m.body)?.[0] ?? null;

/** Post one recorded provider callback (signed with the preview's test secret) to its real route. */
export async function replay(
  fixture: string,
  params: Record<string, string | number> = {},
): Promise<ReplayResult> {
  return call<ReplayResult>("POST", "/ops/test/replay", { fixture, params });
}
