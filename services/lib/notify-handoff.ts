import { requestLog } from "@academorix/backend-kit/request-log";
import type { NotificationIntent } from "@academorix/domain";
import log from "encore.dev/log";

import type { AuthData } from "./auth-data";
import { toWire, type EmitIntents } from "./notify-intents";
import { authAs } from "./synthetic-auth";

/*
 * The notification hand-off a service writes after its own transaction committed (care/documents
 * wrote it out at api.ts:82): best effort, a failed hand-off is logged and never fails the action
 * that caused it. `sendIntents` (lib/notify-intents.ts) does this for a cron or a subscription;
 * this one also forwards the caller's own AuthData inside a request, and logs through the
 * request logger so the line carries the tenant.
 *
 * Encore attributes a `~encore/clients` call to the service whose file makes it, so the service
 * passes its own `notifications.emitIntents`:
 *
 *   await handOffIntents((r, o) => notifications.emitIntents(r, o), intents,
 *     { service: "documents", as: a });
 *
 * The log line holds the error class only: never a recipient, a title or a body.
 */

export interface HandOffOptions {
  /** The service's name, for the log line. */
  service: string;
  /** Inside a request: the caller's AuthData travels with the call, so the tenant is theirs. */
  as?: AuthData;
  /** From a cron or a subscription: no caller; the tenant comes from the event. */
  tenantId?: string;
  /** Replaces the logger (tests). Receives the message and its fields. */
  warn?: (message: string, fields: Record<string, string>) => void;
}

/** Whose authority the call to notifications runs under, or none. `as` wins over `tenantId`. */
export function handOffAuthority(opts: Pick<HandOffOptions, "as" | "tenantId">): AuthData | null {
  if (opts.as) return opts.as;
  if (opts.tenantId) return authAs({ tenantID: opts.tenantId, name: "Notifications hand-off" });
  return null;
}

/** Returns true when the intents were handed over (or there were none), false when it failed. */
export async function handOffIntents(
  emit: EmitIntents,
  intents: readonly NotificationIntent[],
  opts: HandOffOptions,
): Promise<boolean> {
  if (intents.length === 0) return true;
  const authority = handOffAuthority(opts);
  try {
    await emit({ intents: intents.map(toWire) }, authority ? { authData: authority } : undefined);
    return true;
  } catch (e) {
    const fields = { error: e instanceof Error ? e.constructor.name : "error" };
    const message = `${opts.service}: notification hand-off failed`;
    if (opts.warn) opts.warn(message, fields);
    else requestLog(log, opts.service, authority).warn(message, fields);
    return false;
  }
}
