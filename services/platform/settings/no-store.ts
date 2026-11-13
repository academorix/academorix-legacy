import { middleware } from "encore.dev/api";

/**
 * Every exposed settings answer is one member's values: `Cache-Control: no-store`.
 *
 * `GET /settings/effective` carries an ETag, and it is a typed endpoint, so a matching
 * `If-None-Match` answers 200 `{ notModified: true, entries: [] }`, not a real 304. A browser (or
 * the phone's URL cache) that stored an answer re-validates it on its own, and the page then reads
 * that empty body as the whole set: every setting at its default (the "What's new" and page tour
 * dialogs reopening). With `no-store` nothing is kept to re-validate; only the API client's own
 * held copy sends `If-None-Match` (`packages/academorix/api/src/http/routes-settings.ts`).
 *
 * A middleware, not a `Header<"Cache-Control">` field: the generated client would then require
 * the header on every answer and fail against a server deployed before it.
 */
export const SETTINGS_CACHE_CONTROL = "no-store";

export const noStore = middleware({ target: { expose: true } }, async (req, next) => {
  const resp = await next(req);
  resp.header.set("Cache-Control", SETTINGS_CACHE_CONTROL);
  return resp;
});
