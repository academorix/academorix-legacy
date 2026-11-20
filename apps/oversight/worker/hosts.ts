// Host handling of the authority-host Worker. The host decides everything: which authority this
// page belongs to is whatever the API says about the host the request arrived on, never a query
// parameter or a header the visitor can set.

/** A host as the API compares it: lower case, no port, no trailing dot; `null` when it is not a host name. */
export function cleanHost(input: string | null | undefined): string | null {
  const h = (input ?? "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  // At least two labels (`oversight.nysa.localhost`), letters, digits and hyphens, no IP address.
  if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/.test(h))
    return null;
  return h;
}

/** The base URL without a trailing slash; `null` when it is not an http(s) origin. */
export function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** What the API says a host is (`GET /public/sign-in/context?host=`): an authority's, or nobody's. */
export async function resolveAuthorityHost(
  host: string,
  apiOrigin: string,
  f: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await f(`${apiOrigin}/public/sign-in/context?host=${encodeURIComponent(host)}`, {
      headers: { accept: "application/json" },
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { outcome?: unknown; realm?: { kind?: unknown } | null };
    return body.outcome === "found" && body.realm?.kind === "authority";
  } catch {
    return false;
  }
}
