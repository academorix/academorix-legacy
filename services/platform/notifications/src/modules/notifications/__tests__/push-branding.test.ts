import { describe, expect, it } from "vitest";

import { brandPush } from "../services/channels.service";
import { pushLabelFor, type AcademyInfo } from "../services/core.service";

/*
 * Spec 057 V.18: a member of two or more academies sees which academy a push is from — iOS in
 * the subtitle, Android / browser as a "<Short name> · " title prefix. One academy, or the
 * academy turned `branding.push.academyName` off: the title stays as written.
 */

const academy = (over: Partial<AcademyInfo> = {}): AcademyInfo => ({
  name: "Harbour Lions Football Academy",
  logoUrl: null,
  defaultLocale: "en",
  shortName: "Harbour Lions",
  pushAcademyName: true,
  ...over,
});

describe("push academy label (V.18)", () => {
  it("labels only members of 2+ academies", () => {
    expect(pushLabelFor(academy(), true)).toBe("Harbour Lions");
    expect(pushLabelFor(academy(), false)).toBeNull();
  });

  it("honours branding.push.academyName = false", () => {
    expect(pushLabelFor(academy({ pushAcademyName: false }), true)).toBeNull();
  });

  it("no name to show = no label", () => {
    expect(pushLabelFor(academy({ shortName: "  " }), true)).toBeNull();
    expect(pushLabelFor(academy({ shortName: null }), true)).toBeNull();
  });

  it("iOS gets a subtitle, Android and web a title prefix", () => {
    expect(brandPush("Session moved", "Harbour Lions", "ios")).toEqual({
      title: "Session moved",
      subtitle: "Harbour Lions",
    });
    expect(brandPush("Session moved", "Harbour Lions", "android")).toEqual({
      title: "Harbour Lions · Session moved",
    });
    expect(brandPush("Session moved", "Harbour Lions", "web")).toEqual({
      title: "Harbour Lions · Session moved",
    });
  });

  it("without a label the title is unchanged on every platform", () => {
    for (const p of ["ios", "android", "web", undefined])
      expect(brandPush("Session moved", null, p)).toEqual({ title: "Session moved" });
  });
});
