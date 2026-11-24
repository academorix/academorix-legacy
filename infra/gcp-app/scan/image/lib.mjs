/*
 * academorix-scan: the request rules and verdict mapping of the clamd front (ACA-2103 piece 2).
 *
 * Pure logic only (no network, no clamd), so every rule is unit-tested without cloud access:
 *   - the request is exactly { objectKey, generation? } (anything else: 400);
 *   - signatures older than MAX_SIGNATURE_AGE_HOURS (24 h): 503, the backend keeps the file pending;
 *   - an object above the size cap (200 MB, the upload cap): "unscannable" without scanning;
 *   - clamd's answer: OK = "clean"; a limit, encryption or broken-file alert = "unscannable";
 *     any other FOUND = "infected"; clamd's stream limit = "unscannable"; any other error = no
 *     verdict (500), so the backend asks again. Nothing that was not scanned in full is "clean".
 * Auth is Cloud Run IAM (run.invoker for Encore's service account only): this code checks none.
 */

/** 200 MB: the largest upload the backend accepts (SKILL_CLIP_MAX_BYTES). */
export const DEFAULT_MAX_OBJECT_BYTES = 200 * 1024 * 1024;
export const DEFAULT_MAX_SIGNATURE_AGE_HOURS = 24;
/** The request body is a few hundred bytes; anything larger is refused before parsing. */
export const MAX_BODY_BYTES = 4096;
/** GCS object names are at most 1024 bytes of UTF-8. */
const MAX_KEY_BYTES = 1024;

export class BadRequest extends Error {}

/** `{ objectKey, generation? }` from the raw body, or throws BadRequest. */
export function parseScanRequest(raw, contentType) {
  if (!/^application\/json(\s*;.*)?$/i.test(String(contentType ?? "").trim()))
    throw new BadRequest("content-type must be application/json");
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) throw new BadRequest("body too large");
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new BadRequest("body is not JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new BadRequest("body must be an object");
  const extra = Object.keys(body).filter((k) => k !== "objectKey" && k !== "generation");
  if (extra.length) throw new BadRequest("unknown field");
  const { objectKey, generation } = body;
  if (typeof objectKey !== "string" || objectKey.length === 0)
    throw new BadRequest("objectKey must be a non-empty string");
  if (Buffer.byteLength(objectKey) > MAX_KEY_BYTES) throw new BadRequest("objectKey too long");
  for (const ch of objectKey) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) throw new BadRequest("objectKey has control characters");
  }
  if (objectKey.startsWith("/") || objectKey.split("/").some((p) => p === "." || p === ".."))
    throw new BadRequest("objectKey is not a plain object name");
  if (
    generation !== undefined &&
    (typeof generation !== "string" || !/^[1-9][0-9]{0,19}$/.test(generation))
  )
    throw new BadRequest("generation must be a decimal string");
  return { objectKey, generation: generation ?? null };
}

const MONTHS = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

/**
 * The build time of the loaded daily signatures from clamd's VERSION reply
 * ("ClamAV 1.5.5/28191/Sun Nov 23 01:40:12 2026", UTC), or null when it can't be read.
 */
export function signatureTime(versionReply) {
  const m = /^ClamAV [^/]+\/\d+\/\w{3} (\w{3}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})\s*$/.exec(
    String(versionReply ?? "").trim(),
  );
  if (!m || !(m[1] in MONTHS)) return null;
  return new Date(
    Date.UTC(Number(m[6]), MONTHS[m[1]], Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])),
  );
}

/** True when the loaded signatures are unknown or older than the limit (answer 503). */
export function signaturesStale(versionReply, now, maxAgeHours = DEFAULT_MAX_SIGNATURE_AGE_HOURS) {
  const t = signatureTime(versionReply);
  if (!t) return true;
  return now.getTime() - t.getTime() > maxAgeHours * 3_600_000;
}

/** Alerts that mean "not scanned in full": quarantine as unscannable, never clean. */
const UNSCANNABLE_ALERT = /^Heuristics\.(Limits\.Exceeded|Encrypted|Broken)(\.|$)/;

/** clamd's INSTREAM reply → { result } or { retry, reason } (no verdict yet). */
export function mapClamdReply(reply) {
  const r = String(reply ?? "")
    .replace(/\0/g, "")
    .trim();
  if (/^stream: OK$/.test(r)) return { result: "clean" };
  const found = /^stream: (.+) FOUND$/.exec(r);
  if (found) {
    const name = found[1].trim();
    return UNSCANNABLE_ALERT.test(name)
      ? { result: "unscannable", signature: name }
      : { result: "infected", signature: name };
  }
  if (/size limit exceeded/i.test(r))
    return { result: "unscannable", signature: "stream-size-limit" };
  return { retry: true, reason: r.endsWith("ERROR") ? "clamd error" : "unknown clamd reply" };
}

/**
 * One scan request end to end, with every outside call injected:
 *   deps.clamdVersion()                 → clamd's VERSION reply
 *   deps.objectMeta(key, generation)    → { size, generation } or null (no such object / generation)
 *   deps.objectBytes(key, generation)   → an async iterable of Buffers (the object's content)
 *   deps.clamdScan(chunks)              → clamd's INSTREAM reply for those chunks
 * Returns { status, body }.
 */
export async function handleScan(raw, contentType, deps, opts = {}) {
  const maxBytes = opts.maxObjectBytes ?? DEFAULT_MAX_OBJECT_BYTES;
  const now = opts.now ?? new Date();
  let req;
  try {
    req = parseScanRequest(raw, contentType);
  } catch (e) {
    if (e instanceof BadRequest)
      return { status: 400, body: { error: "bad_request", detail: e.message } };
    throw e;
  }
  let version;
  try {
    version = await deps.clamdVersion();
  } catch {
    return { status: 503, body: { error: "clamd_unavailable" } };
  }
  if (signaturesStale(version, now, opts.maxSignatureAgeHours))
    return { status: 503, body: { error: "signatures_stale" } };

  const meta = await deps.objectMeta(req.objectKey, req.generation);
  if (!meta) return { status: 404, body: { error: "object_not_found" } };
  const size = Number(meta.size);
  if (!Number.isFinite(size) || size < 0)
    return { status: 502, body: { error: "object_metadata_unreadable" } };
  // Over the cap: never read, never clean.
  if (size > maxBytes)
    return { status: 200, body: { result: "unscannable", reason: "over_size_cap" } };

  // Read exactly the generation the metadata named, and stop at the cap even if the object lies.
  const generation = req.generation ?? (meta.generation ? String(meta.generation) : null);
  let seen = 0;
  let over = false;
  const source = deps.objectBytes(req.objectKey, generation);
  async function* capped() {
    for await (const chunk of source) {
      seen += chunk.length;
      if (seen > maxBytes) {
        over = true;
        return;
      }
      yield chunk;
    }
  }
  const reply = await deps.clamdScan(capped());
  if (over) return { status: 200, body: { result: "unscannable", reason: "over_size_cap" } };
  const mapped = mapClamdReply(reply);
  if (mapped.retry) return { status: 500, body: { error: "no_verdict", detail: mapped.reason } };
  return { status: 200, body: { result: mapped.result } };
}
