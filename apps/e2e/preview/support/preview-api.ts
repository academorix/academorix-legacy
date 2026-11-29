import { randomUUID } from "node:crypto";

import { expect, request, type APIRequestContext, type APIResponse } from "@playwright/test";

import { PREVIEW_API_URL, previewPassword } from "./env";

/*
 * A small client for a preview environment (row 14.25): password sign-in through Better Auth
 * (`POST /auth/sign-in/email`, the bearer plugin answers `set-auth-token`), JSON calls with an
 * Idempotency-Key on every write, and the recorded inbox read through the operator-only test
 * endpoints (`GET /ops/test/outbox`, `POST /ops/test/outbox/clear`, support/test-outbox.ts).
 * Tenant and scope are never sent as parameters: the session decides (AGENTS.md rule 10).
 */

export type JsonRecord = Record<string, unknown>;

export interface Reply {
  status: number;
  ok: boolean;
  body: JsonRecord;
  headers: Record<string, string>;
}

const record = (v: unknown): JsonRecord =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as JsonRecord) : {};

async function reply(res: APIResponse): Promise<Reply> {
  const body = record(await res.json().catch(() => ({})));
  return { status: res.status(), ok: res.ok(), body, headers: res.headers() };
}

export class PreviewSession {
  private constructor(
    readonly ctx: APIRequestContext,
    readonly email: string,
    private readonly token: string,
    /** The academy the session is acting in (`ten_…`), when it has one. */
    readonly tenantId: string | null,
  ) {}

  /** Sign in with the demo password; the session's default academy stays active. */
  static async signIn(email: string): Promise<PreviewSession> {
    const password = previewPassword();
    if (!password || !PREVIEW_API_URL) throw new Error("preview project not configured (env.ts)");
    const ctx = await request.newContext({ baseURL: PREVIEW_API_URL });
    const res = await ctx.post("/auth/sign-in/email", {
      data: { email, password },
      failOnStatusCode: false,
    });
    const token =
      res.headers()["set-auth-token"] ?? record(await res.json().catch(() => ({}))).token;
    if (typeof token !== "string" || !token) {
      await ctx.dispose();
      throw new Error(
        `password sign-in as ${email} failed (${res.status()}): has the preview seeded itself yet?`,
      );
    }
    const me = await reply(
      await ctx.get("/identity/me", { headers: { authorization: `Bearer ${token}` } }),
    );
    const active = me.body.activeTenantId;
    return new PreviewSession(ctx, email, token, typeof active === "string" ? active : null);
  }

  private headers(write: boolean): Record<string, string> {
    return {
      authorization: `Bearer ${this.token}`,
      ...(write ? { "idempotency-key": randomUUID() } : {}),
    };
  }

  async get(path: string, params?: Record<string, string | number>): Promise<Reply> {
    return reply(await this.ctx.get(path, { headers: this.headers(false), params }));
  }

  async send(method: "POST" | "PUT" | "PATCH", path: string, data: JsonRecord = {}) {
    return reply(await this.ctx.fetch(path, { method, headers: this.headers(true), data }));
  }

  post(path: string, data: JsonRecord = {}) {
    return this.send("POST", path, data);
  }

  dispose() {
    return this.ctx.dispose();
  }
}

/** A request context with no session (public endpoints, webhooks). */
export const anonymous = () => request.newContext({ baseURL: PREVIEW_API_URL });

// --- the recorded inbox ----------------------------------------------------------------------

export interface OutboxMessage {
  id: string;
  tenantId: string | null;
  provider: string;
  channel: "sms" | "whatsapp" | "email" | "push";
  recipient: string;
  body: string;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface OutboxQuery {
  /** The academy (`ten_…`); absent = the messages that belong to no academy. */
  academy?: string;
  channel?: OutboxMessage["channel"];
  recipient?: string;
}

/** The inbox, newest first (operator session). */
export async function readOutbox(
  op: PreviewSession,
  q: OutboxQuery = {},
): Promise<OutboxMessage[]> {
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(q)) if (v) params[k] = v;
  const r = await op.get("/ops/test/outbox", params);
  expect(r.ok, `GET /ops/test/outbox: ${r.status} ${JSON.stringify(r.body)}`).toBe(true);
  return (Array.isArray(r.body.messages) ? r.body.messages : []) as OutboxMessage[];
}

/** Empty the academy's (or the no-academy) inbox. */
export async function clearOutbox(op: PreviewSession, academy?: string): Promise<number> {
  const r = await op.post("/ops/test/outbox/clear", academy ? { academy } : {});
  expect(r.ok, `POST /ops/test/outbox/clear: ${r.status} ${JSON.stringify(r.body)}`).toBe(true);
  return Number(r.body.cleared ?? 0);
}

/** Poll until a message matching `q` (newer than `since`) arrives; the newest one. */
export async function waitForMessage(
  op: PreviewSession,
  q: OutboxQuery,
  opts: { since?: Date; timeoutMs?: number } = {},
): Promise<OutboxMessage> {
  const deadline = Date.now() + (opts.timeoutMs ?? 30_000);
  const since = opts.since?.getTime() ?? 0;
  for (;;) {
    const hit = (await readOutbox(op, q)).find((m) => Date.parse(m.createdAt) >= since);
    if (hit) return hit;
    if (Date.now() > deadline)
      throw new Error(`no ${q.channel ?? "message"} for ${q.recipient ?? "anyone"} in the inbox`);
    await new Promise((r) => setTimeout(r, 1_000));
  }
}

/** The 6-digit code in a message body ("Your Academorix verification code is 123456"). */
export function codeIn(body: string): string {
  const m = /\b(\d{6})\b/.exec(body);
  if (!m) throw new Error("no 6-digit code in the message");
  return m[1]!;
}

/** The first link in a message body. */
export function linkIn(body: string): URL {
  const m = /https?:\/\/[^\s<>"')]+/.exec(body);
  if (!m) throw new Error("no link in the message");
  return new URL(m[0]);
}

/** A fake number in a reserved-looking UAE mobile range, unique per run (fixtures stay fake). */
export function fakeNumber(): string {
  return `+9715000${String(Math.floor(Math.random() * 100_000)).padStart(5, "0")}`;
}
