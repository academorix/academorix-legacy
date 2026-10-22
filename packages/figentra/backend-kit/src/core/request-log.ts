/*
 * A logger stamped with who the request runs for (row 14.26): the service name, the tenant and the
 * active scope from AuthData — never from request input. Takes Encore's logger as an argument so the
 * kit stays free of Encore imports: `requestLog(log, "documents", auth).warn("…", { … })`.
 */

import type { FieldLogger, RequestLogAuth } from "#contracts";

export type * from "#contracts";

export function requestLog<L>(
  log: FieldLogger<L>,
  service: string,
  auth: RequestLogAuth | null | undefined,
): L {
  return log.with({
    service,
    tenantID: auth?.tenantID ?? null,
    activeScopePath: auth?.activeScopePath ?? null,
  });
}
