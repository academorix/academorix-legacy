import { APIError, middleware } from "encore.dev/api";
import { error } from "encore.dev/log";
import { getAuthData } from "~encore/auth";

import { coded } from "./errors";
import { FINANCIAL_REFUSAL, guardDecision } from "./support-access";

/*
 * The Impersonation Middleware (spec 046). Every tenant-data service mounts it in its
 * encore.service.ts next to `readOnlyGuard`:
 *
 *   middlewares: [readOnlyGuard, impersonationGuard(supportRecorder)]
 *
 * where `supportRecorder` lives in the service's own `support-recorder.ts` (Encore attributes a
 * `~encore/clients` call to the service whose file makes it, exactly like `audit-publish.ts`).
 * For an exposed, authenticated call:
 *
 *   - an Operator outside an Impersonation Session gets `not_found` (criterion 3.5): operator
 *     power never confers tenant access;
 *   - inside a session, a `financial`-tagged endpoint is refused with `failed_precondition`
 *     naming the restriction (3.7), and the refusal is recorded;
 *   - every other call in a session is recorded by the Support Service BEFORE it runs (if that
 *     fails, the call is refused — nothing is served unrecorded, 4.5) and its outcome AFTER it
 *     ran (route, outcome, operator id, member id, grant id — 4.1; if that fails the request
 *     fails too). The write's own audit event already names both actors (lib/audit.ts, 4.2).
 *
 * Tenant, operator and grant come from AuthData (the authHandler), never from the request. The
 * Stripping List is applied where grants become permissions (lib/grants.ts), and revoke / expiry
 * are enforced by the authHandler (≤ 5 s, criterion 2.5), so the middleware only records.
 */

export interface ImpersonatedRoute {
  service: string;
  endpoint: string;
  method: string;
  path: string;
}

/** The Support Service calls a service makes (from its own `support-recorder.ts`). */
export interface ImpersonationRecorder {
  begin(route: ImpersonatedRoute): Promise<{ requestId: string }>;
  end(req: { requestId: string; outcome: string }): Promise<unknown>;
}

async function begin(rec: ImpersonationRecorder, route: ImpersonatedRoute): Promise<string> {
  try {
    return (await rec.begin(route)).requestId;
  } catch (e) {
    error("support access: request not recorded, refusing", {
      service: route.service,
      endpoint: route.endpoint,
      error: e instanceof Error ? e.message : String(e),
    });
    throw APIError.unavailable("support access could not be recorded; try again");
  }
}

async function end(rec: ImpersonationRecorder, requestId: string, outcome: string) {
  try {
    await rec.end({ requestId, outcome });
  } catch (e) {
    error("support access: outcome not recorded", {
      outcome,
      error: e instanceof Error ? e.message : String(e),
    });
    throw APIError.internal("support access could not be recorded");
  }
}

export function impersonationGuard(rec: ImpersonationRecorder) {
  return middleware({ target: { expose: true, auth: true } }, async (req, next) => {
    const meta = req.requestMeta;
    if (meta?.type !== "api-call") return next(req);
    const a = getAuthData();
    const decision = guardDecision({
      operator: a?.operator === true,
      actingFor: a?.actingFor ?? null,
      tags: meta.api.tags,
    });
    if (decision.kind === "pass") return next(req);
    if (decision.kind === "not_found") throw coded.notFound("operator_not_in_session", "not found");
    const route: ImpersonatedRoute = {
      service: meta.api.service,
      endpoint: meta.api.endpoint,
      method: meta.method,
      path: meta.path,
    };
    const requestId = await begin(rec, route);
    if (decision.kind === "financial") {
      await end(rec, requestId, "refused:financial");
      throw coded.failedPrecondition("support_session_financial_refused", FINANCIAL_REFUSAL);
    }
    let resp;
    try {
      resp = await next(req);
    } catch (e) {
      await end(rec, requestId, e instanceof APIError ? `error:${e.code}` : "error:internal");
      throw e;
    }
    await end(rec, requestId, "ok");
    return resp;
  });
}
