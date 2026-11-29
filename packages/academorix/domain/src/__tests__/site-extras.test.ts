import { describe, expect, it } from "vitest";

import {
  embedLinkProblem,
  isMapLink,
  isSocialPostLink,
  looksLikeEmbedCode,
  parseVideoLink,
  siteScheduleInstant,
  siteScheduleProblem,
  siteScheduleWall,
} from "../site-extras";

describe("scheduled publishing times (Dubai time)", () => {
  it("turns a Dubai date and time into the instant and back", () => {
    const at = siteScheduleInstant("2026-11-16", "08:00")!;
    expect(at.toISOString()).toBe("2026-11-16T04:00:00.000Z");
    expect(siteScheduleWall(at)).toEqual({ date: "2026-11-16", time: "08:00" });
    expect(siteScheduleInstant("2026-02-30", "08:00")).toBeNull();
    expect(siteScheduleInstant("2026-11-16", "24:00")).toBeNull();
  });

  it("refuses past, too soon, too far and part minutes", () => {
    const now = new Date("2026-11-15T10:00:00.000Z");
    expect(siteScheduleProblem(new Date("2026-11-15T10:30:00.000Z"), now)).toBeNull();
    expect(siteScheduleProblem(new Date("2026-11-15T10:01:00.000Z"), now)).not.toBeNull();
    expect(siteScheduleProblem(new Date("2026-11-15T10:30:20.000Z"), now)).not.toBeNull();
    expect(siteScheduleProblem(new Date("2027-03-01T10:00:00.000Z"), now)).not.toBeNull();
  });
});

describe("blocks from other services", () => {
  it("recognises embed code and refuses it with what to paste instead", () => {
    const code = '<iframe src="https://www.youtube.example/embed/abc"></iframe>';
    expect(looksLikeEmbedCode(code)).toBe(true);
    expect(embedLinkProblem("video", code)).toBe(
      "That looks like embed code. Paste the video's own link instead.",
    );
    expect(embedLinkProblem("map", "<script>x</script>")).toBe(
      "That looks like embed code. Paste the link instead.",
    );
  });

  it("reads video, post and map links", () => {
    expect(parseVideoLink("https://youtu.be/dQw4w9WgXcQ")).toEqual({
      service: "youtube",
      id: "dQw4w9WgXcQ",
    });
    expect(parseVideoLink("https://vimeo.com/123456789")).toEqual({
      service: "vimeo",
      id: "123456789",
    });
    expect(parseVideoLink("http://youtu.be/dQw4w9WgXcQ")).toBeNull();
    expect(isSocialPostLink("https://www.instagram.com/p/Cabc123/")).toBe(true);
    expect(isSocialPostLink("https://www.instagram.com/someone")).toBe(false);
    expect(isMapLink("https://maps.app.goo.gl/abc")).toBe(true);
    expect(embedLinkProblem("video", "https://example.com/v")).toBe(
      "Paste a YouTube or Vimeo link.",
    );
    expect(embedLinkProblem("download", "")).toBeNull();
  });
});
