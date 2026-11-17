import { describe, expect, it } from "vitest";

import { posterHeadline, showIncidentsTile, staffTodayModel, tileLabel } from "./today-model";

const base = {
  requestQueries: 2,
  requestsLoading: false,
  requestCount: 0,
  showIncidents: false,
  incidents: undefined,
  unread: 0,
};

describe("showIncidentsTile", () => {
  it("needs the module on and a manager (the Incidents tab rule)", () => {
    expect(showIncidentsTile(true, true)).toBe(true);
    expect(showIncidentsTile(true, false)).toBe(false);
    expect(showIncidentsTile(false, true)).toBe(false);
  });
});

describe("staffTodayModel: requests", () => {
  it("hides the requests tile and block when no request query is on for the member", () => {
    const m = staffTodayModel({ ...base, requestQueries: 0, requestsLoading: true });
    expect(m.hasRequests).toBe(false);
    expect(m.waiting).toBeUndefined();
  });

  it("carries null while the requests load, so a skeleton shows", () => {
    const m = staffTodayModel({ ...base, requestsLoading: true, requestCount: 3 });
    expect(m.hasRequests).toBe(true);
    expect(m.waiting).toBeNull();
    expect(m.headline).toBe("checking");
  });

  it("counts the requests once loaded, zero included", () => {
    expect(staffTodayModel({ ...base, requestCount: 3 }).waiting).toBe(3);
    expect(staffTodayModel({ ...base, requestCount: 0 }).waiting).toBe(0);
  });
});

describe("staffTodayModel: incidents tile", () => {
  const list = [
    { status: "awaiting_sign_off" as const },
    { status: "disputed" as const },
    { status: "signed_off" as const },
  ];

  it("is hidden (undefined) unless the manager rule holds, even with data", () => {
    expect(staffTodayModel({ ...base, incidents: list }).incidents).toBeUndefined();
  });

  it("shows a skeleton (null) while the list loads", () => {
    expect(staffTodayModel({ ...base, showIncidents: true }).incidents).toBeNull();
  });

  it("counts those not yet signed off", () => {
    expect(staffTodayModel({ ...base, showIncidents: true, incidents: list }).incidents).toBe(2);
    expect(staffTodayModel({ ...base, showIncidents: true, incidents: [] }).incidents).toBe(0);
  });
});

describe("posterHeadline", () => {
  it("says it is checking while requests load", () => {
    expect(posterHeadline({ hasRequests: true, waiting: null, unread: 5 })).toBe("checking");
  });

  it("puts waiting requests before unread alerts", () => {
    expect(posterHeadline({ hasRequests: true, waiting: 2, unread: 5 })).toBe("waiting");
  });

  it("falls to unread alerts when no request waits", () => {
    expect(posterHeadline({ hasRequests: true, waiting: 0, unread: 5 })).toBe("alerts");
    expect(posterHeadline({ hasRequests: false, waiting: null, unread: 1 })).toBe("alerts");
  });

  it("says all clear with nothing waiting and nothing unread (or unread still loading)", () => {
    expect(posterHeadline({ hasRequests: true, waiting: 0, unread: 0 })).toBe("allClear");
    expect(posterHeadline({ hasRequests: false, waiting: null, unread: null })).toBe("allClear");
  });

  it("ignores a stale request count when the member has no request queries", () => {
    expect(posterHeadline({ hasRequests: false, waiting: 4, unread: 0 })).toBe("allClear");
  });
});

describe("tileLabel", () => {
  it("is the bare word while loading, else the count and the word", () => {
    expect(tileLabel(null, "Waiting")).toBe("Waiting");
    expect(tileLabel(0, "Waiting")).toBe("0 Waiting");
    expect(tileLabel(3, "Waiting")).toBe("3 Waiting");
  });
});
