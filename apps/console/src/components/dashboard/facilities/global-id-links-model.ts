import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * Global ID links, in words (R1-54). A link's state is never only a colour: each state and
 * direction has one plain sentence ("Waiting for the family to decide in the app"), and each
 * sentence says whose move it is. Pure data, so it is tested without React.
 */

export type LinkState = "pending" | "approved" | "declined" | "withdrawn" | "revoked" | "expired";
export type LinkDirection = "sent" | "received";

/** The sentence for a state, seen from this academy's side of the link. */
export const LINK_STATE_WORDS: Readonly<
  Record<LinkDirection, Readonly<Record<LinkState, AcademorixMessageKey>>>
> = {
  received: {
    pending: "console.facilities.globalIdLinks.state.received.pending",
    approved: "console.facilities.globalIdLinks.state.received.approved",
    declined: "console.facilities.globalIdLinks.state.received.declined",
    withdrawn: "console.facilities.globalIdLinks.state.received.withdrawn",
    revoked: "console.facilities.globalIdLinks.state.received.revoked",
    expired: "console.facilities.globalIdLinks.state.received.expired",
  },
  sent: {
    pending: "console.facilities.globalIdLinks.state.sent.pending",
    approved: "console.facilities.globalIdLinks.state.sent.approved",
    declined: "console.facilities.globalIdLinks.state.sent.declined",
    withdrawn: "console.facilities.globalIdLinks.state.sent.withdrawn",
    revoked: "console.facilities.globalIdLinks.state.sent.revoked",
    expired: "console.facilities.globalIdLinks.state.sent.expired",
  },
};

export const linkStateWords = (direction: LinkDirection, status: LinkState) =>
  LINK_STATE_WORDS[direction][status];

/** Counts by state, for the filter and the tab labels. */
export function countByState(links: readonly { status: LinkState }[]): Record<LinkState, number> {
  const out: Record<LinkState, number> = {
    pending: 0,
    approved: 0,
    declined: 0,
    withdrawn: 0,
    revoked: 0,
    expired: 0,
  };
  for (const l of links) out[l.status] += 1;
  return out;
}
