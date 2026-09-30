import type { Id, Iso, IsoDate } from "@academorix/domain";

// --- Organizations ---

export interface OrganizationWire {
  scopeId: Id<"scope">;
  name: string;
  isDefault: boolean;
  canManage: boolean;
}

// --- Regions ---

export interface RegionWire {
  id: Id<"region">;
  name: string;
  currency: string;
  taxRate: number;
  countries: string[];
  canManage: boolean;
}

// --- Branches ---

export interface BranchWire {
  scopeId: Id<"scope">;
  organizationScopeId: Id<"scope">;
  regionId: Id<"region">;
  name: string;
  address: string;
  city: string;
  sports: string[];
  capacity: number | null;
  facilities: string[];
  canManage: boolean;
  blockedReason: string | null;
}

export interface BranchDetailWire extends BranchWire {
  teams: TeamSummaryWire[];
}

export interface TeamSummaryWire {
  teamId: Id<"team">;
  scopeId: Id<"scope">;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  capacity: number;
  enrolled: number;
  seasonId: Id<"season"> | null;
  status: string;
}

// --- Seasons ---

export interface SeasonWire {
  id: Id<"season">;
  organizationScopeId: Id<"scope">;
  name: string;
  status: string;
  startsOn: IsoDate;
  endsOn: IsoDate;
  ageCutoff: IsoDate;
  canManage: boolean;
}

export interface SeasonDetailWire extends SeasonWire {
  windows: RegistrationWindowWire[];
  ageRules: AgeRuleWire[];
  teams: TeamSummaryWire[];
  allowedTransitions: string[];
  blockedReasons: Record<string, string | null>;
}

// --- Registration windows ---

export interface RegistrationWindowWire {
  id: Id<"window">;
  seasonId: Id<"season">;
  teamId: Id<"team"> | null;
  name: string;
  opensAt: Iso;
  closesAt: Iso;
  capacity: number | null;
  registered: number;
  scope: string;
  state: string; // scheduled | open | full | closed
  canManage: boolean;
  blockedReason: string | null;
}

// --- Age rules ---

export interface AgeRuleWire {
  id: Id<"agerule">;
  seasonId: Id<"season">;
  ageGroup: string;
  cutoff: IsoDate;
  minAge: number | null;
  maxAge: number;
  canManage: boolean;
}

// --- Structure tree ---

export interface StructureNodeWire {
  scopeId: Id<"scope">;
  scopePath: string;
  type: string; // academy | organization | branch | team
  name: string;
  status: string;
  children: StructureNodeWire[];
}
