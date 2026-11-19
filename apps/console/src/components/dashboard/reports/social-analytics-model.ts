import type { CommunityExternalPublication, CommunityExternalState } from "@academorix/api";

/*
 * Social analytics: counts of what the academy shared to its public social channels, folded
 * from the publications list. Counts only: no post, no text, no publisher's name, no person.
 */

export interface SocialChannelCount {
  channelId: string;
  channelName: string;
  service: string;
  total: number;
  sent: number;
}

export interface SocialSummary {
  total: number;
  /** Out on a channel (sent), as the server states it. */
  sent: number;
  /** Failed or never confirmed: worth a look. */
  needsAttention: number;
  /** Asked to be taken down on the channel (consent withdrawn or post removed). */
  takeDown: number;
  byState: Record<CommunityExternalState, number>;
  byChannel: SocialChannelCount[];
}

type Row = Pick<
  CommunityExternalPublication,
  "channelId" | "channelName" | "channelService" | "state"
>;

export function summariseSocial(rows: readonly Row[]): SocialSummary {
  const byState: Record<CommunityExternalState, number> = {
    sending: 0,
    sent: 0,
    unconfirmed: 0,
    failed: 0,
    consent_withdrawn: 0,
    take_down: 0,
  };
  const channels = new Map<string, SocialChannelCount>();
  for (const r of rows) {
    byState[r.state] += 1;
    const c = channels.get(r.channelId) ?? {
      channelId: r.channelId,
      channelName: r.channelName,
      service: r.channelService,
      total: 0,
      sent: 0,
    };
    c.total += 1;
    if (r.state === "sent") c.sent += 1;
    channels.set(r.channelId, c);
  }
  return {
    total: rows.length,
    sent: byState.sent,
    needsAttention: byState.failed + byState.unconfirmed,
    takeDown: byState.consent_withdrawn + byState.take_down,
    byState,
    byChannel: [...channels.values()].sort(
      (a, b) => b.total - a.total || a.channelName.localeCompare(b.channelName),
    ),
  };
}
