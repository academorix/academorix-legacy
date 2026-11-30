// Ops > Maintenance, break-glass (ACA-2928 w2, CTO ruling 30 Nov). When the API cannot be reached, the
// normal path (roster `support`, a fresh second factor, a reason, the API's yes) is not available. Only
// then, and only to turn maintenance ON, the Ops Worker accepts the Cloudflare Access identity alone,
// and only when that identity is in ONE named Access group of operators:
//
//   - the group is configuration, not a secret: `BREAK_GLASS_ACCESS_GROUP` in wrangler.jsonc `vars`
//     (a group id or name as the identity provider sends it). Empty or unset = break-glass is OFF;
//   - membership is read from the verified Access token's claims (`groups`, or `custom.groups` for an
//     OIDC provider) when the token carries them, else from the Access identity endpoint
//     (`/cdn-cgi/access/get-identity` on this host, with this request's Access token);
//   - anything we cannot read answers "unknown", which refuses: never "let it through".
//
// Turning maintenance OFF always needs the API (worker/maintenance.ts refuses it before asking here).
// The end time (required, at most 8 hours away) is checked for every switch-on before this runs.

/** The Worker's configuration for break-glass (wrangler.jsonc `vars`). */
export interface BreakGlassEnv {
  /** The Access group id or name whose members may turn maintenance on while the API is away. */
  BREAK_GLASS_ACCESS_GROUP?: string;
}

/** Whether this person may use break-glass now. */
export type GroupAnswer = "yes" | "no" | "unknown" | "disabled";

/** What worker/maintenance.ts needs: who Access let in, and a lazy check (only run when needed). */
export interface BreakGlass {
  email: string;
  /** The configured group, for the journal entry (config, not a secret). */
  group: string | null;
  check(): Promise<GroupAnswer>;
}

/** How long the identity endpoint may take before the answer is "unknown". */
export const IDENTITY_TIMEOUT_MS = 5_000;

/** The configured group, or null when break-glass is off. */
export function breakGlassGroup(env: BreakGlassEnv): string | null {
  const g = (env.BREAK_GLASS_ACCESS_GROUP ?? "").trim();
  return g || null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The group ids and names a claim or identity lists: strings, or objects with `id` / `name` (the
 * identity endpoint's shape). Null when there is no list at all (then we must ask elsewhere).
 */
export function groupsOf(source: unknown): string[] | null {
  if (!isObject(source)) return null;
  const custom = isObject(source.custom) ? source.custom : null;
  const list = Array.isArray(source.groups)
    ? source.groups
    : custom && Array.isArray(custom.groups)
      ? custom.groups
      : null;
  if (!list) return null;
  const out: string[] = [];
  for (const g of list) {
    if (typeof g === "string" && g.trim()) out.push(g.trim());
    else if (isObject(g)) {
      if (typeof g.id === "string" && g.id.trim()) out.push(g.id.trim());
      if (typeof g.name === "string" && g.name.trim()) out.push(g.name.trim());
    }
  }
  return out;
}

/**
 * Is the person Access let in a member of `group`? `tokenGroups` are the verified token's groups
 * (null when the token has none: then the identity endpoint is asked). Pure but for `f`.
 */
export async function operatorsGroupAnswer(
  req: Request,
  access: { email: string | null; groups?: string[] | null },
  group: string | null,
  f: typeof fetch = fetch,
): Promise<GroupAnswer> {
  if (!group) return "disabled";
  if (!access.email) return "no";
  if (access.groups) return access.groups.includes(group) ? "yes" : "no";
  const token = req.headers.get("cf-access-jwt-assertion");
  if (!token) return "unknown";
  let identity: unknown;
  try {
    const res = await f(new URL("/cdn-cgi/access/get-identity", req.url).toString(), {
      headers: { cookie: `CF_Authorization=${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(IDENTITY_TIMEOUT_MS),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return "unknown";
    }
    identity = await res.json();
  } catch {
    return "unknown";
  }
  if (!isObject(identity)) return "unknown";
  // The identity must be the same person the verified token names.
  const email = typeof identity.email === "string" ? identity.email.trim().toLowerCase() : "";
  if (email !== access.email.trim().toLowerCase()) return "unknown";
  const groups = groupsOf(identity);
  if (!groups) return "no";
  return groups.includes(group) ? "yes" : "no";
}

/** The break-glass handle for this request (null without an Access identity: nothing to check). */
export function breakGlassFor(
  req: Request,
  access: { email: string | null; groups?: string[] | null },
  env: BreakGlassEnv,
  f: typeof fetch = fetch,
): BreakGlass | null {
  if (!access.email) return null;
  const group = breakGlassGroup(env);
  return {
    email: access.email,
    group,
    check: () => operatorsGroupAnswer(req, access, group, f),
  };
}
