import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deepLinkFor, notificationPersona, type Me, type Persona } from "@academorix/domain";
import { beforeEach, describe, expect, it } from "vitest";

import {
  appPathOf,
  clearPendingLink,
  hideInRecents,
  needsPrivacyCover,
  needsSession,
  notificationPath,
  notificationTarget,
  peekPendingLink,
  personaOfPath,
  planNotificationTap,
  rememberLink,
  rememberTap,
  routeFor,
  systemPathFor,
  takePendingTap,
} from "../deep-link.function";

/* Row 15.12 (spec 054 Requirement 10.2): a staff push names its academy and persona. */

const membership = (id: string, personas: Persona[]) => ({
  tenant: { id, name: id, slug: id, logoUrl: null, brandColor: "#123456" },
  personas,
});

const me = {
  activeTenantId: "ten_a",
  personas: ["coach", "staff"] as Persona[],
  memberships: [
    membership("ten_a", ["coach", "staff"]),
    membership("ten_b", ["staff"]),
    membership("ten_c", ["family"]),
  ],
} as unknown as Pick<Me, "activeTenantId" | "personas" | "memberships">;

describe("notificationTarget", () => {
  it("reads the path, academy and persona a staff push sends", () => {
    expect(
      notificationTarget({
        notificationId: "ntf_1",
        deepLink: "/staff/expense/exp_1",
        tenantId: "ten_b",
        persona: "staff",
      }),
    ).toEqual({ path: "/staff/expense/exp_1", tenantId: "ten_b", persona: "staff" });
  });
  it("reads the persona off the path when the push names none", () => {
    expect(notificationTarget({ deepLink: "/staff/approval/refund%3Arfd_1" }).persona).toBe(
      "staff",
    );
    expect(notificationTarget({ deepLink: "/events/evt_1" }).persona).toBeNull();
  });
  it("drops an unknown persona and a malformed academy id", () => {
    const t = notificationTarget({ deepLink: "/events/evt_1", tenantId: "../x", persona: "root" });
    expect(t).toEqual({ path: "/events/evt_1", tenantId: null, persona: null });
  });
  it("opens the inbox for an off-site link whatever else the push says", () => {
    expect(notificationTarget({ deepLink: "https://evil.example", persona: "staff" })).toEqual({
      path: "/notifications",
      tenantId: null,
      persona: null,
    });
  });
});

describe("personaOfPath", () => {
  it("knows each persona's root, not a lookalike prefix", () => {
    expect(personaOfPath("/staff")).toBe("staff");
    expect(personaOfPath("/staff/clearance/ath_1?x=1")).toBe("staff");
    expect(personaOfPath("/coach/today")).toBe("coach");
    expect(personaOfPath("/staffing")).toBeNull();
  });
});

describe("planNotificationTap", () => {
  const target = (over: Partial<Parameters<typeof planNotificationTap>[0]> = {}) => ({
    path: "/staff/expense/exp_1",
    tenantId: "ten_a",
    persona: "staff" as Persona,
    ...over,
  });

  it("switches persona only, in the same academy", () => {
    expect(planNotificationTap(target(), me, "coach")).toEqual({
      tenantId: null,
      persona: "staff",
      path: "/staff/expense/exp_1",
    });
  });
  it("changes nothing when the member is already there", () => {
    expect(planNotificationTap(target(), me, "staff")).toEqual({
      tenantId: null,
      persona: null,
      path: "/staff/expense/exp_1",
    });
  });
  it("switches academy and persona when the push names another academy the member is staff at", () => {
    expect(planNotificationTap(target({ tenantId: "ten_b" }), me, "staff")).toEqual({
      tenantId: "ten_b",
      persona: "staff",
      path: "/staff/expense/exp_1",
    });
  });
  it("opens the inbox for an academy the member left (no switch, no detail)", () => {
    expect(planNotificationTap(target({ tenantId: "ten_gone" }), me, "coach")).toEqual({
      tenantId: null,
      persona: null,
      path: "/notifications",
    });
  });
  it("a staff push for another academy switches first even when the stored personas do not list staff", () => {
    // `staff` is derived for the active academy only, so the membership never lists it (R8 finding):
    // the opener keeps the record only if the persona it lands in is staff (deep-link-runtime.tsx).
    expect(planNotificationTap(target({ tenantId: "ten_c" }), me, "coach")).toEqual({
      tenantId: "ten_c",
      persona: "staff",
      path: "/staff/expense/exp_1",
    });
    const rt = readFileSync(
      join(__dirname, "..", "..", "components", "deep-link-runtime", "deep-link-runtime.tsx"),
      "utf8",
    );
    expect(rt).toContain("plan.persona && landed !== plan.persona");
  });
  it("opens the inbox when the member isn't staff in the current academy", () => {
    const familyOnly = { ...me, personas: ["family"] as Persona[] };
    expect(planNotificationTap(target(), familyOnly, "family").path).toBe("/notifications");
  });
  it("switches academy without a persona for a push that names none", () => {
    expect(
      planNotificationTap({ path: "/events/evt_1", tenantId: "ten_c", persona: null }, me, "coach"),
    ).toEqual({ tenantId: "ten_c", persona: null, path: "/events/evt_1" });
  });
});

describe("the coach's video analysis notice", () => {
  it("names no persona, so a coach-only member lands on the match results in the coach persona", () => {
    const coachOnly = { ...me, personas: ["coach"] as Persona[] };
    for (const kind of ["video_analysis_ready", "video_analysis_failed"]) {
      const link = deepLinkFor({ category: "staff", kind, data: { fixtureId: "fix_1" } });
      expect(link?.mobile).toBe("/match/fix_1/video-results");
      expect(notificationPersona("staff", kind)).toBeNull();
      expect(
        planNotificationTap(
          { path: link!.mobile, tenantId: "ten_a", persona: notificationPersona("staff", kind) },
          coachOnly,
          "coach",
        ),
      ).toEqual({ tenantId: null, persona: null, path: "/match/fix_1/video-results" });
    }
    // Every other staff kind still opens in the staff persona.
    expect(notificationPersona("staff", "expense_paid")).toBe("staff");
  });
});

describe("pending taps", () => {
  it("keeps a signed-out tap once, and drops a stale one", () => {
    const t = { path: "/staff/expense/exp_1", tenantId: "ten_b", persona: "staff" as Persona };
    rememberTap(t, 1_000);
    expect(takePendingTap(2_000)).toEqual(t);
    expect(takePendingTap(2_000)).toBeNull();
    rememberTap(t, 0);
    expect(takePendingTap(11 * 60_000)).toBeNull();
  });
});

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

describe("systemPathFor (review F9)", () => {
  const hiddenAt = (p: string) => (p.startsWith("/community") ? ("community" as const) : null);
  it("sends a link into a module that is off straight to Coming soon", () => {
    expect(systemPathFor("https://academorix.com/community/live/clv_1", hiddenAt)).toBe(
      "/coming-soon?module=community",
    );
    expect(systemPathFor("academorix://community", hiddenAt)).toBe("/coming-soon?module=community");
    expect(systemPathFor("/community/moderation?x=1", hiddenAt)).toBe(
      "/coming-soon?module=community",
    );
  });
  it("leaves every other link as it came", () => {
    expect(systemPathFor("https://academorix.com/events/x", hiddenAt)).toBe(
      "https://academorix.com/events/x",
    );
    expect(systemPathFor("/events/x", hiddenAt)).toBe("/events/x");
    expect(systemPathFor("not a url", hiddenAt)).toBe("not a url");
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
      "/staff/incident/inc_1",
      "/staff/clearance/ath_1",
      "/safety/concern",
      "/safety/session/evt_1",
      "/safety/tracker/ath_1",
      "/staff/pickup",
    ])
      expect(needsPrivacyCover(p, false)).toBe(true);
  });
  it("leaves other screens alone unless the biometric lock is on", () => {
    expect(needsPrivacyCover("/coach", false)).toBe(false);
    expect(needsPrivacyCover("/coach", true)).toBe(true);
  });
});

describe("hideInRecents (the Android recents cover)", () => {
  it("hides a covered screen while signed in, before the app ever leaves", () => {
    expect(hideInRecents("/safety/medical/ath_1", true, false)).toBe(true);
    expect(hideInRecents("/staff/pickup", true, false)).toBe(true);
    expect(hideInRecents("/staff/incident/inc_1", true, false)).toBe(true);
  });
  it("leaves an ordinary screen visible unless the biometric lock or desk cover is on", () => {
    expect(hideInRecents("/coach", true, false)).toBe(false);
    expect(hideInRecents("/coach", true, true)).toBe(true);
  });
  it("hides nothing while signed out (sign-in and public screens hold no special data)", () => {
    expect(hideInRecents("/safety/medical/ath_1", false, false)).toBe(false);
    expect(hideInRecents("/sign-in", false, true)).toBe(false);
  });
  it("the runtime keeps the native flag in step with the cover and clears it on unmount", () => {
    const rt = readFileSync(
      join(__dirname, "../../components/deep-link-runtime/deep-link-runtime.tsx"),
      "utf8",
    );
    expect(rt).toContain('import { setHiddenInRecents } from "@/modules/privacy-screen";');
    expect(rt).toMatch(/hideInRecents\(pathname, signedIn, !!prefs\?\.unlock \|\| coverAll\)/);
    expect(rt).toContain("void setHiddenInRecents(hidden);");
    expect(rt).toContain("useEffect(() => () => void setHiddenInRecents(false), []);");
    expect(rt).not.toContain("shortcut:");
  });
});
