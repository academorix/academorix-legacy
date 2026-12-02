import { describe, expect, it } from "vitest";

import { FEED_LIMITS, limitedFeedIcs } from "../actions/feeds.action";

/*
 * `GET /feeds/:feedId/:token`: misses are counted per address (a guesser), fetches per feed id
 * (a leaked link being hammered). Valid fetches from one shared address (Google's fetchers)
 * are not limited per address.
 */

// A fresh address per call: the first test spends one address's misses for the whole window, and
// a random pick from a /24 collided with it often enough to fail the suite (1 in ~250 per call).
const run = Math.random().toString(16).slice(2, 6);
let seq = 0;
const ip = () => `2001:db8:${run}::${(++seq).toString(16)}`;
const feed = () => `fed_${Math.random().toString(36).slice(2)}`;
const ICS = "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n";
const miss = async () => null;
const found = async () => ICS;

describe("limitedFeedIcs", () => {
  it("an address that spent its misses is limited, even for a valid feed", async () => {
    const addr = ip();
    const now = Date.now();
    for (let i = 0; i < FEED_LIMITS.missIp.max; i++)
      expect(await limitedFeedIcs(feed(), "x.ics", addr, miss, now)).toBeNull();
    expect(await limitedFeedIcs(feed(), "x.ics", addr, found, now)).toBe("limited");
    expect(await limitedFeedIcs(feed(), "x.ics", ip(), found, now)).toBe(ICS);
  });

  it("one feed is limited past its fetches per window; other feeds are not", async () => {
    const id = feed();
    const now = Date.now();
    for (let i = 0; i < FEED_LIMITS.feed.max; i++)
      expect(await limitedFeedIcs(id, "x.ics", ip(), found, now)).toBe(ICS);
    expect(await limitedFeedIcs(id, "x.ics", ip(), found, now)).toBe("limited");
    expect(await limitedFeedIcs(feed(), "x.ics", ip(), found, now)).toBe(ICS);
  });

  it("valid fetches from one shared address are not limited per address", async () => {
    const addr = ip();
    const now = Date.now();
    for (let i = 0; i < FEED_LIMITS.missIp.max * 2; i++)
      expect(await limitedFeedIcs(feed(), "x.ics", addr, found, now)).toBe(ICS);
  });

  it("a render error is a miss (404), never a 500", async () => {
    const boom = async () => {
      throw new Error("db down");
    };
    expect(await limitedFeedIcs(feed(), "x.ics", ip(), boom)).toBeNull();
  });
});
