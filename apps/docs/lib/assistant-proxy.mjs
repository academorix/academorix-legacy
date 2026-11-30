// The Help Centre Assistant's server route (app/api/assistant/route.ts, ACA-2732), its pure part in
// plain JS so the route and the tests (scripts/assistant.test.mjs) share one copy. The route
// forwards the visitor's question and language, nothing else: the Worker entry has already
// dropped their Cookie and Authorization (lib/edge.mjs), and no header of theirs is passed on but
// their address, for the backend's per-visitor limit.

import { cleanAskQuestion } from "./assistant.mjs";

/** The backend's routes (services/insights/assistant/docs-help.ts). */
export const BACKEND_ASK = "/assistant/public/docs-help";
export const BACKEND_STATUS = "/assistant/public/docs-help/status";

/** The proof our own Workers add when they forward a visitor's address (the API's `EdgeWorkerSharedSecret`). */
export const EDGE_PROOF_HEADER = "x-academorix-edge-proof";

/**
 * The backend's origin from the Worker's `ACADEMORIX_API_URL` var (wrangler.jsonc per environment):
 * an https origin, or http on this machine for local work. Anything else, or none: null, and the
 * Assistant stays hidden.
 * @param {string | undefined} value
 * @returns {string | null}
 */
export function apiOrigin(value) {
  if (!value) return null;
  try {
    const u = new URL(value);
    const local = u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname);
    if (u.protocol !== "https:" && !local) return null;
    if (u.username || u.password || u.search || u.hash) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * The question and language to forward, or null when the body is not a question.
 * @param {unknown} body
 * @returns {{ question: string, locale: "en" | "ar" | "ru" } | null}
 */
export function readAskBody(body) {
  if (!body || typeof body !== "object") return null;
  const question = cleanAskQuestion("question" in body ? body.question : undefined);
  if (!question) return null;
  const raw = "locale" in body ? body.locale : undefined;
  return { question, locale: raw === "ar" || raw === "ru" ? raw : "en" };
}

/**
 * The headers of the backend call: JSON, plus the visitor's address and our Workers' proof only
 * when both are known (without the proof the backend ignores a forwarded address and limits by
 * this Worker's own, under its shared allowance).
 * @param {string | null | undefined} visitorAddress  the edge-set CF-Connecting-IP
 * @param {string | undefined} proof  the Worker secret EDGE_WORKER_SHARED_SECRET
 * @returns {Record<string, string>}
 */
export function forwardHeaders(visitorAddress, proof) {
  /** @type {Record<string, string>} */
  const headers = { "content-type": "application/json" };
  const ip = visitorAddress?.trim();
  const secret = proof?.trim();
  if (ip && secret) {
    headers["x-forwarded-for"] = ip;
    headers[EDGE_PROOF_HEADER] = secret;
  }
  return headers;
}

/**
 * The backend's answer reduced to what the browser may see: the wire fields, or the error code.
 * @param {number} status
 * @param {unknown} body
 * @returns {{ status: number, body: Record<string, unknown> }}
 */
export function relayAnswer(status, body) {
  const b = body && typeof body === "object" ? body : {};
  if (status < 200 || status >= 300) {
    const code = "code" in b && typeof b.code === "string" ? b.code : "unavailable";
    return {
      status: status === 429 || status === 404 || status === 400 ? status : 503,
      body: { code },
    };
  }
  return {
    status: 200,
    body: {
      outcome: "outcome" in b ? b.outcome : "error",
      answer: "answer" in b && typeof b.answer === "string" ? b.answer : "",
      sources: "sources" in b && Array.isArray(b.sources) ? b.sources : [],
      aiGenerated: "aiGenerated" in b && b.aiGenerated === true,
    },
  };
}
