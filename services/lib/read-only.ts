import {
  PLAN_STATUS_FIELD,
  READ_ONLY_REASON,
  SUSPENDED_REASON,
  TENANT_STATUS_FIELD,
} from "@academorix/domain";
import { APIError, middleware } from "encore.dev/api";
import { getAuthData } from "~encore/auth";

import { coded, withCode } from "./errors";
import { READ_ONLY_AUTH_REASON, refusedForReadOnlyAuth } from "./read-only-auth-rule";

/*
 * Read-only academies (owner decision 2026-10-03). When an academy's 15-day trial ends without a
 * chosen plan, every READ keeps working and every WRITE is refused here — one middleware every
 * tenant-data service mounts in its encore.service.ts — with `failed_precondition`,
 * "Choose a plan to keep working" and one field error `{ field: "plan_status", message:
 * "read_only" }`, which the apps turn into the "Choose plan" prompt. Nothing is deleted.
 *
 *   - Whether the tenant is read-only is resolved once per request by the authHandler
 *     (`AuthData.tenantReadOnly`, from tenancy's plan record) — never from client input.
 *   - A write is any exposed, authenticated call whose method is not GET / HEAD / OPTIONS.
 *     Internal service-to-service calls are not checked here: they run inside a request that
 *     already passed (or was refused at) the edge, or inside system jobs.
 *   - Endpoints tagged READ_ONLY_EXEMPT stay open: choosing a plan (the way out).
 *   - A SUSPENDED academy (a platform operator's decision: tenancy `status = suspended`, read
 *     into `AuthData.tenantStatus`) has every call refused — reads too — with
 *     `failed_precondition` and `{ field: "tenant_status", message: "academy_suspended" }`.
 *     Only the READ_ONLY_EXEMPT ways out (choose a plan, billing portal) stay open; identity
 *     (sign-in, `me`, switching academies) does not mount the guard, so the apps can explain.
 *   - Public endpoints (auth: false: sign-up, webhooks) are untouched; identity (account-level:
 *     sessions, switching academies, profile) does not mount the guard.
 */

/** Tag for the few writes that must keep working while an academy is read-only. */
export const READ_ONLY_EXEMPT = "read-only-exempt";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The refusal every write gets while the academy is read-only. */
export function readOnlyError(): APIError {
  return withCode(
    APIError.failedPrecondition(READ_ONLY_REASON).withDetails({
      fields: [{ field: PLAN_STATUS_FIELD, message: "read_only" }],
    }),
    "academy_read_only",
  );
}

/** The refusal every call gets while the academy is suspended. */
export function suspendedError(): APIError {
  return withCode(
    APIError.failedPrecondition(SUSPENDED_REASON).withDetails({
      fields: [{ field: TENANT_STATUS_FIELD, message: "academy_suspended" }],
    }),
    "academy_suspended",
  );
}

/** Whether a call is refused because the academy is suspended (reads and writes alike). */
export function refusedWhileSuspended(call: {
  tags: readonly string[];
  tenantStatus: string | undefined;
}): boolean {
  return call.tenantStatus === "suspended" && !call.tags.includes(READ_ONLY_EXEMPT);
}

/** Whether a call is a write the read-only state refuses. */
export function refusedWhileReadOnly(call: {
  method: string;
  tags: readonly string[];
  readOnly: boolean;
}): boolean {
  return call.readOnly && !SAFE_METHODS.has(call.method) && !call.tags.includes(READ_ONLY_EXEMPT);
}

/**
 * For services that are a person's own (identity: sessions, switching academies, the account,
 * API keys themselves) or realtime collaboration (presence, live, studio-sync, site-sync): an
 * academy API key may not call them at all.
 */
export const humanOnly = middleware({ target: { expose: true, auth: true } }, async (req, next) => {
  if (getAuthData()?.method === "api_key")
    throw coded.permissionDenied("api_key_not_allowed", "API keys can't use this endpoint");
  return next(req);
});

/** A read-only API key (Settings → Integrations & API) may call GET / HEAD / OPTIONS only. */
export function refusedForReadKey(call: { method: string; access: string | undefined }): boolean {
  return call.access === "read" && !SAFE_METHODS.has(call.method);
}

// --- read-only AuthData (system jobs reading as a member, plan 2026-11-11 C10) -------------------

export {
  isReadOnlyAuth,
  READ_ONLY_AUTH_REASON,
  refusedForReadOnlyAuth,
  WRITES_AS_CALLER,
} from "./read-only-auth-rule";

const methodOf = (req: { requestMeta?: unknown; rawRequest?: { method?: string } }): string => {
  const meta = req.requestMeta as { type?: string; method?: string } | undefined;
  if (meta?.type === "api-call" && meta.method) return meta.method;
  return req.rawRequest?.method ?? "POST";
};

const tagsOf = (req: { requestMeta?: unknown }): string[] =>
  (req.requestMeta as { api?: { tags?: string[] } } | undefined)?.api?.tags ?? [];

/** Every exposed endpoint, every service: a read-only AuthData may only read. */
export const readOnlyAuthExposed = middleware({ target: { expose: true } }, async (req, next) => {
  if (
    refusedForReadOnlyAuth({
      exposed: true,
      method: methodOf(req),
      tags: tagsOf(req),
      auth: getAuthData(),
    })
  )
    throw coded.permissionDenied("read_only_auth", READ_ONLY_AUTH_REASON);
  return next(req);
});

/** Internal endpoints that write as their caller (tagged WRITES_AS_CALLER), every service. */
export const readOnlyAuthInternal = middleware(
  { target: { tags: ["writes-as-caller"] } },
  async (req, next) => {
    if (
      refusedForReadOnlyAuth({
        exposed: false,
        method: methodOf(req),
        tags: tagsOf(req),
        auth: getAuthData(),
      })
    )
      throw coded.permissionDenied("read_only_auth", READ_ONLY_AUTH_REASON);
    return next(req);
  },
);

export const readOnlyGuard = middleware(
  { target: { expose: true, auth: true } },
  async (req, next) => {
    const meta = req.requestMeta;
    if (meta?.type === "api-call") {
      const a = getAuthData();
      if (refusedWhileSuspended({ tags: meta.api.tags, tenantStatus: a?.tenantStatus }))
        throw suspendedError();
      if (refusedForReadKey({ method: meta.method, access: a?.apiKeyAccess }))
        throw coded.permissionDenied("api_key_read_only", "This API key is read-only");
      if (
        refusedWhileReadOnly({
          method: meta.method,
          tags: meta.api.tags,
          readOnly: a?.tenantReadOnly === true,
        })
      )
        throw readOnlyError();
    }
    return next(req);
  },
);

/**
 * Suspension only, for tenant-data services that don't mount `readOnlyGuard` (realtime streams,
 * wallet, OCR, verification): a suspended academy's calls are refused there too, nothing else.
 */
export const suspendedGuard = middleware(
  { target: { expose: true, auth: true } },
  async (req, next) => {
    const meta = req.requestMeta;
    if (
      meta?.type === "api-call" &&
      refusedWhileSuspended({ tags: meta.api.tags, tenantStatus: getAuthData()?.tenantStatus })
    )
      throw suspendedError();
    return next(req);
  },
);
