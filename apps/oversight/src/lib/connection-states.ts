import type { ConnectionState, CustomConnection } from "@academorix/oversight-api";

/*
 * The states of a connection the authority added, with no React (the node test runs this file as it is).
 * The server moves them by its clock; the screen reads, polls while one waits and offers the action each
 * state allows:
 *
 *   asked      the other system has not answered: nothing to test or renew, it can be disconnected
 *   testing    a check is running: wait
 *   connected  checked and fine: check again, disconnect
 *   failing    the last check failed: check again, disconnect
 *   expired    the other system's agreement ran out: reconnect (a check cannot connect it), disconnect
 *   not_connected  a connection added before states existed: it can be disconnected
 */

export type AddedTone = "done" | "waiting" | "problem" | "off";

export const addedTone = (status: ConnectionState): AddedTone =>
  status === "connected"
    ? "done"
    : status === "asked" || status === "testing"
      ? "waiting"
      : status === "failing" || status === "expired"
        ? "problem"
        : "off";

/** A connection waits for the other system (asked) or for a check (testing): the list is read again meanwhile. */
export const isWaiting = (connections: readonly CustomConnection[] | undefined): boolean =>
  (connections ?? []).some((c) => c.status === "asked" || c.status === "testing");

export interface AddedActions {
  test: boolean;
  reconnect: boolean;
  disconnect: boolean;
}

/** What a card offers: nothing without the right to change settings; the rest by the state. */
export function addedActions(status: ConnectionState, can: { test: boolean }): AddedActions {
  if (!can.test) return { test: false, reconnect: false, disconnect: false };
  return {
    test: status === "connected" || status === "failing",
    reconnect: status === "expired",
    disconnect: true,
  };
}

/** Whether the connection needs someone: anything that is not connected. */
export const needsAttention = (status: ConnectionState): boolean => status !== "connected";

/** The added connections split for the "Connected" and "Needs attention" views. */
export function splitAdded(connections: readonly CustomConnection[]) {
  return {
    connected: connections.filter((c) => !needsAttention(c.status)),
    needs: connections.filter((c) => needsAttention(c.status)),
  };
}
