import type {
  AnnouncementPersona,
  DeliveryStatus,
  NotificationCategory,
  NotificationChannel,
} from "@academorix/domain";

import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for `STRUCTURE_ROUTES` (routes-structure.ts), like `routes.fit.ts` → `ROUTE_SERVES`:
 * the wire type each endpoint returns must serve the contract result — every contract field
 * present, with the same kind of value (the wire widens ids and literal unions to strings).
 * A backend change that drops or retypes a field fails `pnpm typecheck` here. Regenerate the
 * client first: `pnpm --filter @academorix/backend gen:client`.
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
type RecordKeys = NotificationCategory | NotificationChannel | AnnouncementPersona | DeliveryStatus;
type Serves<W, C> = [W] extends [Widen<C>] ? true : false;
const fits = <T extends true>(v: T) => v;

type ElementOf<T> = T extends readonly (infer U)[] ? U : never;

export const STRUCTURE_ROUTE_SERVES = {
  adminStructure: fits<Serves<Wire<"tenancy", "adminStructure">, Out<"adminStructure">>>(true),
  adminSeasons: fits<Serves<Wire<"tenancy", "adminSeasons">, Out<"adminSeasons">>>(true),
  adminSeason: fits<Serves<Wire<"tenancy", "adminSeason">, Out<"adminSeason">>>(true),
  createSeason: fits<Serves<Wire<"tenancy", "createSeason">, Out<"createSeason">>>(true),
  updateSeasonStatus:
    fits<Serves<Wire<"tenancy", "updateSeasonStatus">, Out<"updateSeasonStatus">>>(true),
  adminRolloverPreview:
    fits<Serves<Wire<"tenancy", "adminRolloverPreview">, Out<"adminRolloverPreview">>>(true),
  rolloverSeason: fits<Serves<Wire<"tenancy", "rolloverSeason">, Out<"rolloverSeason">>>(true),
  upsertRegistrationWindow:
    fits<Serves<Wire<"tenancy", "upsertRegistrationWindow">, Out<"upsertRegistrationWindow">>>(
      true,
    ),
  upsertAgeRule: fits<Serves<Wire<"tenancy", "upsertAgeRule">, Out<"upsertAgeRule">>>(true),
  adminSports: fits<Serves<Wire<"tenancy", "adminSports">, Out<"adminSports">>>(true),
  setSportEnabled: fits<Serves<Wire<"tenancy", "setSportEnabled">, Out<"setSportEnabled">>>(true),
  setSportTerminology:
    fits<Serves<Wire<"tenancy", "setSportTerminology">, Out<"setSportTerminology">>>(true),
  setSportAttributes:
    fits<Serves<Wire<"tenancy", "setSportAttributes">, Out<"setSportAttributes">>>(true),
  customAttributes:
    fits<Serves<Wire<"structure", "listCustomAttributes">, Out<"customAttributes">>>(true),
  createCustomAttribute:
    fits<Serves<Wire<"structure", "createCustomAttribute">, Out<"createCustomAttribute">>>(true),
  updateCustomAttribute:
    fits<Serves<Wire<"structure", "updateCustomAttribute">, Out<"updateCustomAttribute">>>(true),
  archiveCustomAttribute:
    fits<Serves<Wire<"structure", "archiveCustomAttribute">, Out<"archiveCustomAttribute">>>(true),
  upsertBranch: fits<Serves<Wire<"tenancy", "upsertBranch">, Out<"upsertBranch">>>(true),
  applyOnboardingStructure:
    fits<Serves<Wire<"tenancy", "applyOnboardingStructure">, Out<"applyOnboardingStructure">>>(
      true,
    ),
  adminRegions: fits<Serves<Wire<"tenancy", "adminRegions">, Out<"adminRegions">>>(true),
  saveRegion: fits<Serves<Wire<"tenancy", "saveScopeNode">, Out<"saveRegion">>>(true),
  moveBranchToRegion:
    fits<Serves<Wire<"tenancy", "moveBranchToRegion">, Out<"moveBranchToRegion">>>(true),
  saveBillingRegion:
    fits<Serves<Wire<"tenancy", "saveBillingRegion">, Out<"saveBillingRegion">>>(true),
  archiveRegion: fits<Serves<Wire<"tenancy", "archiveRegion">, Out<"archiveRegion">>>(true),
  updateRegion: fits<Serves<Wire<"tenancy", "updateRegion">, Out<"updateRegion">>>(true),
  branchStaff: fits<Serves<Wire<"tenancy", "branchStaff">, Out<"branchStaff">>>(true),
  saveBranchNotes: fits<Serves<Wire<"tenancy", "saveBranchNotes">, Out<"saveBranchNotes">>>(true),
  adminTeams:
    fits<
      Serves<
        Wire<"tenancy", "adminTeams">["teams"][number],
        Omit<ElementOf<Out<"adminTeams">>, "nextEvent">
      >
    >(true),
  saveTeam: fits<Serves<Wire<"tenancy", "upsertTeam">, Out<"saveTeam">>>(true),
  namingRules: fits<Serves<Wire<"tenancy", "namingRules">, Out<"namingRules">>>(true),
  updateNamingRules:
    fits<Serves<Wire<"tenancy", "updateNamingRules">, Out<"updateNamingRules">>>(true),
  importTeams: fits<Serves<Wire<"tenancy", "importTeams">, Out<"importTeams">>>(true),
  setStaffPhoto: fits<Serves<Wire<"tenancy", "setStaffPhoto">, Out<"setStaffPhoto">>>(true),
  updateStaff: fits<Serves<Wire<"tenancy", "updateStaff">, Out<"updateStaff">>>(true),
  myStaffPhoto: fits<Serves<Wire<"tenancy", "myStaffPhoto">, Out<"myStaffPhoto">>>(true),
  submitMyStaffPhoto:
    fits<Serves<Wire<"tenancy", "submitMyStaffPhoto">, Out<"submitMyStaffPhoto">>>(true),
  removeMyStaffPhoto:
    fits<Serves<Wire<"tenancy", "removeMyStaffPhoto">, Out<"removeMyStaffPhoto">>>(true),
  photosElsewhere: fits<Serves<Wire<"tenancy", "photosElsewhere">, Out<"photosElsewhere">>>(true),
  reuseMyStaffPhoto:
    fits<Serves<Wire<"tenancy", "reuseMyStaffPhoto">, Out<"reuseMyStaffPhoto">>>(true),
  staffPhotoQueue: fits<Serves<Wire<"tenancy", "staffPhotoQueue">, Out<"staffPhotoQueue">>>(true),
  reviewStaffPhoto:
    fits<Serves<Wire<"tenancy", "reviewStaffPhoto">, Out<"reviewStaffPhoto">>>(true),
  staffAssignments:
    fits<Serves<Wire<"tenancy", "staffAssignments">, Out<"staffAssignments">>>(true),
  assignStaff: fits<Serves<Wire<"tenancy", "assignStaff">, Out<"assignStaff">>>(true),
  requestStaffTransfer:
    fits<Serves<Wire<"tenancy", "requestStaffTransfer">, Out<"requestStaffTransfer">>>(true),
  decideStaffTransfer:
    fits<Serves<Wire<"tenancy", "decideStaffTransfer">, Out<"decideStaffTransfer">>>(true),
  staffPhotoLinks: fits<Serves<Wire<"tenancy", "staffPhotoLinks">, Out<"staffPhotoLinks">>>(true),
  adminStaff: fits<Serves<Wire<"tenancy", "adminStaff">["staff"], Out<"adminStaff">>>(true),
  myTeams:
    fits<
      Serves<
        Wire<"tenancy", "myTeams">["teams"][number],
        Omit<ElementOf<Out<"myTeams">>, "nextEvent">
      >
    >(true),
  team: fits<Serves<Wire<"tenancy", "teamDetail">, Omit<Out<"team">, "roster" | "upcoming">>>(true),
  teamRoster:
    fits<Serves<Wire<"people", "teamRosterEntries">["entries"], Out<"team">["roster"]>>(true),
  staffInvites: fits<Serves<Wire<"iam", "staffInvites">, Out<"staffInvites">>>(true),
  createStaffInvite: fits<Serves<Wire<"iam", "createStaffInvite">, Out<"createStaffInvite">>>(true),
  importStaffInvites:
    fits<Serves<Wire<"iam", "importStaffInvites">, Out<"importStaffInvites">>>(true),
  revokeStaffInvite: fits<Serves<Wire<"iam", "revokeStaffInvite">, Out<"revokeStaffInvite">>>(true),
  acceptStaffInvite: fits<Serves<Wire<"iam", "acceptStaffInvite">, Out<"acceptStaffInvite">>>(true),
  exchangeStaffInvite:
    fits<Serves<Omit<Wire<"iam", "exchangeStaffInvite">, "setCookie">, Out<"exchangeStaffInvite">>>(
      true,
    ),
  pendingStaffInvite:
    fits<Serves<Wire<"iam", "pendingStaffInvite">, Out<"pendingStaffInvite">>>(true),
  adminRosters: fits<Serves<Wire<"people", "adminRosters">, Out<"adminRosters">>>(true),
  addToRoster: fits<Serves<Wire<"people", "addToRoster">, Out<"addToRoster">>>(true),
  updateRosterEntry:
    fits<Serves<Wire<"people", "updateRosterEntry">, Out<"updateRosterEntry">>>(true),
  removeFromRoster: fits<Serves<Wire<"people", "removeFromRoster">, Out<"removeFromRoster">>>(true),
  facilities: fits<Serves<Wire<"facilities", "facilities">, Out<"facilities">>>(true),
  setFacilitySettings:
    fits<Serves<Wire<"facilities", "setFacilitySettings">, Out<"setFacilitySettings">>>(true),
  subdivideFacility:
    fits<Serves<Wire<"facilities", "subdivideFacility">["facilities"], Out<"subdivideFacility">>>(
      true,
    ),
  facilityBookings:
    // `customer` is a discriminated union on the contract, one object with optionals on the wire.
    fits<
      Serves<
        Omit<Wire<"facilities", "facilityBookings">["items"][number], "customer">,
        Omit<Out<"facilityBookings">[number], "customer">
      >
    >(true),
  facilityAvailability:
    fits<Serves<Wire<"facilities", "facilityAvailability">["slots"], Out<"facilityAvailability">>>(
      true,
    ),
  myFacilityBookings:
    fits<
      Serves<
        Omit<Wire<"facilities", "myFacilityBookings">["items"][number], "customer">,
        Omit<Out<"myFacilityBookings">[number], "customer">
      >
    >(true),
  facilityDay: fits<Serves<Wire<"facilities", "facilityDay">, Out<"facilityDay">>>(true),
};
