import type { Idempotent, IsoDate, IsoDateTime, OfficialRef } from "./common";

/*
 * ADD A CONNECTION (board CcConnections, the "Add a connection" button): another system or
 * partner the authority asks to connect, beside the built-in cards. Adding one is asking: the
 * connection is `asked` until the other system answers (the server's clock; the fixture simulates
 * the answer), then `connected`, `failing` or `expired`; `testConnection` checks it again
 * (`testing`, then its result). A connection is a check against another system on a date, never a
 * live claim about it, and carries no child. Needs the right to change settings; a line of the
 * audit log.
 *
 * States and transitions (the server moves them; a screen only reads and polls):
 *
 *   not_connected --addConnection--> asked --other system answers--> connected | failing | expired
 *   connected | failing | expired --testConnection--> testing --result--> connected | failing | expired
 *   expired --reconnectConnection--> asked --other system answers--> connected | failing | expired
 *
 * (`not_connected` is only what a connection added before the states existed reads as, never a
 * state a new one has.) `expired`: the other system's agreement ran out; a test cannot make it
 * `connected` until it is renewed.
 */

export type ConnectionState =
  | "not_connected"
  | "asked"
  | "testing"
  | "connected"
  | "failing"
  | "expired";

/** How the system takes part: checked by date, sent counts, or an academy-style file it sends. */
export type CustomConnectionMode = "check" | "counts" | "file";

export interface CustomConnection {
  id: string;
  /** The other system's own name, in the words of the official who added it. */
  name: string;
  /** What it checks or what is sent, one sentence. */
  purpose: string;
  mode: CustomConnectionMode;
  status: ConnectionState;
  askedOn: IsoDate;
  /** While `asked`: when the other system is expected to answer. */
  answerDue?: IsoDateTime;
  /** The last test's time and result, or none yet. */
  lastTest?: { at: IsoDateTime; passed: boolean };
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
  can: { add: boolean; test: boolean };
  /** While a connection is `asked` or `testing`: seconds to wait before reading again (a poll hint). */
  retryAfterSeconds?: number;
}

export interface AddConnectionInput extends Idempotent {
  name: string;
  purpose: string;
  mode: CustomConnectionMode;
}

export interface TestConnectionInput extends Idempotent {
  id: string;
}

export interface ReconnectConnectionInput extends Idempotent {
  id: string;
}

export interface DisconnectConnectionInput extends Idempotent {
  id: string;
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
  /**
   * Checks the connection now: it is `testing` until the server's clock says the result is in,
   * then `connected`, `failing` or `expired`. Needs `can.manageSettings`. `not_found` for an id that
   * is not an added connection; `failed_precondition`: `not_answered` (still `asked`),
   * `already_testing`, `not_connected`. A line of the audit log.
   */
  testConnection(input: TestConnectionInput): Promise<CustomConnection>;
  /**
   * Asks the other system to renew an `expired` connection: it is `asked` again until the other system
   * answers (the server's clock), then `connected`, `failing` or `expired`. Nothing is called until it
   * answers. Needs `can.manageSettings`. `not_found` for an id that is not an added connection;
   * `failed_precondition` with reason `not_expired` for a connection in any other state. A line of the
   * audit log.
   */
  reconnectConnection(input: ReconnectConnectionInput): Promise<CustomConnection>;
  /**
   * Disconnects and forgets an added connection, whatever its state: nothing is called on the other system
   * and what it sent before stays in the audit log. It frees a place under `options.maxConnections`.
   * Needs `can.manageSettings`. `not_found` for an id that is not an added connection. A line of the
   * audit log. Answers the id.
   */
  disconnectConnection(input: DisconnectConnectionInput): Promise<{ id: string }>;
}
