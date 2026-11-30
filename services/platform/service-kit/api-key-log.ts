/*
 * The developer API's request log (ACA-949), the pure half: what a served API-key request is
 * reduced to before it leaves the service that served it. Method, the route TEMPLATE (every path
 * parameter back to `:name`, so no id, name or other value of a path is kept), the HTTP status,
 * the time taken and when. Never a body, a query string, an IP address or a user agent.
 * platform/service-kit/impersonation.ts calls it from every tenant-data service's middleware; the Support
 * Service stores it (support/api-key-requests.ts).
 */
import { APIError, ErrCode } from "encore.dev/api";

export interface ApiKeyRequest {
  method: string;
  /** `/people/athletes/:id`: the path with each parameter's value back to its name. */
  route: string;
  /** The HTTP status the caller got. */
  status: number;
  latencyMs: number;
}

/**
 * The route template of a served path: each segment equal to a path parameter's value becomes
 * `:<name>`; the query is dropped. A wildcard parameter (a value with slashes) collapses to one
 * `*<name>` segment.
 */
export function routeTemplate(
  path: string,
  pathParams: Record<string, unknown> | null | undefined,
): string {
  let p = (path.split("?")[0] ?? "").split("#")[0] ?? "";
  const params = Object.entries(pathParams ?? {})
    .filter(
      (e): e is [string, string | number] =>
        (typeof e[1] === "string" && e[1] !== "") || typeof e[1] === "number",
    )
    // Longest values first, so a wildcard holding a shorter value's text is replaced whole.
    .sort((a, b) => String(b[1]).length - String(a[1]).length);
  for (const [name, raw] of params) {
    const value = String(raw);
    if (value.includes("/")) {
      const at = p.indexOf(`/${value}`);
      if (at >= 0) p = `${p.slice(0, at)}/*${name}${p.slice(at + value.length + 1)}`;
      continue;
    }
    p = p
      .split("/")
      .map((s) => (s === value || safeDecode(s) === value ? `:${name}` : s))
      .join("/");
  }
  const out = p.slice(0, 300);
  return out.startsWith("/") ? out : `/${out}`;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

const STATUS: Partial<Record<string, number>> = {
  [ErrCode.OK]: 200,
  [ErrCode.Canceled]: 499,
  [ErrCode.Unknown]: 500,
  [ErrCode.InvalidArgument]: 400,
  [ErrCode.DeadlineExceeded]: 504,
  [ErrCode.NotFound]: 404,
  [ErrCode.AlreadyExists]: 409,
  [ErrCode.PermissionDenied]: 403,
  [ErrCode.ResourceExhausted]: 429,
  [ErrCode.FailedPrecondition]: 400,
  [ErrCode.Aborted]: 409,
  [ErrCode.OutOfRange]: 400,
  [ErrCode.Unimplemented]: 501,
  [ErrCode.Internal]: 500,
  [ErrCode.Unavailable]: 503,
  [ErrCode.DataLoss]: 500,
  [ErrCode.Unauthenticated]: 401,
};

/** The HTTP status Encore answers for an error a handler threw (anything else is a 500). */
export function httpStatusOf(e: unknown): number {
  if (e instanceof APIError) return STATUS[e.code] ?? 500;
  return 500;
}
