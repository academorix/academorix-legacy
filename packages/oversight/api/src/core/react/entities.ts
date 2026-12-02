import type { EntityRef } from "../../contracts/entities";
import { useOversightRead, useOversightWrite } from "./hooks";

/** The summary a drawer shows for one thing. Off while no drawer is open. */
export const useEntity = (ref: EntityRef | null) =>
  useOversightRead("entities", "getEntity", ref ?? { kind: "academy", id: "" }, {
    enabled: ref !== null,
  });

/**
 * Reminds an academy of a requirement that is its to do. The drawer and the academy's page are
 * asked again, and the audit log shows the reminder.
 */
export const useRemindRequirement = () =>
  useOversightWrite("remindRequirement", ["entities", "academies", "audit"]);
