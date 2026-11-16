import type { AccessRole } from "./access";
import type { Idempotent, IsoDate, IsoDateTime, OfficialRef, Revisioned } from "./common";
import type { DirectoryField, DirectoryGroup } from "./settings";

/*
 * DIRECTORY (section 4, SETTINGS): the authority's identity connection, as calls. The authority's
 * IT team connects its own directory (SAML or OpenID Connect), says which attribute carries which
 * field and which directory group gives which role, tests the sign-in without signing anyone in,
 * and watches the provisioning (joiners and leavers) that keeps Oversight's people in step.
 *
 * - **No personal data in a test or a status.** A test answers shapes ("an e-mail address"), counts
 *   and group names; never a person's value. Oversight never asks a directory for a national
 *   identity number, a phone number or a photo: a mapping for one is refused.
 * - Nothing is read from the directory by the browser. The fixture simulates it (no network): a
 *   metadata address with `unreachable` in it does not answer, one with `expired` has an expired
 *   certificate, and a group mapping that names no role fails the group step.
 * - Needs `can.manageSettings`. Every write is a line of the audit log.
 */

export type DirectoryProtocol = "saml" | "oidc";

export interface DirectoryAttribute {
  field: DirectoryField;
  /** The attribute's name in the directory (`mail`, `displayName`, `groups`). */
  attribute: string;
}

export interface DirectoryGroupMapping {
  /** The directory group's name, exactly as the directory sends it. */
  group: string;
  role: AccessRole;
  reach: DirectoryGroup["reach"];
}

export interface DirectoryConnection {
  /** Changes on every save. Send it back with `saveDirectoryConnection`. */
  revision: string;
  /** `configured`: saved and its last test passed (or none yet); `failing`: its last test failed. */
  status: "configured" | "failing";
  protocol: DirectoryProtocol;
  /** Where the directory's metadata comes from: an address, or an uploaded file (`directory_metadata`). */
  metadata: {
    url: string | null;
    file: { fileId: string; name: string } | null;
    readAt: IsoDateTime | null;
    entityId: string;
    signInUrl: string;
  };
  certificate: {
    subject: string;
    fingerprintEnding: string;
    validTo: IsoDate;
    daysLeft: number;
  };
  attributeMapping: readonly (DirectoryAttribute & { optional: boolean })[];
  /** The mapping, with how many people each group has now and whether it needs two administrators. */
  groupToRole: readonly DirectoryGroup[];
  /** The last test, or `null`. */
  lastTest: SignInTestRun | null;
  /** What the form may offer. */
  options: {
    protocols: readonly DirectoryProtocol[];
    fields: readonly { field: DirectoryField; optional: boolean }[];
    roles: readonly AccessRole[];
    maxGroups: number;
  };
  can: { manage: boolean };
}

export interface SaveDirectoryConnectionInput extends Idempotent, Revisioned {
  protocol: DirectoryProtocol;
  /** Exactly one of `metadataUrl` (https) and `metadataFileId` (an upload of purpose `directory_metadata`, clean). */
  metadataUrl?: string;
  metadataFileId?: string;
  /** Every required field once (`unique_id`, `email`, `name`, `groups`); `department` may be left out. */
  attributeMapping: readonly DirectoryAttribute[];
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
  /** `no_group`: the person has no group that gives a role; the others are the directory's. */
  reason: "no_group" | "duplicate_address" | "missing_attribute";
  /** A reference only (`•••• 4b9e`), never a name or an address. */
  subject: string;
}

export interface ProvisioningStatus {
  on: boolean;
  state: ProvisioningRunState;
  /** The last finished sync, or `null` when none. */
  lastSyncAt: IsoDateTime | null;
  everyMinutes: number;
  /** People Oversight holds from the directory. */
  people: number;
  /** What the last sync found. */
  last: { joiners: number; leavers: number; changed: number; errors: number } | null;
  errors: readonly ProvisioningError[];
  /** While `running`: when it started and the seconds to ask again after (a poll hint). */
  startedAt?: IsoDateTime;
  retryAfterSeconds?: number;
}

export interface DirectoryApi {
  /** The authority's identity connection, as saved. `permission_denied` without `can.manageSettings`. */
  getDirectoryConnection(): Promise<DirectoryConnection>;
  /**
   * Saves the connection and answers it. `invalid_argument` with fields `metadataUrl`,
   * `metadataFileId` (exactly one), `attributeMapping` (a required field missing, or an attribute
   * that carries a national identity number, a phone number or a photo), `groupToRole` (an unknown
   * role, office or area; too many); `aborted` with reason `stale_revision`; `not_found` /
   * `invalid_argument` for a file that is not the caller's `directory_metadata`. Audited.
   */
  saveDirectoryConnection(input: SaveDirectoryConnectionInput): Promise<DirectoryConnection>;
  /** The status of provisioning: poll while `state` is `running`, by `retryAfterSeconds`. */
  getProvisioningStatus(): Promise<ProvisioningStatus>;
  /**
   * Starts a sync now. Answers the status with `state: "running"`; it finishes by the server's
   * clock. `failed_precondition` with reason `already_running`.
   */
  runProvisioningSync(input: Idempotent): Promise<ProvisioningStatus>;
}
