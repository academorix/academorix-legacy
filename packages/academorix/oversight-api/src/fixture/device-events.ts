import {
  DEVICE_AUDIT_EVENT_FIELDS,
  type DeviceAuditEvent,
  type DeviceEventReceipt,
  type FieldApi,
} from "../contracts/field";
import { ApiError } from "../core/errors";
import { recordAudit } from "./admin-state";
import { LOCAL_NOW } from "./base";
import { notFound } from "./reach";
import type { FixtureRuntime } from "./runtime";

/*
 * The audit events an inspector's device queued while offline (ACA-862, the CTO's ruling of
 * 26 Nov 2026). Today one: the signed-in official discarded another official's sealed items from a
 * shared device (IN-6). The device sends it when it is next online; the server records one audit
 * line with who discarded, the step-up that allowed it, how many, whose and the day. Never an
 * item, its content or a key: only `DEVICE_AUDIT_EVENT_FIELDS` are taken, anything else is
 * `invalid_argument`. Idempotent on `clientEventId`, whatever the idempotency key: a replay answers
 * the first receipt with `recorded: false` and adds no line. The authority is the session's: an
 * actor other than the caller, or an official outside the caller's authority, is `not_found`
 * (the same answer as an id that does not exist). `services/oversight` writes the line through
 * `@academorix/audit` (`inspection.foreign_unsent.discarded`).
 */

const TAKEN = new Set<string>([...DEVICE_AUDIT_EVENT_FIELDS, "idempotencyKey"]);
const MAX_COUNT = 10_000;
const MAX_OFFICIALS = 50;

const invalid = (field: string, message: string) =>
  new ApiError("invalid_argument", message, [{ field, message }]);

/** The event as the device sent it, or `invalid_argument` naming the first field that is wrong. */
function checkedEvent(input: Record<string, unknown>): DeviceAuditEvent {
  for (const name of Object.keys(input))
    if (!TAKEN.has(name))
      throw invalid(name, "A device event carries ids, a count and a day only.");
  const { event, clientEventId, actorId, stepUpId, count, officialIds, deletionDay } = input;
  if (event !== "inspection.foreign_unsent.discarded")
    throw invalid("event", "This kind of device event is not recorded.");
  if (typeof clientEventId !== "string" || !/^dev_[A-Za-z0-9_-]{16,64}$/.test(clientEventId))
    throw invalid("clientEventId", "The event's id is not one a device makes.");
  if (typeof actorId !== "string" || !actorId)
    throw invalid("actorId", "Who discarded is required.");
  if (typeof stepUpId !== "string" || !/^stp_[0-9a-f]{32}$/.test(stepUpId))
    throw invalid("stepUpId", "The step-up's id is not one a device makes.");
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_COUNT)
    throw invalid("count", `How many is a whole number from 1 to ${MAX_COUNT}.`);
  if (
    !Array.isArray(officialIds) ||
    officialIds.length < 1 ||
    officialIds.length > MAX_OFFICIALS ||
    officialIds.length > count ||
    officialIds.some((id) => typeof id !== "string" || !id || id === actorId) ||
    new Set(officialIds).size !== officialIds.length
  )
    throw invalid("officialIds", "Name each other official whose items were discarded, once.");
  if (typeof deletionDay !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(deletionDay))
    throw invalid("deletionDay", "The day they were deleted is required.");
  return {
    event,
    clientEventId,
    actorId,
    stepUpId,
    count,
    officialIds: [...(officialIds as string[])],
    deletionDay,
  };
}

export function deviceEventsFixture(rt: FixtureRuntime): Pick<FieldApi, "reportDeviceEvent"> {
  return {
    reportDeviceEvent: (input) =>
      rt.write("reportDeviceEvent", input.idempotencyKey, (): DeviceEventReceipt => {
        const caller = rt.caller("inspections");
        const { world, official } = caller;
        if (!official.can.conductInspections)
          throw new ApiError("permission_denied", "Your role does not carry out visits.");
        const event = checkedEvent(input as unknown as Record<string, unknown>);
        if (event.actorId !== official.id) throw notFound();
        const store = (rt.state.deviceEvents ??= {});
        const seen = store[event.clientEventId];
        if (seen) {
          if (seen.actorId !== official.id) throw notFound();
          return { clientEventId: event.clientEventId, auditId: seen.auditId, recorded: false };
        }
        for (const id of event.officialIds)
          if (!world.officials.some((o) => o.id === id)) throw notFound();
        const line = recordAudit(rt, caller, LOCAL_NOW, {
          kind: "inspection",
          what: {
            key: "foreign_unsent_discarded",
            params: {
              count: event.count,
              day: event.deletionDay,
              officials: event.officialIds.join(", "),
            },
          },
          reference: event.stepUpId,
        });
        store[event.clientEventId] = { ...event, auditId: line.id };
        return { clientEventId: event.clientEventId, auditId: line.id, recorded: true };
      }),
  };
}
