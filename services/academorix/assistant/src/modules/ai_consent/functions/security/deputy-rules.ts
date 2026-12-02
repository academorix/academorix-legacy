/*
 * Threats CD (confused deputy) and TI (tenant injection), apps/academorix/docs/src/internal/security/threat-model-ai-surface.md.
 * Pure rules the OAuth server (ACA-2714, identity/oauth), the grants (ACA-2716) and the MCP server
 * (ACA-2725, mcp/) apply:
 *
 * - a token is audience-bound (RFC 8707): exactly one audience, our canonical resource URI, so a
 *   token minted for another resource is refused here and ours is useless anywhere else;
 * - no token passthrough: the token a client sent us never leaves in an outbound call;
 * - redirect URIs match a registered one byte for byte: no prefix, no wildcard, no normalising, no
 *   fragment, no user info, no script / data / file scheme;
 * - one academy per grant: the grant's academy is the session's academy, or nothing;
 * - tenant and scope come from the session, grant or channel link only (AGENTS.md rule 10): a tool
 *   argument that names a tenant, an academy or an active scope is refused, never read.
 */

/**
 * The canonical form of a resource URI (RFC 8707 §2, RFC 9728): an absolute https URI, no
 * fragment, no query, no user info, lower-case scheme and host, no default port, no trailing
 * slash on the path. `http` only for a loopback host when `loopback` is allowed (local runs). Null when the
 * input is not a valid resource.
 */
export function canonicalResource(uri: string, opts: { loopback?: boolean } = {}): string | null {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return null;
  }
  if (u.hash || u.search || /[#?]/.test(uri) || u.username || u.password) return null;
  const loopbackHost =
    u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && opts.loopback && loopbackHost))
    return null;
  const path = u.pathname.replace(/\/+$/, "");
  return `${u.protocol}//${u.host.toLowerCase()}${path}`;
}

/**
 * Whether a token's `aud` names exactly this resource. A missing audience, a list with any other
 * entry (a token good for two resources could be replayed at the other), or a different resource
 * is refused.
 */
export function audienceMatches(
  aud: string | readonly string[] | undefined | null,
  resource: string,
  opts: { loopback?: boolean } = {},
): boolean {
  const want = canonicalResource(resource, opts);
  if (!want || aud === undefined || aud === null) return false;
  const list = typeof aud === "string" ? [aud] : [...aud];
  if (list.length !== 1) return false;
  const [only] = list;
  return typeof only === "string" && canonicalResource(only, opts) === want;
}

/**
 * A native app's private-use scheme in reverse domain name form (RFC 8252 §7.1), such as
 * `com.example.app:`: at least two dot-separated labels. A single word (`cursor:`, `myapp:`) and
 * every registered or browser scheme (`mailto:`, `intent:`, `ftp:`, `ws:`, `javascript:`, `data:`,
 * `file:` …) has no dot, so none of them matches.
 */
const REVERSE_DOMAIN_SCHEME =
  /^[a-z](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+:$/;

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether one registered redirect URI is acceptable to register at all: an https address, a
 * loopback http address (RFC 8252 §7.3), or a private-use scheme in reverse domain name form
 * (RFC 8252 §7.1). Nothing else, and never a wildcard, fragment, white space or user info.
 */
export function redirectUriRegistrable(uri: string): boolean {
  if (!uri || uri.includes("*") || uri.includes("#") || /\s/.test(uri)) return false;
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") return LOOPBACK_HOSTS.has(u.hostname);
  return REVERSE_DOMAIN_SCHEME.test(u.protocol);
}

/**
 * Whether the presented redirect URI is one of the client's registered URIs, compared byte for
 * byte (OAuth 2.1 §2.3.1 / §7.5.3). Case, a trailing slash, a query, an encoded dot segment or a
 * longer path all fail; so does a registered value that is itself not registrable.
 */
export function redirectUriAllowed(registered: readonly string[], presented: string): boolean {
  if (!redirectUriRegistrable(presented)) return false;
  return registered.some((r) => r === presented && redirectUriRegistrable(r));
}

/**
 * Whether an outbound request carries none of the inbound credential: not in a header value, not
 * in the URL, not in the body. The MCP server calls owning services as the person through Encore
 * clients with AuthData; it never forwards the client's token to anyone (MCP security best
 * practice "token passthrough").
 */
export function noTokenPassthrough(
  inboundToken: string,
  outbound: {
    url?: string;
    headers?: Readonly<Record<string, string | readonly string[] | undefined>>;
    body?: string;
  },
): boolean {
  if (!inboundToken) return true;
  const has = (v: string | undefined) => typeof v === "string" && v.includes(inboundToken);
  if (has(outbound.url) || has(outbound.body)) return false;
  for (const v of Object.values(outbound.headers ?? {})) {
    if (typeof v === "string" ? has(v) : (v ?? []).some((x) => has(x))) return false;
  }
  return true;
}

/** One academy per grant: the grant counts only in the academy it was given for. */
export function grantAcademyMatches(
  grant: { tenantId: string } | null | undefined,
  sessionTenant: string | null | undefined,
): boolean {
  return !!grant && !!sessionTenant && grant.tenantId === sessionTenant;
}

/**
 * Argument names that would choose a tenant, an academy, an organization or an active scope.
 * Lower-cased, with `_`, `-`, `.` and spaces removed and the British `organis` read as `organiz`
 * before the comparison, so `tenant_id`, `Tenant-ID`, `tenantID` and `organisationId` all match.
 */
const TENANT_KEYS: ReadonlySet<string> = new Set([
  "tenant",
  "tenantid",
  "tenanthint",
  "tenantslug",
  "xtenanthint",
  "academy",
  "academyid",
  "academyslug",
  "organization",
  "organizationid",
  "organizationslug",
  "org",
  "orgid",
  "orgslug",
  "scope",
  "scopeid",
  "scopenode",
  "scopenodeid",
  "scopepath",
  "xscopepath",
  "activescope",
  "activescopeid",
  "activescopepath",
]);

const normaliseKey = (k: string): string =>
  k
    .toLowerCase()
    .replace(/[_.\s-]/g, "")
    .replace(/organis/g, "organiz");

/** The dotted paths of every argument (at any depth) that names a tenant, academy or scope. */
export function tenantArgumentPaths(args: unknown, path = ""): string[] {
  if (Array.isArray(args)) return args.flatMap((x) => tenantArgumentPaths(x, `${path}[]`));
  if (typeof args !== "object" || args === null) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(args)) {
    const at = path ? `${path}.${k}` : k;
    if (TENANT_KEYS.has(normaliseKey(k))) out.push(at);
    out.push(...tenantArgumentPaths(v, at));
  }
  return out;
}

/**
 * The top-level arguments a tool's input schema does not declare (`additionalProperties: false`
 * enforced, not just advertised). A tenant / scope key is reported even when a schema declares it.
 */
export function undeclaredArguments(
  schema: { properties?: Readonly<Record<string, unknown>> },
  args: Readonly<Record<string, unknown>>,
): string[] {
  const declared = new Set(Object.keys(schema.properties ?? {}));
  const extra = Object.keys(args).filter((k) => !declared.has(k));
  return [...new Set([...extra, ...tenantArgumentPaths(args)])];
}

/** Shown when a call names a tenant / scope or an argument the tool doesn't take. */
export const ARGUMENT_REFUSED =
  "This tool doesn't take that argument. The academy and scope always come from the person's sign-in, never from a tool argument.";
