import type { AccessRole } from "./access";
import type { Idempotent, IsoDate, IsoDateTime, OfficialRef, Revisioned } from "./common";
import type { AuthorityReach } from "./session";
import type { DirectoryField } from "./settings";

/*
 * DIRECTORY (section 4, SETTINGS): the authority's single sign-on connection, as calls
 * (identity: `GET` and `PUT /authority/sso`). The authority's IT team connects its own provider (SAML
 * or OpenID Connect), says which attribute carries email, name and groups and which group gives which
 * role and reach, verifies the domains the connection covers, tests the sign-in without signing anyone
 * in, and switches SCIM provisioning on.
 *
 * - **No personal data and no secret in an answer.** A test answers shapes ("an e-mail address"),
 *   counts and group names; never a person's value. The SAML certificate is shown by its
 *   fingerprint ending, its end date and the days left; the OIDC client secret is write-only (an answer
 *   says only that one is set); the SCIM token is shown once, when it is made. Oversight never asks a
 *   directory for a national identity number, a phone number or a photo: a mapping for one is refused.
 * - **Single sign-on and SCIM never make an administrator.** A group gives a role and a reach, never
 *   administration, and neither sign-in, a just-in-time account, a group sync nor SCIM changes an
 *   administrator or lifts a suspension (`ProvisioningStatus.last.skipped`).
 * - Needs `can.manageSettings`. Every write is a line of the audit log and of the security log.
 */

export type DirectoryProtocol = "saml" | "oidc";

/** Which attribute of the provider carries each field Oversight reads (`mail`, `displayName`, `groups`). */
export interface DirectoryAttributeMap {
  email: string;
  name: string;
  groups: string;
}

export interface DirectoryGroupMapping {
  /** The provider's group name, exactly as the provider sends it. */
  group: string;
  role: AccessRole;
  /** The reach the group gives (what `resolveReach` takes), never administration. */
  reach: AuthorityReach;
}

/** One saved mapping, with how many people the group has now and whether it gives a role that needs two administrators. */
export interface DirectoryGroupRow extends DirectoryGroupMapping {
  people: number;
  twoAdministrators: boolean;
}

/** A domain the connection covers: an address at it signs in through the provider. */
export interface DirectoryDomain {
  domain: string;
  status: "pending" | "verified";
  /** The DNS record to add while `pending`; `null` once verified. */
  record: { type: "TXT"; name: string; value: string } | null;
  verifiedAt: IsoDateTime | null;
}

export interface DirectoryConnection {
  /** Changes on every save. Send it back with `saveDirectoryConnection`. */
  revision: string;
  /** `configured`: saved and its last test passed (or none yet); `failing`: its last test failed. */
  status: "configured" | "failing";
  protocol: DirectoryProtocol;
  /** The provider's own name, as the authority wants it on the button. */
  label: string;
  /** The SAML provider, or `null` for OpenID Connect. */
  saml: {
    entityId: string;
    signInUrl: string;
    /** By fingerprint ending, end date and days left only; the certificate itself is public material kept server side. */
    certificate: {
      subject: string;
      fingerprintEnding: string;
      validTo: IsoDate;
      daysLeft: number;
    };
  } | null;
  /** The OpenID Connect provider, or `null` for SAML. The secret is write-only. */
  oidc: { issuer: string; clientId: string; clientSecretSet: boolean } | null;
  /** What the provider's IT team needs from Oversight (the service provider's side). */
  serviceProvider: { entityId: string; acsUrl: string; metadataUrl: string };
  attributeMap: DirectoryAttributeMap;
  /** Accounts are made at first sign-in (never an administrator, and only for a mapped group). */
  jit: boolean;
  /** The mapping, with how many people each group has now and whether it needs two administrators. */
  groupToRole: readonly DirectoryGroupRow[];
  domains: readonly DirectoryDomain[];
  /** The last test, or `null`. */
  lastTest: SignInTestRun | null;
  /** What the form may offer. */
  options: {
    protocols: readonly DirectoryProtocol[];
    fields: readonly { field: keyof DirectoryAttributeMap; optional: boolean }[];
    roles: readonly AccessRole[];
    maxGroups: number;
  };
  can: { manage: boolean };
}

export interface SaveDirectoryConnectionInput extends Idempotent, Revisioned {
  protocol: DirectoryProtocol;
  label: string;
  /**
   * For `saml`, and only then: the provider's entity id, its sign-in address (https) and its public
   * certificate (PEM text, read from a chosen file on the device and never uploaded as a file). `certificate`
   * may be left out to keep the saved one (like `oidc.clientSecret`); the first save of a SAML connection needs one.
   */
  saml?: { entityId: string; signInUrl: string; certificate?: string };
  /** For `oidc`, and only then. `clientSecret` is kept server side and never read back; it may be left out to keep the saved one. */
  oidc?: { issuer: string; clientId: string; clientSecret?: string };
  attributeMap: DirectoryAttributeMap;
  jit: boolean;
  groupToRole: readonly DirectoryGroupMapping[];
}

/** One step of a sign-in test, each passed or not, with the reason when not. */
export type SignInTestStep =
  | {
      step: "reachable";
      passed: boolean;
      /** How long the directory took to answer, in milliseconds. */
      ms?: number;
      reason?: "unreachable" | "timeout";
    }
  | {
      step: "certificate";
      passed: boolean;
      validTo?: IsoDate;
      daysLeft?: number;
      reason?: "expired" | "expires_soon" | "not_found";
    }
  | {
      step: "attributes";
      passed: boolean;
      /** What each mapped attribute held, as a shape, never a value (`email`, `text`, `list:2`). */
      sample: readonly { field: DirectoryField; attribute: string; shape: string }[];
      missing: readonly DirectoryField[];
    }
  | {
      step: "groups";
      passed: boolean;
      /** Groups the directory sent that give a role. */
      mapped: readonly { group: string; role: AccessRole }[];
      /** Groups the directory sent that give no role here. */
      unmapped: readonly string[];
      reason?: "no_group_gives_a_role";
    };

export interface SignInTestRun {
  passed: boolean;
  at: IsoDateTime;
  by: OfficialRef;
  steps: readonly SignInTestStep[];
}

export type ProvisioningRunState = "idle" | "running";

export interface ProvisioningError {
  at: IsoDateTime;
  /** `no_group`: the person has no group that gives a role; the others are the provider's. */
  reason: "no_group" | "duplicate_address" | "missing_attribute";
  /** A reference only (`•••• 4b9e`), never a name or an address. */
  subject: string;
}

export interface ProvisioningStatus {
  /** SCIM 2.0 is switched on (`/scim/v2`, a bearer token shown once when it was made). */
  on: boolean;
  state: ProvisioningRunState;
  /** The last finished sync, or `null` when none. */
  lastSyncAt: IsoDateTime | null;
  everyMinutes: number;
  /** People Oversight holds from the provider. */
  people: number;
  /**
   * What the last sync found. `skipped` counts what the provider asked and Oversight refused: a change to
   * an administrator, and a re-activation of a suspended member (a sync never lifts a suspension).
   */
  last: {
    joiners: number;
    leavers: number;
    changed: number;
    errors: number;
    skipped: { administrators: number; suspended: number };
  } | null;
  errors: readonly ProvisioningError[];
  /** While `running`: when it started and the seconds to ask again after (a poll hint). */
  startedAt?: IsoDateTime;
  retryAfterSeconds?: number;
}

/** What switching SCIM on or off answers. The token is in the answer **once** (withheld from the mutation cache). */
export interface ProvisioningChange {
  status: ProvisioningStatus;
  /** The bearer token of `/scim/v2`, only on the call that made it; its last four characters stay in the settings. */
  token?: string;
}

export interface DirectoryApi {
  /** The authority's single sign-on connection, as saved. `permission_denied` without `can.manageSettings`. */
  getDirectoryConnection(): Promise<DirectoryConnection>;
  /**
   * Saves the connection and answers it (identity: `PUT /authority/sso`). `invalid_argument` with
   * fields `label`, `saml.entityId`, `saml.signInUrl`, `saml.certificate` (a public certificate: a private
   * key is refused; required when no certificate is saved), `oidc.issuer`, `oidc.clientId`, `oidc.clientSecret` (required the first time),
   * `attributeMap` (a field missing, or an attribute that carries a national identity number, a phone
   * number or a photo), `groupToRole` (an unknown role, office, area or sport; too many); `aborted` with
   * reason `stale_revision`. Audited. Asks for a step-up (`security_setting`).
   */
  saveDirectoryConnection(input: SaveDirectoryConnectionInput): Promise<DirectoryConnection>;
  /**
   * Adds, verifies or removes a domain the connection covers (identity: `POST /authority/sso/domains`).
   * `add` answers it `pending` with the DNS record to create; `verify` looks for the record (the demo
   * accepts any domain whose label does not start with `unverified`); `remove` forgets it. `failed_precondition`
   * with reason `domain_taken`, `not_found` for a domain that is not on the list. Audited.
   */
  changeDirectoryDomain(
    input: { action: "add" | "verify" | "remove"; domain: string } & Idempotent,
  ): Promise<DirectoryConnection>;
  /** The status of provisioning: poll while `state` is `running`, by `retryAfterSeconds`. */
  getProvisioningStatus(): Promise<ProvisioningStatus>;
  /**
   * Switches SCIM provisioning on or off (identity: `POST /authority/sso/scim`). Switching on answers
   * the bearer token **once**; switching on again rotates it. SCIM never makes an administrator.
   */
  setProvisioning(input: { enabled: boolean } & Idempotent): Promise<ProvisioningChange>;
  /**
   * Demo stand-in for the provider pushing its changes: starts a sync now. Answers the status with
   * `state: "running"`; it finishes by the server's clock. `failed_precondition` with reason
   * `already_running`. A real server has no such call: the provider pushes (SCIM).
   * @deprecated Demo only (the route table marks it `demoOnly`).
   */
  runProvisioningSync(input: Idempotent): Promise<ProvisioningStatus>;
}
