import type { EntityRef } from "../contracts/entities";
import { useOversightRead } from "./hooks";

/** The summary a drawer shows for one thing. Off while no drawer is open. */
export const useEntity = (ref: EntityRef | null) =>
  useOversightRead("entities", "getEntity", ref ?? { kind: "academy", id: "" }, {
    enabled: ref !== null,
  });
