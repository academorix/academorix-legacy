import { describe, expect, it } from "vitest";

import {
  cleanSalesLead,
  effectiveStage,
  inviteNoteFor,
  inviteRefusal,
  isManualStage,
  SALES_LEAD_STAGES,
} from "../modules/support/actions/sales-leads-model";
import { toWire, updateSet, type SalesLeadRow } from "../modules/support/actions/sales-leads-wire";

/*
 * ACA-2636: the Ops sales lead rules. A lead is cleaned and bounded before it is stored, moves by
 * hand only between New, Contacted and Demo booked, is Invited only by its invitation and Signed up
 * only when that invitation was redeemed.
 */

const PLANS = ["starter", "pro", "business", "enterprise"];

describe("cleanSalesLead", () => {
  it("a new lead needs an academy name; the rest is trimmed, bounded and normalised", () => {
    expect(cleanSalesLead({}, "create", PLANS)).toEqual({ ok: false, problem: "academy_name" });
    expect(cleanSalesLead({ academyName: "   " }, "create", PLANS)).toEqual({
      ok: false,
      problem: "academy_name",
    });
    const r = cleanSalesLead(
      {
        academyName: "  Dunes   Athletics Club ",
        contactName: "Rashid Al Nuaimi",
        contactRole: " director ",
        email: " Rashid@DunesAthletics.Example ",
        phone: "+971 50 123 4567",
        country: "ae",
        athletes: 300,
        branches: 2,
        source: "website_demo",
        demoAt: "2026-11-16T07:00:00Z",
        plan: "pro",
      },
      "create",
      PLANS,
    );
    expect(r).toEqual({
      ok: true,
      fields: {
        academyName: "Dunes Athletics Club",
        contactName: "Rashid Al Nuaimi",
        contactRole: "director",
        email: "rashid@dunesathletics.example",
        phone: "+971 50 123 4567",
        country: "AE",
        athletes: 300,
        branches: 2,
        source: "website_demo",
        demoAt: "2026-11-16T07:00:00.000Z",
        plan: "pro",
      },
    });
  });

  it("a new lead with no source is `other`; empty text is null", () => {
    expect(cleanSalesLead({ academyName: "Palm Padel", email: "  " }, "create", PLANS)).toEqual({
      ok: true,
      fields: { academyName: "Palm Padel", email: null, source: "other" },
    });
  });

  it("an edit carries only the keys it was sent", () => {
    expect(cleanSalesLead({ phone: null }, "update", PLANS)).toEqual({
      ok: true,
      fields: { phone: null },
    });
    expect(cleanSalesLead({}, "update", PLANS)).toEqual({ ok: true, fields: {} });
  });

  it("refuses what it cannot store safely", () => {
    const bad: [object, string][] = [
      [{ academyName: "x".repeat(121) }, "academy_name"],
      [{ academyName: "Club\u0000" }, "academy_name"],
      [{ academyName: "A", contactName: "y".repeat(121) }, "contact_name"],
      [{ academyName: "A", contactRole: "r".repeat(81) }, "contact_role"],
      [{ academyName: "A", email: "not-an-address" }, "email"],
      [{ academyName: "A", phone: "call me" }, "phone"],
      [{ academyName: "A", country: "UAE" }, "country"],
      [{ academyName: "A", athletes: -1 }, "athletes"],
      [{ academyName: "A", athletes: 1.5 }, "athletes"],
      [{ academyName: "A", branches: 1001 }, "branches"],
      [{ academyName: "A", source: "billboard" }, "source"],
      [{ academyName: "A", demoAt: "next tuesday" }, "demo_at"],
      [{ academyName: "A", plan: "platinum" }, "plan"],
    ];
    for (const [draft, problem] of bad)
      expect(cleanSalesLead(draft, "create", PLANS)).toEqual({ ok: false, problem });
  });
});

describe("stages", () => {
  it("are the board's five columns in funnel order", () => {
    expect(SALES_LEAD_STAGES).toEqual(["new", "contacted", "demo_booked", "invited", "signed_up"]);
  });

  it("only New, Contacted and Demo booked are set by hand", () => {
    expect(["new", "contacted", "demo_booked"].every(isManualStage)).toBe(true);
    expect(isManualStage("invited")).toBe(false);
    expect(isManualStage("signed_up")).toBe(false);
    expect(isManualStage(undefined)).toBe(false);
  });

  it("a redeemed invitation is a sign-up; an unknown word reads as new", () => {
    expect(effectiveStage("invited", "redeemed")).toBe("signed_up");
    expect(effectiveStage("invited", "open")).toBe("invited");
    expect(effectiveStage("invited", "expired")).toBe("invited");
    expect(effectiveStage("invited", null)).toBe("invited");
    expect(effectiveStage("contacted", null)).toBe("contacted");
    expect(effectiveStage("won", null)).toBe("new");
  });
});

describe("inviteRefusal", () => {
  it("needs an address and no open or used invitation", () => {
    expect(inviteRefusal({ email: null, inviteStatus: null })).toBe("no_email");
    expect(inviteRefusal({ email: "a@b.example", inviteStatus: "open" })).toBe("already_invited");
    expect(inviteRefusal({ email: "a@b.example", inviteStatus: "redeemed" })).toBe("signed_up");
    expect(inviteRefusal({ email: "a@b.example", inviteStatus: "expired" })).toBeNull();
    expect(inviteRefusal({ email: "a@b.example", inviteStatus: "revoked" })).toBeNull();
    expect(inviteRefusal({ email: "a@b.example", inviteStatus: null })).toBeNull();
  });

  it("the invite note is the academy name only, cut to the note's limit", () => {
    expect(inviteNoteFor("Dunes Athletics Club")).toBe("Dunes Athletics Club");
    expect(inviteNoteFor("x".repeat(250))).toHaveLength(200);
  });
});

const ROW: SalesLeadRow = {
  id: "0193a8c0-0000-7000-8000-000000000001",
  academy_name: "Dunes Athletics Club",
  contact_name: "Rashid Al Nuaimi",
  contact_role: "director",
  email: "rashid@dunesathletics.example",
  phone: null,
  country: "AE",
  athletes: 300,
  branches: 2,
  source: "website_demo",
  stage: "invited",
  demo_at: new Date("2026-11-16T07:00:00Z"),
  plan: "pro",
  invite_id: "aci_example",
  invited_at: "2026-11-20T10:00:00Z",
  created_by: "0193a8c0-0000-7000-8000-0000000000aa",
  created_at: "2026-11-10T08:15:00Z",
  updated_at: "2026-11-20T10:00:00Z",
  stage_at: "2026-11-20T10:00:00Z",
};

describe("toWire", () => {
  it("public ids, ISO times and the invitation's status from the invite list", () => {
    const w = toWire(ROW, {
      id: "aci_example",
      email: ROW.email,
      note: "Dunes Athletics Club",
      offer: "founding-academies",
      createdBy: "usr_x",
      createdAt: "2026-11-20T10:00:00.000Z",
      expiresAt: "2026-12-04T10:00:00.000Z",
      status: "redeemed",
    });
    expect(w.id).toMatch(/^sld_/);
    expect(w.createdBy).toMatch(/^usr_/);
    expect(w.stage).toBe("signed_up");
    expect(w.demoAt).toBe("2026-11-16T07:00:00.000Z");
    expect(w.invitation).toEqual({
      id: "aci_example",
      status: "redeemed",
      sentAt: "2026-11-20T10:00:00.000Z",
      expiresAt: "2026-12-04T10:00:00.000Z",
      offer: "founding-academies",
    });
  });

  it("an invitation the list no longer holds keeps the stage and has no status", () => {
    const w = toWire(ROW, undefined);
    expect(w.stage).toBe("invited");
    expect(w.invitation?.status).toBeNull();
    expect(
      toWire({ ...ROW, stage: "new", invite_id: null, invited_at: null }, undefined).invitation,
    ).toBeNull();
  });
});

describe("updateSet", () => {
  const NOW = "2026-11-30T12:00:00.000Z";

  it("sets only the fields sent, in column order, and always the update time", () => {
    expect(updateSet({ phone: null, academyName: "Dunes AC" }, null, NOW)).toEqual({
      set: "academy_name = ?, phone = ?, updated_at = ?::timestamptz",
      values: ["Dunes AC", null, NOW],
    });
  });

  it("a stage move drops the old invitation and restarts the age", () => {
    expect(updateSet({ demoAt: NOW }, "demo_booked", NOW)).toEqual({
      set: "demo_at = ?::timestamptz, stage = ?, invite_id = NULL, invited_at = NULL, stage_at = ?::timestamptz, updated_at = ?::timestamptz",
      values: [NOW, "demo_booked", NOW, NOW],
    });
  });
});
