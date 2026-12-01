import type { IncomingMessage, ServerResponse } from "node:http";

import { warn } from "encore.dev/log";

import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { getAuth } from "../services/better-auth.service";
import { carryFamilyToReissued, type TranslatedSession } from "./refresh-token-store";
import { TOKEN_MINT_PATH, authRoutePath, isSessionCookie } from "./refresh-token-rule";

/*
 * ACA-2783: a /auth/* request from a bearer app with a refresh family. The app holds no session
 * token any more (it was traded for the family, refresh-tokens.ts), so its access JWT stands in for
 * it: api.ts finds the session the JWT names (`translatedSessionOf`, only a live family's), and
 * this hands Better Auth the same request with that session's token, server-side. Rules:
 *
 *   - `/token` is refused: an access JWT never mints another one (the app refreshes instead), so a
 *     stolen JWT can't outlive its ten minutes;
 *   - the session token never goes back: `set-auth-token` and the session's cookies are stripped
 *     from the answer (the body of /get-session names it, and it is refused everywhere: bound);
 *   - a session Better Auth re-issues during the request (turning a factor on does) carries the
 *     family only when it is the same person's and was made by this request
 *     (`carryFamilyToReissued`); otherwise it is deleted at once.
 */

/** The body Better Auth gets for a translated request: its own routes take small JSON bodies. */
export const TRANSLATED_BODY_LIMIT = 256 * 1024;

/** Request headers never copied onto the translated request. */
const DROPPED = new Set([
  "authorization",
  "cookie",
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "keep-alive",
  "upgrade",
  "expect",
]);

/** Answer headers never copied back (the body is re-sent whole). */
const NOT_ANSWERED = new Set([
  "set-cookie",
  "set-auth-token",
  "content-length",
  "transfer-encoding",
]);

function decoded(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += b.length;
    if (size > limit) return null;
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}

/** A translated request, as read off the wire. */
export interface TranslatedRequest {
  /** The request's path and query (`/auth/get-session`). */
  url: string;
  method: string;
  headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  /** Null for GET / HEAD, or when the body was over the limit. */
  body: Buffer | null;
}

/** Better Auth's answer to a translated request, with the session's own credentials stripped. */
export interface TranslatedAnswer {
  status: number;
  headers: [string, string][];
  cookies: string[];
  body: Buffer;
}

const refusal = (status: number, code: string, message: string): TranslatedAnswer => ({
  status,
  headers: [["content-type", "application/json"]],
  cookies: [],
  body: Buffer.from(JSON.stringify({ code, message })),
});

/** Better Auth's answer to `r` as the session `t` stands for (exported for tests). */
export async function translatedAnswer(
  r: TranslatedRequest,
  t: TranslatedSession,
): Promise<TranslatedAnswer> {
  if (authRoutePath(r.url) === TOKEN_MINT_PATH)
    return refusal(
      403,
      "permission_denied",
      "an access token can't mint another; refresh it instead",
    );
  const method = r.method.toUpperCase();
  const bodyless = method === "GET" || method === "HEAD";
  if (!bodyless && r.body === null) return refusal(413, "invalid_argument", "request too large");
  const headers = new Headers();
  for (const [name, value] of Object.entries(r.headers)) {
    if (value === undefined || DROPPED.has(name.toLowerCase())) continue;
    for (const v of [value].flat()) headers.append(name, v);
  }
  headers.set("authorization", `Bearer ${t.sessionToken}`);
  // A re-issued session is created after this moment (a second of slack for the clock read).
  const since = new Date(Date.now() - 1000);
  const request = new Request(new URL(r.url, envConfig().apiBaseUrl), {
    method,
    headers,
    ...(!bodyless && r.body && r.body.length ? { body: r.body } : {}),
  });
  const answer = await getAuth().handler(request);
  const issued = answer.headers.get("set-auth-token");
  const issuedToken = issued ? (decoded(issued).split(".")[0] ?? "") : "";
  if (issuedToken && issuedToken !== t.sessionToken) {
    const carried = await carryFamilyToReissued(t, issuedToken, since).catch((e: unknown) => {
      warn("refresh family not carried to the re-issued session", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    });
    if (!carried) warn("a re-issued session of a refresh family was not carried; it was ended");
  }
  const out: [string, string][] = [];
  answer.headers.forEach((value, name) => {
    if (!NOT_ANSWERED.has(name)) out.push([name, value]);
  });
  return {
    status: answer.status,
    headers: out,
    cookies: answer.headers.getSetCookie().filter((c) => !isSessionCookie(c)),
    body: Buffer.from(await answer.arrayBuffer()),
  };
}

/** The translated answer to the /auth/* request `req`, written to `resp` (api.ts). */
export async function answerTranslated(
  req: IncomingMessage,
  resp: ServerResponse,
  t: TranslatedSession,
): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  const bodyless = method === "GET" || method === "HEAD";
  const a = await translatedAnswer(
    {
      url: req.url ?? "/auth",
      method,
      headers: req.headers,
      body: bodyless ? null : await readBody(req, TRANSLATED_BODY_LIMIT),
    },
    t,
  );
  resp.statusCode = a.status;
  for (const [name, value] of a.headers) resp.setHeader(name, value);
  if (a.cookies.length) resp.setHeader("set-cookie", a.cookies);
  resp.end(a.body);
}
