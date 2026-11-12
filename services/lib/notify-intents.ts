import type { NotificationIntent } from "@academorix/domain";
import { warn } from "encore.dev/log";

import type { AuthData } from "./auth-data";
import { authAs } from "./synthetic-auth";

/*
 * Hand intents to the notifications service from another service's own flow: best effort, after
 * the business transaction committed. A failed hand-off is logged (the error class only, never a
 * recipient or a body) and never fails the action that caused it.
 *
 * Encore attributes a `~encore/clients` call to the service whose file makes it, so the caller
 * passes its own `notifications.emitIntents`:
 *
 *   await sendIntents((r, o) => notifications.emitIntents(r, o), intents, "iam");
 *
 * Inside a request the caller's AuthData (the tenant) travels with the call. From a cron or a
 * subscription there is none: pass `{ tenantId }` and the tenant is set from the event.
 */

interface IntentWireOut {
  category: string;
  kind: string;
  dedupeKey: string;
  recipientUserId: string;
  athleteId?: string | null;
  title: string;
  body: string;
  createdAt?: string;
  channels?: string[];
  data: Record<string, string | number | boolean | null>;
}

export type EmitIntents = (
  req: { intents: IntentWireOut[] },
  opts?: { authData?: AuthData },
) => Promise<unknown>;

export const toWire = (i: NotificationIntent): IntentWireOut => ({
  category: i.category,
  kind: i.kind,
  dedupeKey: i.dedupeKey,
  recipientUserId: i.recipientUserId,
  athleteId: i.athleteId ?? null,
  title: i.title,
  body: i.body,
  createdAt: i.createdAt,
  ...(i.channels ? { channels: [...i.channels] } : {}),
  data: i.data as unknown as Record<string, string | number | boolean | null>,
});

export async function sendIntents(
  emit: EmitIntents,
  intents: readonly NotificationIntent[],
  label: string,
  opts: { tenantId?: string } = {},
): Promise<void> {
  if (intents.length === 0) return;
  try {
    await emit(
      { intents: intents.map(toWire) },
      opts.tenantId
        ? { authData: authAs({ tenantID: opts.tenantId, name: "Notifications hand-off" }) }
        : undefined,
    );
  } catch (e) {
    warn(`${label}: notification hand-off failed`, {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}
