import { middleware } from "encore.dev/api";

/**
 * Every successful exposed settings answer is one member's values: `Cache-Control: no-store`.
 *
 * `GET /settings/effective` already sets it through its `cacheControl: Header<"Cache-Control">`
 * field (api.ts): it carries an ETag and answers a matching `If-None-Match` with a 200
 * `{ notModified: true, entries: [] }`, which a browser re-validating on its own would take as
 * the whole set. This middleware adds the same policy to the service's other exposed answers
 * (`effective/:key`, `history/:key`, `scopes`, the writes), so no browser, phone URL cache or
 * proxy keeps a member's settings either.
 *
 * Only answers the handler returns get the header: a thrown error leaves `next` without a
 * response to set it on, and Encore writes the error itself.
 */
export const SETTINGS_CACHE_CONTROL = "no-store";

export const noStore = middleware({ target: { expose: true } }, async (req, next) => {
  const resp = await next(req);
  resp.header.set("Cache-Control", SETTINGS_CACHE_CONTROL);
  return resp;
});
