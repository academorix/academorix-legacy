import { beforeEach, describe, expect, it } from "vitest";

import {
  appPathOf,
  clearPendingLink,
  needsPrivacyCover,
  needsSession,
  notificationPath,
  peekPendingLink,
  rememberLink,
  roleBlocked,
  routeFor,
  setLinkPersonas,
} from "./deep-link";

describe("notificationPath", () => {
  it("opens the in-app path a push names", () => {
    expect(notificationPath({ url: "/events/evt_1" })).toBe("/events/evt_1");
  });
  it("reads the deepLink the notifications service sends", () => {
    expect(notificationPath({ notificationId: "ntf_1", deepLink: "/players/ath_1" })).toBe(
      "/players/ath_1",
    );
    expect(notificationPath({ notificationId: "ntf_1", deepLink: null })).toBe("/notifications");
    expect(notificationPath({ deepLink: "//evil.example/x" })).toBe("/notifications");
  });
  it("falls back to the inbox for a missing, absolute or protocol-relative url", () => {
    expect(notificationPath(undefined)).toBe("/notifications");
    expect(notificationPath({})).toBe("/notifications");
    expect(notificationPath({ url: "https://evil.example/x" })).toBe("/notifications");
    expect(notificationPath({ url: "//evil.example/x" })).toBe("/notifications");
    expect(notificationPath({ url: 42 })).toBe("/notifications");
  });
});

describe("routeFor", () => {
  const hiddenAt = (p: string) => (p.startsWith("/wallet") ? ("financeOps" as const) : null);
  it("opens the route when its module is on", () => {
    expect(routeFor("/events/evt_1", hiddenAt)).toBe("/events/evt_1");
  });
  it("opens Coming soon when the module is off, ignoring the query", () => {
    expect(routeFor("/wallet?tab=1", hiddenAt)).toEqual({
      pathname: "/coming-soon",
      params: { module: "financeOps" },
    });
  });
});

describe("roleBlocked", () => {
  it("blocks another role's area for a signed-in member only", () => {
    expect(roleBlocked("/family/payments", ["coach"])).toBe(true);
    expect(roleBlocked("/staff?tab=inbox", ["coach"])).toBe(true);
    expect(roleBlocked("/coach/today", ["coach"])).toBe(false);
    expect(roleBlocked("/events/evt_1", ["coach"])).toBe(false);
    expect(roleBlocked("/family-invites", ["coach"])).toBe(false);
    expect(roleBlocked("/family/payments", null)).toBe(false);
  });
  it("sends routeFor to No access", () => {
    setLinkPersonas(["coach"]);
    expect(routeFor("/family/payments", () => null)).toBe("/no-access");
    setLinkPersonas(null);
  });
});

describe("appPathOf", () => {
  it("reads universal links, custom-scheme links and bare paths", () => {
    expect(appPathOf("https://academorix.com/events/x?y=1")).toBe("/events/x?y=1");
    expect(appPathOf("academorix://events/x")).toBe("/events/x");
    expect(appPathOf("academorix:///events/x")).toBe("/events/x");
    expect(appPathOf("/events/x")).toBe("/events/x");
    expect(appPathOf("//host/x")).toBeNull();
    expect(appPathOf("not a url")).toBeNull();
  });
});

describe("pending link", () => {
  beforeEach(() => clearPendingLink());

  it("remembers only links that need a session", () => {
    expect(needsSession("/s/tok")).toBe(false);
    expect(needsSession("/sign-in")).toBe(false);
    expect(needsSession("/")).toBe(false);
    rememberLink("/join/tok", 0);
    expect(peekPendingLink(0)).toBeNull();
    rememberLink("/events/evt_1", 0);
    expect(peekPendingLink(0)).toBe("/events/evt_1");
  });

  it("forgets a link after ten minutes", () => {
    rememberLink("/events/evt_1", 0);
    expect(peekPendingLink(10 * 60_000)).toBe("/events/evt_1");
    expect(peekPendingLink(10 * 60_000 + 1)).toBeNull();
  });

  it("keeps the latest link and clears on demand", () => {
    rememberLink("/events/a", 0);
    rememberLink("https://academorix.com/teams/b", 1);
    expect(peekPendingLink(1)).toBe("/teams/b");
    clearPendingLink();
    expect(peekPendingLink(1)).toBeNull();
  });
});

describe("needsPrivacyCover", () => {
  it("covers medical, pickup, safeguarding and incident screens", () => {
    for (const p of [
      "/medical/ath_1",
      "/safety/medical/ath_1",
      "/safety/pickup/ath_1",
      "/safety/pickup-person",
      "/safety/incident/inc_1",
      "/safety/incidents",
      "/staff/incidents",
      "/safety/concern",
      "/safety/session/evt_1",
    ])
      expect(needsPrivacyCover(p, false)).toBe(true);
  });
  it("leaves other screens alone unless the biometric lock is on", () => {
    expect(needsPrivacyCover("/coach", false)).toBe(false);
    expect(needsPrivacyCover("/coach", true)).toBe(true);
  });
});
