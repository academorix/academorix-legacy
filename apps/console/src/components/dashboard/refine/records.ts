import type {
  AdminAthleteRow,
  AdminInvoiceRow,
  AdminSeasonDetail,
  AdminSeasonList,
  AdminSeasonRow,
  AdminSportRow,
  AdminStaffRow,
  AdminStructure,
  AdminTeamRow,
  StructureBranch,
} from "@academorix/api";
import type {
  AgeRule,
  Branch,
  Id,
  IsoDate,
  RegistrationWindow,
  SeasonStatus,
  SportKey,
  Terminology,
  WindowScope,
} from "@academorix/domain";

/*
 * What the console's Refine resources return. Every record carries a flat `id` (Refine's
 * key) next to the read model the API already serves — nothing is reshaped beyond that.
 */

export type AthleteRecord = AdminAthleteRow & { id: Id<"athlete"> };
export type TeamRecord = AdminTeamRow & { id: Id<"team"> };
export type StaffRecord = AdminStaffRow & { id: Id<"staff"> };
export type InvoiceRecord = AdminInvoiceRow;
export type SeasonRecord = AdminSeasonRow & { id: Id<"season"> };
export type SeasonDetailRecord = AdminSeasonDetail & { id: Id<"season"> };
export type BranchRecord = StructureBranch & {
  id: Id<"scope">;
  organizationName: string;
  /** Structural labels + `canManage` for the page around the drawer. */
  structure: AdminStructure;
};
export type WindowRecord = AdminSeasonDetail["windows"][number];
export type AgeRuleRecord = AdminSeasonDetail["ageRules"][number];
export type SportRecord = AdminSportRow & { id: SportKey };

/** Extra fields on list responses (read models carry them next to the rows). */
export type SeasonListMeta = Pick<AdminSeasonList, "organizations" | "canManage">;

// --- write variables -----------------------------------------------------------------

export interface BranchVariables {
  organizationScopeId: Id<"scope">;
  regionId: Id<"region">;
  name: string;
  address: string;
  city: string;
  sports: readonly SportKey[];
  capacity: number | null;
  facilities: readonly string[];
}

export interface SeasonVariables {
  organizationScopeId?: Id<"scope">;
  name: string;
  startsOn: IsoDate;
  endsOn: IsoDate;
  ageCutoff: IsoDate;
}

export interface SeasonStatusVariables {
  status: SeasonStatus;
}

export interface WindowVariables {
  seasonId: Id<"season">;
  name: string;
  opensAt: string;
  closesAt: string;
  capacity: number | null;
  scope: WindowScope;
}

export interface AgeRuleVariables {
  seasonId: Id<"season">;
  ageGroup: string;
  cutoff?: IsoDate;
  minAge: number | null;
  maxAge: number;
}

export type SportVariables =
  | { enabled: boolean }
  | { terminology: Partial<Terminology> }
  | { activeAttributeKeys: readonly string[] };

export type { AgeRule, Branch, RegistrationWindow };
