import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { API_URL } from "../live/env";
import { ACE_SITE } from "./env";

/*
 * Helpers for the backend-control matrix (journeys sites-revamp-10*). They talk to the REAL local
 * API through the product's own endpoints, as the console and Ops do; nothing is written any other
 * way. Local only: the sign-in is the password-less POST /dev/sign-in the other journeys use, and a
 * token never leaves this process (never printed, logged or written).
 *
 *   E2E_API_URL            the Encore API          default http://localhost:4000 (the run uses 4160)
 *   E2E_MATRIX_ACADEMY     the academy these tests own   default "Ace Tennis Club"
 *   E2E_MATRIX_EVIDENCE    where evidence lines go (JSON lines)  default apps/academorix/journeys/test-results/sites-revamp-matrix
 */

export const ACADEMY = process.env.E2E_MATRIX_ACADEMY ?? "Ace Tennis Club";
/** The slug host the API resolves for the academy (the local apex, ADR 0021). */
export const ACE_API_HOST = "ace.sites.academorix.test";
export const ACE_ORIGIN = ACE_SITE;
export const OWNER_EMAIL = "reem@elite.academy";
/** Dunes' owner: a member of another academy only (the isolation tests' outsider). */
export const OUTSIDER_EMAIL = "mariam@dunes-swim.example";
export const OPERATOR_EMAIL = "operator@preview.academorix.test";

export interface Reply<T = unknown> {
  status: number;
  ok: boolean;
  json: T;
  text: string;
  headers: Headers;
}

/** One signed-in person. `tenantId` is the academy the session is on (switched, never sent per call). */
export class Client {
  constructor(
    readonly token: string,
    readonly label: string,
    readonly tenantId: string | null = null,
  ) {}

  async call<T = any>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Reply<T>> {
    const h: Record<string, string> = { "content-type": "application/json", ...headers };
    h.authorization = `Bearer ${this.token}`;
    if (method !== "GET" && method !== "HEAD") h["idempotency-key"] ??= crypto.randomUUID();
    const res = await fetch(API_URL + path, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: unknown = undefined;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, ok: res.ok, json: json as T, text, headers: res.headers };
  }
  get = <T = any>(path: string, headers?: Record<string, string>) =>
    this.call<T>("GET", path, undefined, headers);
  post = <T = any>(path: string, body: unknown = {}, headers?: Record<string, string>) =>
    this.call<T>("POST", path, body, headers);
  put = <T = any>(path: string, body: unknown = {}, headers?: Record<string, string>) =>
    this.call<T>("PUT", path, body, headers);
  patch = <T = any>(path: string, body: unknown = {}, headers?: Record<string, string>) =>
    this.call<T>("PATCH", path, body, headers);
  del = <T = any>(path: string, headers?: Record<string, string>) =>
    this.call<T>("DELETE", path, undefined, headers);
}

/** A public (no-session) call. */
export async function publicCall<T = any>(
  method: string,
  path: string,
  opts: { body?: unknown; headers?: Record<string, string>; origin?: string } = {},
): Promise<Reply<T>> {
  const res = await fetch((opts.origin ?? API_URL) + path, {
    method,
    headers: { "content-type": "application/json", ...opts.headers },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    redirect: "manual",
  });
  const text = await res.text();
  let json: unknown = undefined;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, ok: res.ok, json: json as T, text, headers: res.headers };
}

async function mint(email: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await fetch(`${API_URL}/dev/sign-in`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, ...extra }),
  });
  const token = res.ok ? ((await res.json()) as { token?: unknown }).token : undefined;
  if (typeof token !== "string")
    throw new Error(
      `dev sign-in as ${email} failed (${res.status}): is the backend local and seeded?`,
    );
  return token;
}

/** Sign `email` in on `academy` (a hint the server checks), optionally with a fresh second factor. */
export async function signIn(
  email: string,
  academy: string,
  opts: { secondFactor?: boolean } = {},
): Promise<Client> {
  const token = await mint(
    email,
    opts.secondFactor ? { secondFactor: true, freshSecondFactor: true } : {},
  );
  const probe = new Client(token, email);
  const me = (await probe.get("/identity/me")).json as {
    activeTenantId?: string | null;
    memberships?: { tenant?: { id?: string; name?: string } }[];
  };
  const m = me.memberships?.find((x) => x.tenant?.name === academy);
  if (!m?.tenant?.id) throw new Error(`${email} is not a member of ${academy}`);
  if (me.activeTenantId !== m.tenant.id) {
    const sw = await probe.post("/identity/switch-tenant", { tenantId: m.tenant.id });
    if (!sw.ok) throw new Error(`switch-tenant for ${email} failed (${sw.status})`);
  }
  return new Client(token, `${email}@${academy}`, m.tenant.id);
}

/** The owner of the academy this run owns (Ace by default). */
export const ownerOf = (academy = ACADEMY, secondFactor = false) =>
  signIn(OWNER_EMAIL, academy, { secondFactor });

/** The local Ops operator (no academy: Ops reads the platform). */
export async function operator(): Promise<Client> {
  // freshSecondFactor: the second factor was proved just now, which the step-up writes ask for.
  return new Client(
    await mint(OPERATOR_EMAIL, { secondFactor: true, freshSecondFactor: true }),
    "operator",
  );
}

/** A person with no academy session (just a bearer), for calls that answer on identity alone. */
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Poll `fn` until it returns a truthy value; returns it with the milliseconds it took. */
export async function until<T>(
  fn: () => Promise<T | false | null | undefined> | T | false | null | undefined,
  { timeoutMs = 30_000, everyMs = 500, what = "condition" } = {},
): Promise<{ value: T; ms: number }> {
  const t0 = Date.now();
  let last: unknown;
  while (Date.now() - t0 < timeoutMs) {
    try {
      const v = await fn();
      if (v) return { value: v as T, ms: Date.now() - t0 };
    } catch (e) {
      last = e;
    }
    await sleep(everyMs);
  }
  throw new Error(
    `timed out after ${timeoutMs} ms waiting for ${what}${last ? `: ${String(last)}` : ""}`,
  );
}

// --- the academy's website, through the editor's own endpoints ------------------------------------

export interface EditorView {
  version: number;
  draft: any;
  published: any;
  unpublishedChanges: boolean;
  languages: { locale: string; beta: boolean; betaConfirmed: boolean }[];
}

/** The owner's view of an academy's website: read, edit + publish, restore. */
export class Site {
  private original: any = null;
  constructor(readonly owner: Client) {}

  view = async () => (await this.owner.get<EditorView>("/marketing/site/v2")).json;

  /** Remember the published document so `restore()` can put it back. Call once, first. */
  async snapshot() {
    const v = await this.view();
    this.original = JSON.parse(JSON.stringify(v.published ?? v.draft));
    return v;
  }

  /** Save `mutate(draftCopy)` as the draft (the editor's save) without publishing. */
  async save(mutate: (draft: any) => void) {
    const v = await this.view();
    const draft = JSON.parse(JSON.stringify(v.draft));
    mutate(draft);
    const r = await this.owner.put<EditorView>("/marketing/site/v2", { draft, version: v.version });
    if (!r.ok) throw new Error(`save refused (${r.status}): ${r.text.slice(0, 300)}`);
    return r.json;
  }

  async publish(version?: number) {
    const v = version ?? (await this.view()).version;
    const r = await this.owner.put("/marketing/site/v2/publish", { version: v });
    if (!r.ok) throw new Error(`publish refused (${r.status}): ${r.text.slice(0, 300)}`);
    return r;
  }

  /** Edit the draft and publish it: what the editor's Save then Publish do. */
  async edit(mutate: (draft: any) => void) {
    const saved = await this.save(mutate);
    await this.publish(saved.version);
  }

  /** Put the snapshot back as the published (and draft) document. */
  async restore() {
    if (!this.original) return;
    const v = await this.view();
    const r = await this.owner.put<EditorView>("/marketing/site/v2", {
      draft: this.original,
      version: v.version,
    });
    if (!r.ok) throw new Error(`restore save refused (${r.status}): ${r.text.slice(0, 300)}`);
    await this.publish(r.json.version);
  }
}

/** The academy's public data, straight from the API (the host the Worker would send). */
export const publicData = async (host = ACE_API_HOST) =>
  (await publicCall<any>("GET", `/sites/data?host=${host}`)).json;
export const publicResolve = async (host = ACE_API_HOST) =>
  (await publicCall<any>("GET", `/sites/resolve?host=${host}&accept=v2`)).json;

/** A page of the public site as a visitor gets it (HTML), in a language (`""` = default, `"ar"`). */
export async function pageHtml(path: string, locale = "", origin = ACE_ORIGIN) {
  const p = `${locale ? `/${locale}` : ""}${path === "/" ? (locale ? "" : "/") : path}`;
  const res = await fetch(origin + (p || "/"), { headers: { "cache-control": "no-cache" } });
  return { status: res.status, html: await res.text(), headers: res.headers };
}

/** The visible text nodes of an HTML page (scripts, styles and svg dropped). */
export function textNodes(html: string): string[] {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split(/<[^>]+>/)
    .map((x) =>
      x
        .replace(/&amp;/g, "&")
        .replace(/&#x27;|&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
}

/** Every string leaf of a value. */
export function leaves(o: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof o === "string") out.add(o.replace(/\s+/g, " ").trim());
  else if (Array.isArray(o)) for (const x of o) leaves(x, out);
  else if (o && typeof o === "object") for (const x of Object.values(o)) leaves(x, out);
  return out;
}

// --- evidence --------------------------------------------------------------------------------------

const EVIDENCE_DIR =
  process.env.E2E_MATRIX_EVIDENCE ?? join(process.cwd(), "test-results", "sites-revamp-matrix");

/**
 * Append one evidence line (what was measured, never a token or a person's data) to
 * `<dir>/<row>.jsonl`; the matrix report cites these files.
 */
export function evidence(row: string, data: Record<string, unknown>): void {
  const file = join(EVIDENCE_DIR, `${row}.jsonl`);
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), row, ...data })}\n`);
}
