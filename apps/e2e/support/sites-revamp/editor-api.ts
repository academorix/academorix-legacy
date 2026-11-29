import { request, type APIRequestContext } from "@playwright/test";

import { API_URL } from "../live/env";

/*
 * Plain HTTP helpers for the matrix journeys (the local stack only: the password-less dev session
 * of `../dev-session.ts` mints the bearer). They never replace what a journey proves through the
 * editor; they put the draft back, read what the backend holds and make a second member.
 */

export interface SiteView {
  draft: Record<string, unknown> & { pages: { id: string; path: string; sections: unknown[] }[] };
  published: (Record<string, unknown> & { pages: unknown[] }) | null;
  unpublishedChanges: boolean;
  version: number;
  renderer: "classic" | "v2" | null;
  [k: string]: unknown;
}

export interface ApiSession {
  ctx: APIRequestContext;
  get: <T = unknown>(path: string) => Promise<T>;
  send: <T = unknown>(
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    data?: unknown,
  ) => Promise<{ status: number; body: T }>;
  dispose: () => Promise<void>;
}

/** A bearer session for `email` inside the academy named `academy` (a hint the server checks). */
export async function apiSession(
  email: string,
  academy: string,
  opts: { secondFactor?: boolean } = {},
): Promise<ApiSession> {
  const ctx = await request.newContext({ baseURL: API_URL });
  // `secondFactor` (local only) makes the session count as signed in with a second factor, which
  // is what the server's fresh-factor rule (taking the site offline, revoking a key) asks for.
  const minted = await ctx.post("/dev/sign-in", {
    data: opts.secondFactor ? { email, secondFactor: true } : { email },
  });
  const token = minted.ok() ? ((await minted.json()) as { token?: string }).token : undefined;
  if (!token) throw new Error(`dev sign-in as ${email} failed (${minted.status()})`);
  const auth = { Authorization: `Bearer ${token}` };
  const me = (await (await ctx.get("/identity/me", { headers: auth })).json()) as {
    activeTenantId?: string | null;
    memberships?: { tenant?: { id?: string; name?: string } }[];
  };
  const wanted = (me.memberships ?? []).find((m) => m.tenant?.name === academy)?.tenant?.id;
  if (!wanted) throw new Error(`${email} is not a member of ${academy}`);
  if (wanted !== me.activeTenantId) {
    const sw = await ctx.post("/identity/switch-tenant", {
      headers: { ...auth, "Idempotency-Key": crypto.randomUUID() },
      data: { tenantId: wanted },
    });
    if (!sw.ok()) throw new Error(`switch-tenant failed (${sw.status()})`);
  }
  const send: ApiSession["send"] = async (method, path, data) => {
    const res = await ctx.fetch(path, {
      method,
      headers: { ...auth, "Idempotency-Key": crypto.randomUUID() },
      data: data ?? {},
    });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* a plain body */
    }
    return { status: res.status(), body: body as never };
  };
  return {
    ctx,
    get: async <T>(path: string) => {
      const res = await ctx.get(path, { headers: auth });
      if (!res.ok()) throw new Error(`GET ${path} failed (${res.status()})`);
      return (await res.json()) as T;
    },
    send,
    dispose: () => ctx.dispose(),
  };
}

export const siteView = (s: ApiSession): Promise<SiteView> => s.get<SiteView>("/marketing/site/v2");

/**
 * Put the academy's draft back to what is live (no browser open on it): the draft is saved as the
 * published document. A site never published keeps its draft.
 */
export async function resetDraftToLive(s: ApiSession): Promise<SiteView> {
  const view = await siteView(s);
  if (!view.published) return view;
  const saved = await s.send<SiteView>("PUT", "/marketing/site/v2", {
    version: view.version,
    draft: view.published,
  });
  if (saved.status >= 300)
    throw new Error(
      `resetting the draft failed (${saved.status}): ${JSON.stringify(saved.body).slice(0, 300)}`,
    );
  return saved.body;
}

/** Make `doc` the draft and publish it (used to put the live site back as a test found it). */
export async function publishDocument(s: ApiSession, doc: unknown): Promise<void> {
  const view = await siteView(s);
  const saved = await s.send<SiteView>("PUT", "/marketing/site/v2", {
    version: view.version,
    draft: doc,
  });
  if (saved.status >= 300) throw new Error(`save failed (${saved.status})`);
  const done = await s.send("PUT", "/marketing/site/v2/publish", { version: saved.body.version });
  if (done.status >= 300)
    throw new Error(`publish failed (${done.status}): ${JSON.stringify(done.body).slice(0, 300)}`);
}
