import { APIError, middleware } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { getAuthData } from "~encore/auth";

import { httpStatusOf, routeTemplate, type ApiKeyRequest } from "./api-key-log";
import { coded } from "./errors";
import { FINANCIAL_REFUSAL, FIRST_PARTY_ONLY_REFUSAL, guardDecision } from "./support-access";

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
 *     fails too). The write's own audit event already names both actors (platform/service-kit/audit.ts, 4.2).
 *
 * Tenant, operator and grant come from AuthData (the authHandler), never from the request. The
 * Stripping List is applied where grants become permissions (platform/service-kit/grants.ts), and revoke / expiry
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
  /**
   * ACA-949: report a request an academy API key made, once it was served (the developer request
   * log, support/api-key-requests.ts): method, route template, status and time taken only. Never
   * awaited by the request and never fails it. A service without it records nothing.
   */
  apiKey?(r: ApiKeyRequest): Promise<unknown>;
}

/** Report an API key's served request without holding up or failing the request itself. */
function reportApiKeyRequest(rec: ImpersonationRecorder, r: ApiKeyRequest): void {
  void rec.apiKey?.(r).catch((e: unknown) =>
    warn("api key request not logged", {
      status: r.status,
      error: e instanceof Error ? e.name : "unknown",
    }),
  );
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

/**
 * ACA-3114: a support session reaching a first-party-only endpoint (`FIRST_PARTY_ONLY_TAG`, the
 * press on an outside assistant's approval) is refused with `permission_denied` FIRST, whatever
 * the Support Service does. The refusal is still recorded when the recorder answers (route and
 * `refused:first_party_only`), but a recording that fails is logged and never changes the
 * answer: nothing is served, so nothing is served unrecorded (4.5), and the self-approval rule
 * never hides behind a recording error.
 *
 * @param rec - The service's Support Service recorder.
 * @param route - The refused call's route.
 * @returns Never: always throws the `permission_denied` refusal.
 */
export async function refuseFirstPartyOnly(
  rec: ImpersonationRecorder,
  route: ImpersonatedRoute,
): Promise<never> {
  try {
    const { requestId } = await rec.begin(route);
    await rec.end({ requestId, outcome: "refused:first_party_only" });
  } catch (e) {
    error("support access: first-party-only refusal not recorded (refused anyway)", {
      service: route.service,
      endpoint: route.endpoint,
      error: e instanceof Error ? e.message : String(e),
    });
  }
  throw coded.permissionDenied("support_session_first_party_only", FIRST_PARTY_ONLY_REFUSAL);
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
    // An academy API key the guard lets through: served as usual, then logged (never the guard's
    // other branches: a key is never an operator's session).
    if (decision.kind === "pass" && a?.apiKeyId && rec.apiKey) {
      const started = Date.now();
      let status = 200;
      try {
        return await next(req);
      } catch (e) {
        status = httpStatusOf(e);
        throw e;
      } finally {
        reportApiKeyRequest(rec, {
          method: meta.method,
          route: routeTemplate(meta.path, meta.pathParams),
          status,
          latencyMs: Date.now() - started,
        });
      }
    }
    if (decision.kind === "pass") return next(req);
    if (decision.kind === "not_found") throw coded.notFound("operator_not_in_session", "not found");
    const route: ImpersonatedRoute = {
      service: meta.api.service,
      endpoint: meta.api.endpoint,
      method: meta.method,
      path: meta.path,
    };
    // ACA-3114: the self-approval rule first, never behind the recording below.
    if (decision.kind === "first_party_only") return refuseFirstPartyOnly(rec, route);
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
