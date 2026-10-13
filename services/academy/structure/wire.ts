import type { Iso, IsoDate } from "@academorix/domain";

// API wire types use plain strings for Encore compatibility

// --- Organizations ---

export interface OrganizationWire {
  scopeId: string;
  name: string;
  isDefault: boolean;
  canManage: boolean;
}

// --- Regions ---

export interface RegionWire {
  id: string;
  name: string;
  currency: string;
  taxRate: number;
  countries: string[];
  canManage: boolean;
}

// --- Branches ---

export interface BranchWire {
  scopeId: string;
  organizationScopeId: string;
  regionId: string;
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
  teamId: string;
  scopeId: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  capacity: number;
  enrolled: number;
  seasonId: string | null;
  status: string;
}

// --- Seasons ---

export interface SeasonWire {
  id: string;
  organizationScopeId: string;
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
  id: string;
  seasonId: string;
  teamId: string | null;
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
  id: string;
  seasonId: string;
  ageGroup: string;
  cutoff: IsoDate;
  minAge: number | null;
  maxAge: number;
  canManage: boolean;
}

// --- Structure tree ---

export interface StructureNodeWire {
  scopeId: string;
  scopePath: string;
  type: string; // academy | organization | branch | team
  name: string;
  status: string;
  children: StructureNodeWire[];
}
