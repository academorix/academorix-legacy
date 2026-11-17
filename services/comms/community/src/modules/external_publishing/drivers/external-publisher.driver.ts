// Academorix file contract:
// Purpose: Defines the ExternalPublisher interface and its text-only channel and failure types.
// Boundary: what external-publisher.driver declares and nothing the rest of the external_publishing module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import type { CommunityExternalMode } from "@academorix/domain";

/*
 * The external publisher interface (decisions.md CD-22): sending one post's text to the
 * academy's own public social channels through a scheduling tool. Buffer is the provider
 * (`buffer.ts`); the fake (`fake.ts`) stands in under test and on a developer's machine.
 *
 * Text only. A provider needs a public, unsigned, long-lived link to fetch a photo or a clip,
 * and the community never creates one (no public or unsigned URL of a child's image), so media
 * is not part of this interface at all.
 *
 * The access token is the academy's own, passed in per call and never kept by a provider,
 * logged or put in an error.
 */

export interface ExternalChannel {
  /** The provider's channel id. */
  id: string;
  /** The academy's own public name on that channel. */
  name: string;
  /** instagram | facebook | linkedin | … (the provider's word). */
  service: string;
  /** False when the provider says it can't post there now (disconnected or locked). */
  usable: boolean;
}

export type ExternalPublishFailure = "unauthorized" | "rate_limited" | "rejected" | "unavailable";

/**
 * A provider failure as a code only: the provider's own message never travels with it.
 * `outcomeUnknown` says the request left but no answer came back (a timeout, a dropped
 * connection, a 5xx): the provider may have taken the post. A send that ends this way is recorded
 * as `unconfirmed`, never `failed`, so a consent withdrawal still reaches it.
 */
export class ExternalPublishError extends Error {
  constructor(
    readonly code: ExternalPublishFailure,
    readonly outcomeUnknown = false,
  ) {
    super(`external publisher: ${code}`);
    this.name = "ExternalPublishError";
  }
}

/** Shown when a send was not answered: the text may be in Buffer already. */
export const EXTERNAL_UNCONFIRMED_TEXT =
  "Buffer did not confirm this post. It may be there already: check Buffer before sending it again.";

/** The fixed sentence shown for each failure (no provider text, no post text, no token). */
export const EXTERNAL_FAILURE_TEXT: Record<ExternalPublishFailure, string> = {
  unauthorized: "Buffer refused the academy's access token. Replace it in the community settings.",
  rate_limited: "Buffer is receiving too many requests. Try again in a few minutes.",
  rejected: "Buffer did not accept this post for that channel.",
  unavailable: "Buffer can't be reached right now. Try again.",
};

export interface ExternalPublisher {
  /** The key stored on rows (`buffer` | `fake`). */
  readonly key: string;
  /** The channels the token's account can post to. */
  channels(token: string): Promise<ExternalChannel[]>;
  /** Hand one post's text to one channel: as a draft, or into the channel's queue. */
  publish(
    token: string,
    input: { channelId: string; text: string; mode: CommunityExternalMode },
  ): Promise<{ externalRef: string }>;
}
