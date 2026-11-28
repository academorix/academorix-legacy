/*
 * The pure half of the support tickets (R1-80): who replied last in a thread, and the one
 * line that says so. The ticket list gives no last author (server gap), so this reads the thread.
 */

export interface ThreadMessage {
  authorKind: "member" | "operator";
  authorName: string;
  createdAt: string;
}

export type LastReply =
  | { kind: "none" }
  | { kind: "support"; at: string }
  | { kind: "member"; at: string; name: string };

/** The newest reply after the opening message (the first entry is the member's own question). */
export function lastReply(messages: readonly ThreadMessage[]): LastReply {
  const replies = messages.slice(1);
  if (replies.length === 0) return { kind: "none" };
  const newest = replies.reduce((a, b) =>
    Date.parse(b.createdAt) >= Date.parse(a.createdAt) ? b : a,
  );
  return newest.authorKind === "operator"
    ? { kind: "support", at: newest.createdAt }
    : { kind: "member", at: newest.createdAt, name: newest.authorName };
}

/** The route a ticket was sent from, shown as the path alone (no query, no origin). */
export function ticketPlace(route: string): string {
  const path = route.split(/[?#]/)[0] ?? "";
  return path.startsWith("/") ? path : `/${path}`;
}
