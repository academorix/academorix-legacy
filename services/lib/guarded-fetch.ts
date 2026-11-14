import { lookup } from "node:dns";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";

import { isPrivateAddress, previewableUrl } from "@academorix/domain";

/*
 * A guarded server-side GET for a third-party URL the server was handed (a brand provider's logo
 * address; safety finding #26). The same guards as the link-preview unfurler (messaging
 * `unfurl.ts`), in one place a service can share:
 *
 *   - only `https://` on port 443 with a public-looking host name, never an IP literal
 *     (`previewableUrl`);
 *   - the socket connects only to addresses that all resolve public (`publicLookup` runs inside
 *     the connection, so a DNS answer cannot change between the check and the connect): no
 *     10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, ::1, fc00::/7 and the rest of
 *     `isPrivateAddress`;
 *   - redirects are followed by hand (at most 3), each re-validated as above;
 *   - a timeout and a body cap (over the cap: `GuardedFetchTooLarge`, nothing kept).
 *
 * What the third party receives: one GET from the server, no cookie, no referrer, a fixed user
 * agent; never the member's IP or browser.
 */

export interface GuardedFetched {
  /** The URL that answered (after redirects). */
  url: string;
  contentType: string;
  body: Buffer;
}

export interface GuardedGetOptions {
  accept: string;
  maxBytes: number;
  userAgent: string;
  timeoutMs?: number;
  maxRedirects?: number;
}

export interface HopAnswer {
  status: number;
  location: string | null;
  contentType: string;
  body: Buffer;
}

/** One request (no redirect handling); a test passes its own. */
export type Hop = (url: string, o: GuardedGetOptions) => Promise<HopAnswer>;

export class GuardedFetchTooLarge extends Error {
  constructor() {
    super("response too large");
  }
}

/** True when every resolved address is public (an empty answer is not). */
export const allPublic = (addresses: readonly { address: string }[]): boolean =>
  addresses.length > 0 && !addresses.some((x) => isPrivateAddress(x.address));

/** DNS for the outgoing socket: refuses a name with any non-public address. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as { address: string; family: number }[];
    if (!allPublic(list)) return callback(new Error("address not allowed"), "", 0);
    if (options.all) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

/** The real hop: https, the public-only lookup, a timeout and the body cap. */
export const httpsHop: Hop = (url, o) =>
  new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: "GET",
        lookup: publicLookup,
        signal: AbortSignal.timeout(o.timeoutMs ?? 5_000),
        headers: { accept: o.accept, "accept-encoding": "identity", "user-agent": o.userAgent },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === "string" ? res.headers.location : null;
        const contentType = String(res.headers["content-type"] ?? "").toLowerCase();
        if (status < 200 || status >= 300) {
          res.resume();
          return resolve({ status, location, contentType, body: Buffer.alloc(0) });
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let settled = false;
        res.on("data", (c: Buffer) => {
          if (settled) return;
          if (size + c.length > o.maxBytes) {
            settled = true;
            req.destroy();
            return reject(new GuardedFetchTooLarge());
          }
          chunks.push(c);
          size += c.length;
        });
        res.on("end", () => {
          if (settled) return;
          settled = true;
          resolve({ status, location, contentType, body: Buffer.concat(chunks) });
        });
        res.on("error", (e) => (settled ? undefined : reject(e)));
      },
    );
    req.on("error", reject);
    req.end();
  });

/**
 * GET `start` under the guards above, following redirects by hand. Null when the address (or a
 * redirect's) is refused or the answer is not a 2xx; throws `GuardedFetchTooLarge` over the cap.
 */
export async function guardedGet(
  start: string,
  o: GuardedGetOptions,
  hop: Hop = httpsHop,
): Promise<GuardedFetched | null> {
  let url = previewableUrl(start);
  for (let n = 0; url && n <= (o.maxRedirects ?? 3); n++) {
    const r = await hop(url, o);
    if (r.status >= 300 && r.status < 400 && r.location) {
      let next: string;
      try {
        next = new URL(r.location, url).toString();
      } catch {
        return null;
      }
      url = previewableUrl(next);
      continue;
    }
    if (r.status < 200 || r.status >= 300) return null;
    if (r.body.length > o.maxBytes) throw new GuardedFetchTooLarge();
    return { url, contentType: r.contentType, body: r.body };
  }
  return null;
}
