/**
 * @file link-page.ts
 * @description Purpose: serves an emailed link page in its fragment form and its dated legacy path
 * form (ACA-2952 trace leak f2): the marketing and lead unsubscribe pages and the double opt-in
 * confirm page. Boundary: the HTTP answer only; each service passes its own words, page shell,
 * rate limit and the one write. Runtime: node (Encore raw endpoints). Governing contract:
 * lib/fragment-link.ts and apps/academorix/docs/src/internal/standards/security.md.
 */
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { error } from "encore.dev/log";

import {
  fragmentForm,
  legacyLinkLocation,
  linkPageHeaders,
  postedLinkToken,
  readSmallBody,
} from "./fragment-link";
import { legacyOpen, type LegacyWindow } from "./legacy-window";
import { retryAfterOf } from "./rate-limit";

/** A title and one line of a page (our words, never the person's data). */
export interface PageText {
  title: string;
  body: string;
}

/** One link page: its path, words, page shell, limit and write. */
export interface LinkPage {
  /** The fragment form's path (`/marketing/unsubscribe`); the legacy row is `<path>/:token`. */
  path: string;
  /** The legacy row's window (lib/legacy-window.ts). */
  window: LegacyWindow;
  /** Throws `resource_exhausted` when the network is over its limit. */
  limit: () => Promise<void>;
  /** The page shell: title, one line, an optional form. */
  render: (title: string, body: string, form: string | null) => string;
  /** What GET asks, and its button. */
  ask: PageText & { button: string };
  /** The one write, by token: the status and words to answer. */
  act: (token: string) => Promise<PageText & { status: number }>;
  /** The log line of a failed write (no token, no value). */
  failure: string;
}

const TOO_MANY: PageText = {
  title: "Try again later",
  body: "Too many requests from this network.",
};
const FAILED: PageText = {
  title: "Something went wrong",
  body: "Please try the link again in a minute.",
};
const ENDED: PageText = {
  title: "This link has ended / انتهى هذا الرابط",
  body: "Use the link in a newer email from the academy. — استخدم الرابط في رسالة أحدث من الأكاديمية.",
};

function answer(resp: ServerResponse, nonce: string, status: number, html: string): void {
  for (const [name, value] of Object.entries(linkPageHeaders(nonce))) resp.setHeader(name, value);
  resp.statusCode = status;
  resp.end(html);
}

async function limited(resp: ServerResponse, p: LinkPage, nonce: string): Promise<boolean> {
  try {
    await p.limit();
    return false;
  } catch (e) {
    resp.setHeader("Retry-After", String(retryAfterOf(e) ?? 60));
    answer(resp, nonce, 429, p.render(TOO_MANY.title, TOO_MANY.body, null));
    return true;
  }
}

async function write(resp: ServerResponse, p: LinkPage, nonce: string, token: string) {
  let out: PageText & { status: number };
  try {
    out = await p.act(token);
  } catch (e) {
    error(p.failure, { error: e instanceof Error ? e.message : "unknown" });
    answer(resp, nonce, 500, p.render(FAILED.title, FAILED.body, null));
    return;
  }
  answer(resp, nonce, out.status, p.render(out.title, out.body, null));
}

/**
 * `GET|POST <path>` — the fragment form. GET answers the ask page (the token stays in the
 * fragment, the script moves it into the form); POST reads `t` from the form body (or the query,
 * a one-click) and does the write. Nothing else is answered.
 */
export async function serveLinkPage(
  req: IncomingMessage,
  resp: ServerResponse,
  p: LinkPage,
): Promise<void> {
  const nonce = randomBytes(16).toString("base64");
  if (await limited(resp, p, nonce)) return;
  if (req.method === "GET") {
    answer(resp, nonce, 200, p.render(p.ask.title, p.ask.body, fragmentForm(p.ask.button, nonce)));
    return;
  }
  if (req.method !== "POST") {
    resp.statusCode = 405;
    resp.end();
    return;
  }
  await write(resp, p, nonce, postedLinkToken(req.url, await readSmallBody(req)));
}

/**
 * `GET|POST <path>/:token` — LEGACY: the link in an email sent before the fragment form. Inside its
 * window a GET answers ONE 303 to the fragment form (never the data; response headers are not
 * recorded on a sensitive endpoint) and a POST (an old `List-Unsubscribe` one-click) does the write;
 * after it, 410. The path it is called on is recorded by Encore: the row's trace sampling is 0% for
 * the window (apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md).
 */
export async function serveLegacyLinkPage(
  req: IncomingMessage,
  resp: ServerResponse,
  p: LinkPage,
  now: Date = new Date(),
): Promise<void> {
  const nonce = randomBytes(16).toString("base64");
  if (!legacyOpen(p.window, now)) {
    answer(resp, nonce, 410, p.render(ENDED.title, ENDED.body, null));
    return;
  }
  if (await limited(resp, p, nonce)) return;
  let token = "";
  try {
    token = decodeURIComponent((req.url ?? "").split("?")[0]!.split("/").pop() ?? "");
  } catch {
    token = "";
  }
  if (req.method === "GET") {
    for (const [name, value] of Object.entries(linkPageHeaders(nonce))) resp.setHeader(name, value);
    resp.statusCode = 303;
    resp.setHeader("location", legacyLinkLocation(p.path, token));
    resp.end();
    return;
  }
  if (req.method !== "POST") {
    resp.statusCode = 405;
    resp.end();
    return;
  }
  await write(resp, p, nonce, token);
}
