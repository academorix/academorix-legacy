// API contract types - using plain strings instead of Id<K> for Encore compatibility

// --- Organizations ---

export interface OrganizationWireAPI {
  scopeId: string;
  name: string;
  isDefault: boolean;
  canManage: boolean;
}

// --- Regions ---

export interface RegionWireAPI {
  id: string;
  name: string;
  currency: string;
  taxRate: number;
  countries: string[];
  canManage: boolean;
}

// --- Branches ---

export interface BranchWireAPI {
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

export interface BranchDetailWireAPI extends BranchWireAPI {
  teams: TeamSummaryWireAPI[];
}

export interface TeamSummaryWireAPI {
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

export interface SeasonWireAPI {
  id: string;
  organizationScopeId: string;
  name: string;
  status: string;
  startsOn: string;
  endsOn: string;
  ageCutoff: string;
  canManage: boolean;
}

export interface SeasonDetailWireAPI extends SeasonWireAPI {
  windows: RegistrationWindowWireAPI[];
  ageRules: AgeRuleWireAPI[];
  teams: TeamSummaryWireAPI[];
  allowedTransitions: string[];
  blockedReasons: Record<string, string | null>;
}

// --- Registration windows ---

export interface RegistrationWindowWireAPI {
  id: string;
  seasonId: string;
  teamId: string | null;
  name: string;
  opensAt: string;
  closesAt: string;
  capacity: number | null;
  registered: number;
  scope: string;
  state: string; // scheduled | open | full | closed
  canManage: boolean;
  blockedReason: string | null;
}

// --- Age rules ---

export interface AgeRuleWireAPI {
  id: string;
  seasonId: string;
  ageGroup: string;
  cutoff: string;
  minAge: number | null;
  maxAge: number;
  canManage: boolean;
}

// --- Structure tree ---

export interface StructureNodeWireAPI {
  scopeId: string;
  scopePath: string;
  type: string; // academy | organization | branch | team
  name: string;
  status: string;
  children: StructureNodeWireAPI[];
}
