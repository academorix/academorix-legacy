import type { Idempotent, IsoDate, IsoDateTime, OfficialRef } from "./common";

/*
 * ADD A CONNECTION (board CcConnections, the "Add a connection" button): another system or
 * partner the authority asks to connect, beside the built-in cards. Adding one is asking: the
 * other system has not answered, so the card says "Not connected" and the day it was asked. A
 * connection is a check against another system on a date, never a live claim about it, and
 * carries no child. Needs the right to change settings; a line of the audit log.
 */

/** How the system takes part: checked by date, sent counts, or an academy-style file it sends. */
export type CustomConnectionMode = "check" | "counts" | "file";

export interface CustomConnection {
  id: string;
  /** The other system's own name, in the words of the official who added it. */
  name: string;
  /** What it checks or what is sent, one sentence. */
  purpose: string;
  mode: CustomConnectionMode;
  status: "not_connected";
  askedOn: IsoDate;
  addedBy: OfficialRef;
  addedAt: IsoDateTime;
}

export interface CustomConnectionsView {
  /** Newest first. */
  connections: readonly CustomConnection[];
  options: {
    modes: readonly CustomConnectionMode[];
    nameMax: number;
    purposeMax: number;
    maxConnections: number;
  };
  can: { add: boolean };
}

export interface AddConnectionInput extends Idempotent {
  name: string;
  purpose: string;
  mode: CustomConnectionMode;
}

export interface CustomConnectionsApi {
  /** The connections the authority added. Needs the settings section. */
  listCustomConnections(): Promise<CustomConnectionsView>;
  /**
   * Adds a connection and asks the other system to connect. `permission_denied` without
   * `can.manageSettings`; `invalid_argument` (fields `name`, `purpose`, `mode`);
   * `failed_precondition` with reason `already_added` for a name already used, `too_many` past
   * the limit.
   */
  addConnection(input: AddConnectionInput): Promise<CustomConnection>;
}
