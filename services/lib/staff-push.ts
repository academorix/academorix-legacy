import {
  staffIntents,
  type NotificationPayloads,
  type StaffNotificationKind,
} from "@academorix/domain";
import type { AcademorixPermission } from "@academorix/iam";
import { warn } from "encore.dev/log";

/*
 * Staff push (spec 054 B5, Requirement 10): the owning service tells the people who can act on a
 * record that it is waiting for them. Recipients are the holders of the deciding permission
 * through a grant that covers the record's scope (`iam.permissionHolders` with `coversPath`),
 * minus whoever caused it. The copy is kind-only (`staffIntents`): no child's name, no amount,
 * no medical detail; notifications renders it in each recipient's language.
 *
 * The caller passes its own `iam` / `notifications` client calls (bound to the academy):
 * Encore attributes a `~encore/clients` call to the service whose file makes it, so this shared
 * file can't make them. Best effort: the record is the source of truth, a failed hand-off is
 * logged and never fails the write.
 */

export interface StaffIntentWire {
  category: string;
  kind: string;
  dedupeKey: string;
  recipientUserId: string;
  athleteId: string | null;
  title: string;
  body: string;
  createdAt: string;
  data: Record<string, string | number | boolean | null>;
}

export interface StaffPushCalls {
  /** `iam.permissionHolders`, called as the academy. */
  holders(req: {
    permission: string;
    coversPath?: string;
  }): Promise<{ holders: readonly { userId: string; role: string }[] }>;
  /** `notifications.emitIntents`, called as the academy. */
  emit(req: { intents: StaffIntentWire[] }): Promise<unknown>;
}

export interface StaffPushInput<K extends StaffNotificationKind> {
  kind: K;
  /** The record the dedupe key is built on: one push per record per recipient. */
  recordId: string;
  data: NotificationPayloads["staff"][K];
  /** Any of these lets a recipient act (e.g. `expenses.approve_large` over the threshold). */
  permissions: readonly AcademorixPermission[];
  /** The record's scope path; null = holders anywhere in the academy. */
  scopePath: string | null;
  /** Never pushed (the person who submitted or reported it). */
  exceptUserIds?: readonly (string | null | undefined)[];
  at?: string;
}

/** Pure: the recipients — every holder once, minus the excluded people. */
export function staffRecipients(
  lists: readonly (readonly { userId: string }[])[],
  except: readonly (string | null | undefined)[] = [],
): string[] {
  const skip = new Set(except.filter((x): x is string => typeof x === "string"));
  const out = new Set<string>();
  for (const list of lists) for (const h of list) if (!skip.has(h.userId)) out.add(h.userId);
  return [...out];
}

/** Resolve the recipients in the record's scope and hand the intents over. Returns the count. */
export async function pushToStaff<K extends StaffNotificationKind>(
  calls: StaffPushCalls,
  input: StaffPushInput<K>,
): Promise<number> {
  try {
    const lists = await Promise.all(
      input.permissions.map((permission) =>
        calls
          .holders(input.scopePath ? { permission, coversPath: input.scopePath } : { permission })
          .then((r) => r.holders),
      ),
    );
    const intents = staffIntents({
      kind: input.kind,
      recordId: input.recordId,
      data: input.data,
      recipientUserIds: staffRecipients(lists, input.exceptUserIds),
      at: input.at ?? new Date().toISOString(),
    });
    if (intents.length === 0) return 0;
    await calls.emit({
      intents: intents.map((i) => ({
        category: i.category,
        kind: i.kind,
        dedupeKey: i.dedupeKey,
        recipientUserId: i.recipientUserId,
        athleteId: null,
        title: i.title,
        body: i.body,
        createdAt: i.createdAt,
        data: i.data as unknown as Record<string, string | number | boolean | null>,
      })),
    });
    return intents.length;
  } catch (e) {
    warn("staff push hand-off failed", {
      kind: input.kind,
      error: e instanceof Error ? e.message : String(e),
    });
    return 0;
  }
}
