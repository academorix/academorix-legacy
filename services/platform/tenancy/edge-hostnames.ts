import { cloudflareSaas } from "./secrets";

/*
 * Cloudflare for SaaS custom hostnames (ADR-0014 §7). A verified academy domain is registered on
 * the zone so the edge issues its certificate (HTTP DCV: the CNAME already points at us) and
 * serves the console there. Only `domains.ts` calls this; the token never leaves this file.
 */

export type EdgeStatus = "pending" | "active" | "failed";

export interface EdgeHostname {
  id: string;
  status: EdgeStatus;
}

export interface EdgeHostnames {
  create(hostname: string): Promise<EdgeHostname>;
  /** null when Cloudflare no longer knows the id. */
  get(id: string): Promise<EdgeHostname | null>;
  /** Idempotent: an unknown id is already gone. */
  remove(id: string): Promise<void>;
}

interface CfHostname {
  id: string;
  status?: string;
  ssl?: { status?: string } | null;
}

interface CfEnvelope<T> {
  success: boolean;
  result: T | null;
  errors?: { code: number; message: string }[];
}

const FAILED_HOST = new Set(["blocked", "moved", "deleted"]);
const FAILED_SSL = new Set(["validation_timed_out", "issuance_timed_out", "deleted", "expired"]);

/** Live only when both the hostname and its certificate are active. */
export function edgeStatusOf(h: CfHostname): EdgeStatus {
  const ssl = h.ssl?.status ?? "";
  if (FAILED_HOST.has(h.status ?? "") || FAILED_SSL.has(ssl)) return "failed";
  return h.status === "active" && ssl === "active" ? "active" : "pending";
}

export class EdgeError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly codes: number[],
  ) {
    super(`cloudflare custom hostnames: HTTP ${httpStatus} [${codes.join(",")}]`);
    this.name = "EdgeError";
  }
}

const API = "https://api.cloudflare.com/client/v4";

export function cloudflareHostnames(
  cfg: { token: string; zoneId: string },
  fetchFn: typeof fetch = fetch,
): EdgeHostnames {
  const base = `${API}/zones/${encodeURIComponent(cfg.zoneId)}/custom_hostnames`;
  async function call<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<{ status: number; body: CfEnvelope<T> | null }> {
    const res = await fetchFn(`${base}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as CfEnvelope<T> | null;
    return { status: res.status, body };
  }
  const fail = (r: { status: number; body: CfEnvelope<unknown> | null }) =>
    new EdgeError(
      r.status,
      (r.body?.errors ?? []).map((e) => e.code),
    );
  const view = (h: CfHostname): EdgeHostname => ({ id: h.id, status: edgeStatusOf(h) });

  return {
    async create(hostname) {
      const r = await call<CfHostname>("", {
        method: "POST",
        body: JSON.stringify({ hostname, ssl: { method: "http", type: "dv" } }),
      });
      if (!r.body?.success || !r.body.result) throw fail(r);
      return view(r.body.result);
    },
    async get(id) {
      const r = await call<CfHostname>(`/${encodeURIComponent(id)}`);
      if (r.status === 404) return null;
      if (!r.body?.success || !r.body.result) throw fail(r);
      return view(r.body.result);
    },
    async remove(id) {
      const r = await call<{ id: string }>(`/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (r.status === 404 || r.body?.success) return;
      throw fail(r);
    },
  };
}

/** The edge for this environment, or null when Cloudflare for SaaS isn't configured. */
export function edgeHostnames(): EdgeHostnames | null {
  const cfg = cloudflareSaas();
  return cfg ? cloudflareHostnames(cfg) : null;
}
