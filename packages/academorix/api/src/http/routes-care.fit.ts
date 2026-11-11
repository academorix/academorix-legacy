import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for `CARE_ROUTES` (routes-care.ts): the wire each endpoint returns
 * must serve the contract result — every contract field present, with the same kind of value
 * (the wire widens ids and literal unions to strings). Regenerate the client first:
 * `pnpm --filter @academorix/backend gen:client`.
 */

type Out<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;
type Wire<S extends keyof Client, M extends keyof Client[S]> = Client[S][M] extends (
  ...a: never[]
) => Promise<infer R>
  ? R
  : never;
/** Records keyed by a closed union (categories, channels, personas…) travel as `Record<string, …>`. */
type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends null | undefined
        ? T
        : T extends readonly (infer U)[]
          ? readonly Widen<U>[]
          : T extends object
            ? string extends keyof T
              ? Record<string, Widen<T[keyof T]>>
              : [keyof T] extends [string]
                ? IsClosedRecord<T> extends true
                  ? Record<string, Widen<T[keyof T]>>
                  : { [K in keyof T]: Widen<T[K]> }
                : { [K in keyof T]: Widen<T[K]> }
            : T;
/** A record whose keys are a union of many literals with one value type (e.g. per category). */
type IsClosedRecord<T> = [keyof T] extends [RecordKeys] ? true : false;
type RecordKeys = never;
type Serves<W, C> = [W] extends [Widen<C>] ? true : false;
const fits = <T extends true>(v: T) => v;

export const CARE_ROUTE_SERVES = {
  medicalProfile: fits<Serves<Wire<"medical", "medicalProfile">, Out<"medicalProfile">>>(true),
  updateMedicalProfile:
    fits<Serves<Wire<"medical", "updateMedicalProfile">, Out<"updateMedicalProfile">>>(true),
  medicalCard: fits<Serves<Wire<"medical", "medicalCard">, Out<"medicalCard">>>(true),
  updateMedicalCard:
    fits<Serves<Wire<"medical", "updateMedicalCard">, Out<"updateMedicalCard">>>(true),
  medicalCardPrompts:
    fits<Serves<Wire<"medical", "medicalCardPrompts">, Out<"medicalCardPrompts">>>(true),
  postponeMedicalCardPrompt:
    fits<Serves<Wire<"medical", "postponeMedicalCardPrompt">, Out<"postponeMedicalCardPrompt">>>(
      true,
    ),
  recordClearance: fits<Serves<Wire<"medical", "recordClearance">, Out<"recordClearance">>>(true),
  recordInjury: fits<Serves<Wire<"medical", "recordInjury">, Out<"recordInjury">>>(true),
  addInjuryEntry: fits<Serves<Wire<"medical", "addInjuryEntry">, Out<"addInjuryEntry">>>(true),
  raiseConcern: fits<Serves<Wire<"safety", "raiseConcern">, Out<"raiseConcern">>>(true),
  safeguardingCases:
    fits<Serves<Wire<"safety", "safeguardingCases">, Out<"safeguardingCases">>>(true),
  safeguardingCase: fits<Serves<Wire<"safety", "safeguardingCase">, Out<"safeguardingCase">>>(true),
  caseEvidenceUrl: fits<Serves<Wire<"safety", "caseEvidenceUrl">, Out<"caseEvidenceUrl">>>(true),
  updateSafeguardingCase:
    fits<Serves<Wire<"safety", "updateSafeguardingCase">, Out<"updateSafeguardingCase">>>(true),
  credentialBoard: fits<Serves<Wire<"safety", "credentialBoard">, Out<"credentialBoard">>>(true),
  saveCredential: fits<Serves<Wire<"safety", "saveCredential">, Out<"saveCredential">>>(true),
  resolutionCase: fits<Serves<Wire<"commerce", "resolutionCase">, Out<"resolutionCase">>>(true),
  athleteAttendance:
    fits<Serves<Wire<"reports", "athleteAttendance">, Out<"athleteAttendance">>>(true),
};
