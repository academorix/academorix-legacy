/**
 * EPTS metadata XML → the minimal session context we keep. Player identity and
 * physical attributes (name, DOB, height, weight) are deliberately **not**
 * extracted — we already hold what we need (data minimisation). A tolerant tag
 * reader, not a general XML parser: FIFA's EPTS CDF and Footbar's own element
 * names are both accepted, and unknown structure is ignored.
 */

export interface EptsMetadata {
  sessionId: string | null;
  title: string | null;
  startsAt: string | null;
  endsAt: string | null;
  timezone: string | null;
  matchType: string | null;
  position: string | null;
  frameRateHz: number | null;
  /** Column names declared for the tracking / events streams, in order. */
  trackingColumns: string[];
  eventColumns: string[];
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** Text of the first element named any of `names` (case-insensitive, namespace-agnostic). */
function text(xml: string, names: readonly string[]): string | null {
  for (const n of names) {
    const m = new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`, "i").exec(
      xml,
    );
    if (m?.[1] !== undefined) {
      const v = decode(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim();
      if (v) return v;
    }
  }
  return null;
}

function attr(xml: string, element: string, name: string): string | null {
  const m = new RegExp(`<(?:\\w+:)?${element}\\b[^>]*\\b${name}="([^"]*)"`, "i").exec(xml);
  return m?.[1] ? decode(m[1]) : null;
}

/** Column ids inside the first block named `block` (e.g. `<DataFormatSpecification id="tracking">`). */
function columns(xml: string, blockNames: readonly string[]): string[] {
  for (const b of blockNames) {
    const m = new RegExp(
      `<(?:\\w+:)?[\\w]*\\b[^>]*id="${b}"[^>]*>([\\s\\S]*?)</(?:\\w+:)?DataFormatSpecification>`,
      "i",
    ).exec(xml);
    const body = m?.[1];
    if (!body) continue;
    const ids = [
      ...body.matchAll(
        /<(?:\w+:)?(?:Channel|Column|PlayerChannelRef|SplitRegister|StringRegister)\b[^>]*\b(?:id|name|channelId|playerChannelId)="([^"]+)"/gi,
      ),
    ].map((x) => x[1]!);
    if (ids.length) return ids;
  }
  return [];
}

export function parseEptsMetadata(xml: string): EptsMetadata {
  const rate = Number(text(xml, ["FrameRate", "frame_rate", "Frequency"]));
  return {
    sessionId: attr(xml, "Session", "id") ?? text(xml, ["SessionId", "session_id"]),
    title: text(xml, ["Title", "SessionTitle"]),
    startsAt: text(xml, ["Start", "StartTime", "start_date"]),
    endsAt: text(xml, ["Stop", "End", "EndTime", "stop_date"]),
    timezone: text(xml, ["Timezone", "TimeZone"]),
    matchType: text(xml, ["MatchType", "match_type"]),
    position: text(xml, ["PositionPlayed", "Position", "position"]),
    frameRateHz: Number.isFinite(rate) && rate > 0 ? rate : null,
    trackingColumns: columns(xml, ["tracking", "epts-tracking"]),
    eventColumns: columns(xml, ["events", "epts-events"]),
  };
}
