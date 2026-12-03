import { describe, expect, it, vi } from "vitest";

import type { AcademorixClient } from "../../client";
import type { HttpRoute, HttpRoutes, RouteContext } from "../routes";
import { CARE_ROUTES } from "../routes-care";

/*
 * ACA-4042 (CTO ruling, 3 Dec): the medical reads are GETs, and a GET query string carries no free
 * text (URLs land in proxy, CDN and browser logs). The client forwards the session id and the
 * listed `reasonKind` only; anything else a caller passes (an old free-text `reason`) never
 * reaches the wire.
 */

/** A route of the table, or a failed test when it isn't mapped (no non-null assertion). */
function route<K extends keyof AcademorixClient>(table: HttpRoutes, key: K): HttpRoute<K> {
  const r = table[key];
  if (!r) throw new Error(`route ${String(key)} is not mapped`);
  return r;
}

/** The fake context carries only the services these routes call: checked, not cast. */
function isRouteContext(v: unknown): v is RouteContext {
  return typeof v === "object" && v !== null && "enc" in v;
}

function ctx() {
  const medical = {
    medicalProfile: vi.fn(async () => ({})),
    medicalCard: vi.fn(async () => ({})),
  };
  const c: unknown = { enc: { medical }, now: () => 0, tenancyChanged: () => undefined };
  if (!isRouteContext(c)) throw new Error("not a route context");
  return { m: medical, c };
}

/** What an old caller might still send: the listed kind plus a free-text note. */
const sent = {
  eventId: "evt_1",
  reasonKind: "emergency" as const,
  reason: "Court order, see email",
};

describe("medical read routes (ACA-4042)", () => {
  it("are GETs", () => {
    expect(route(CARE_ROUTES, "medicalProfile").endpoint).toBe("GET /medical/profiles/:athleteId");
    expect(route(CARE_ROUTES, "medicalCard").endpoint).toBe("GET /medical/cards/:athleteId");
  });

  it("send the profile read's session and listed reason kind only, never free text", async () => {
    const { m, c } = ctx();
    await route(CARE_ROUTES, "medicalProfile").impl(c)("ath_1", sent);
    expect(m.medicalProfile).toHaveBeenCalledWith("ath_1", {
      eventId: "evt_1",
      reasonKind: "emergency",
    });
  });

  it("send the card read's session and listed reason kind only, never free text", async () => {
    const { m, c } = ctx();
    await route(CARE_ROUTES, "medicalCard").impl(c)("ath_1", sent);
    expect(m.medicalCard).toHaveBeenCalledWith("ath_1", {
      eventId: "evt_1",
      reasonKind: "emergency",
    });
  });

  it("send nothing extra when no reason was picked", async () => {
    const { m, c } = ctx();
    await route(CARE_ROUTES, "medicalCard").impl(c)("ath_1", {});
    expect(m.medicalCard).toHaveBeenCalledWith("ath_1", {});
  });
});
