/*
 * AuthData and its parts live in @academorix/backend-kit/auth-data (ACA-385: pure services/platform/service-kit
 * helpers move into the backend kit, no behaviour change). Every service keeps importing them
 * from here. AuthorityPrincipal stays declared here: it is on the wire (identity's authority
 * endpoint), so the generated client keeps naming it lib.AuthorityPrincipal.
 */
import type { AuthData as KitAuthData } from "@academorix/backend-kit/auth-data";

export type {
  ActingFor,
  AiChannelWrite,
  AuthMethod,
  GrantData,
  OperatorSessionInfo,
  SecondFactor,
  SessionRealm,
} from "@academorix/backend-kit/auth-data";

/** An Oversight official's principal: set only by the authHandler from `authority_members`. */
export interface AuthorityPrincipal {
  /** `aut_…` */
  authorityID: string;
  /** The Oversight contract's OfficialRole (`inspector`, `chairman` …). */
  role: string;
  /** May invite and manage the authority's officials and its sign-in settings. */
  admin: boolean;
  /** Sees the whole jurisdiction. */
  allReach: boolean;
  officeIDs: string[];
  areaIDs: string[];
  /** Sports in reach; null = every sport. */
  sports: string[] | null;
}

export type AuthData = KitAuthData<AuthorityPrincipal>;
