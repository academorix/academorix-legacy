// The signed claim the Ops Worker forwards to the API (ACA-2141, ADR 0056 decision 4: the ops host is a realm).
// After the Worker has verified the Cloudflare Access token (access.ts), it adds `X-Academorix-Ops-Claim`: a short-lived
// statement "this request passed Access, for this person, on this host", signed with a secret only the Worker and the API
// hold (`OPS_CLAIM_SECRET` here, `OpsClaimSecret` in the API). The API grants operator authority only to a request that
// carries a valid claim for the session's own user (services/platform/identity/accounts/src/modules/identity/services/ops-claim.service.ts), so a session made on the
// console, or a request that skipped the Worker, is never an Ops session. Any claim a client sends is dropped first.
//
// Format: `v1.<base64url(JSON payload)>.<base64url(HMAC-SHA256 of "v1.<payload>")>`.

export const OPS_CLAIM_HEADER = "x-academorix-ops-claim";
/** The claim only has to cover one proxied request. */
export const OPS_CLAIM_TTL_SECONDS = 60;

export interface OpsClaim {
  /** Version of this format. */
  v: 1;
  /** The Access identity's email, lower case. */
  email: string;
  /** The Ops host the request came in on. */
  host: string;
  iat: number;
  exp: number;
}

/** base64url without Node's Buffer: the Worker has no `nodejs_compat` (apps/academorix/ops/wrangler.jsonc), only web APIs. */
const b64url = (bytes: Uint8Array): string => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function hmac(secret: string, text: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
}

/** Sign a claim for this request. `email` is required: an Access token with no email gets no claim. */
export async function signOpsClaim(
  input: { email: string; host: string },
  secret: string,
  nowMs: number = Date.now(),
): Promise<string> {
  const iat = Math.floor(nowMs / 1000);
  const claim: OpsClaim = {
    v: 1,
    email: input.email.trim().toLowerCase(),
    host: input.host.toLowerCase(),
    iat,
    exp: iat + OPS_CLAIM_TTL_SECONDS,
  };
  const body = `v1.${b64url(new TextEncoder().encode(JSON.stringify(claim)))}`;
  return `${body}.${b64url(await hmac(secret, body))}`;
}

/**
 * Replace any client-sent claim with ours. `null` secret or no email = no claim at all (the caller decides whether that
 * is a 503); the header is always removed first, so a forged one never reaches the API.
 */
export async function withOpsClaim(
  req: Request,
  access: { email: string | null },
  secret: string | undefined,
  nowMs: number = Date.now(),
): Promise<Request> {
  const headers = new Headers(req.headers);
  headers.delete(OPS_CLAIM_HEADER);
  if (secret?.trim() && access.email)
    headers.set(
      OPS_CLAIM_HEADER,
      await signOpsClaim({ email: access.email, host: new URL(req.url).hostname }, secret, nowMs),
    );
  return new Request(req, { headers });
}
