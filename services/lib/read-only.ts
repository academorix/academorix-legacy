import {
  ACADEMY_CLOSING_REASON,
  PLAN_STATUS_FIELD,
  READ_ONLY_REASON,
  TENANT_STATUS_FIELD,
} from "@academorix/domain";
import { APIError, middleware } from "encore.dev/api";
import { getAuthData } from "~encore/auth";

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
 *   - Endpoints tagged READ_ONLY_EXEMPT stay open: choosing a plan (the way out), cancelling an
 *     academy's closure and the data exports a closing academy must still allow.
 *   - A closing academy (docs/policies/tenant-erasure.md: the 30-day grace period) is read-only
 *     too, with its own refusal (`closingError`, field `tenant_status`), never "Choose a plan".
 *   - Public endpoints (auth: false: sign-up, webhooks) are untouched; identity (account-level:
 *     sessions, switching academies, profile) does not mount the guard.
 */

/** Tag for the few writes that must keep working while an academy is read-only. */
export const READ_ONLY_EXEMPT = "read-only-exempt";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The refusal every write gets while the academy is read-only. */
export function readOnlyError(): APIError {
  return APIError.failedPrecondition(READ_ONLY_REASON).withDetails({
    fields: [{ field: PLAN_STATUS_FIELD, message: "read_only" }],
  });
}

/** The refusal every write gets while the academy is closing (its 30-day grace period). */
export function closingError(): APIError {
  return APIError.failedPrecondition(ACADEMY_CLOSING_REASON).withDetails({
    fields: [{ field: TENANT_STATUS_FIELD, message: "closing" }],
  });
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
 * API keys themselves) or realtime collaboration (presence, live, studio-sync): an academy API
 * key may not call them at all.
 */
export const humanOnly = middleware({ target: { expose: true, auth: true } }, async (req, next) => {
  if (getAuthData()?.method === "api_key")
    throw APIError.permissionDenied("API keys can't use this endpoint");
  return next(req);
});

/** A read-only API key (Settings → Integrations & API) may call GET / HEAD / OPTIONS only. */
export function refusedForReadKey(call: { method: string; access: string | undefined }): boolean {
  return call.access === "read" && !SAFE_METHODS.has(call.method);
}

export const readOnlyGuard = middleware(
  { target: { expose: true, auth: true } },
  async (req, next) => {
    const meta = req.requestMeta;
    if (meta?.type === "api-call") {
      const a = getAuthData();
      if (refusedForReadKey({ method: meta.method, access: a?.apiKeyAccess }))
        throw APIError.permissionDenied("This API key is read-only");
      if (
        refusedWhileReadOnly({
          method: meta.method,
          tags: meta.api.tags,
          readOnly: a?.tenantReadOnly === true,
        })
      )
        throw a?.tenantClosing === true ? closingError() : readOnlyError();
    }
    return next(req);
  },
);
