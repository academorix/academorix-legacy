import assert from "node:assert/strict";
import { test } from "node:test";

import type { OperatorSalesLead } from "@academorix/api";

import {
  ageDays,
  EMPTY_LEAD_FORM,
  formOf,
  invitationWord,
  leadChanges,
  leadFormProblem,
  leadInput,
  matchesLead,
  parseLeadsSection,
  recentInvitations,
  SALES_BOARD_STAGES,
  salesBoardColumns,
  salesFigures,
  sendRefusal,
} from "../sales-leads.ts";

/*
 * ACA-2636: the Ops sales board's pure rules (columns, figures, the invitation word, Send invitation
 * refusals and the add / edit form). Fake leads only.
 */

const lead = (o: Partial<OperatorSalesLead> = {}): OperatorSalesLead => ({
  id: "sld_1",
  academyName: "Dunes Athletics Club",
  contactName: "Rashid Al Nuaimi",
  contactRole: "director",
  email: "rashid@dunesathletics.example",
  phone: null,
  country: "AE",
  athletes: 300,
  branches: 2,
  source: "website_demo",
  stage: "new",
  demoAt: null,
  plan: null,
  invitation: null,
  createdBy: "usr_1",
  createdAt: "2026-11-20T08:00:00.000Z",
  updatedAt: "2026-11-20T08:00:00.000Z",
  stageAt: "2026-11-20T08:00:00.000Z",
  ...o,
});

test("the board has the five stages in funnel order, newest lead first", () => {
  assert.deepEqual(SALES_BOARD_STAGES, ["new", "contacted", "demo_booked", "invited", "signed_up"]);
  const cols = salesBoardColumns([
    lead({ id: "sld_a", createdAt: "2026-11-01T00:00:00.000Z" }),
    lead({ id: "sld_b", createdAt: "2026-11-05T00:00:00.000Z" }),
    lead({ id: "sld_c", stage: "invited" }),
  ]);
  assert.deepEqual(
    cols.map((c) => [c.stage, c.leads.map((l) => l.id)]),
    [
      ["new", ["sld_b", "sld_a"]],
      ["contacted", []],
      ["demo_booked", []],
      ["invited", ["sld_c"]],
      ["signed_up", []],
    ],
  );
});

test("figures: open leads, demo requests among them, booked, invited", () => {
  assert.deepEqual(
    salesFigures([
      lead(),
      lead({ source: "referral" }),
      lead({ stage: "demo_booked" }),
      lead({ stage: "invited" }),
      lead({ stage: "signed_up" }),
    ]),
    { open: 4, demoRequests: 3, demoBooked: 1, invited: 1 },
  );
});

test("age in whole days, never negative", () => {
  const now = Date.parse("2026-11-30T12:00:00.000Z");
  assert.equal(ageDays("2026-11-28T11:00:00.000Z", now), 2);
  assert.equal(ageDays("2026-12-01T00:00:00.000Z", now), 0);
  assert.equal(ageDays("not a date", now), 0);
});

test("search finds the academy, the contact, the address and the country", () => {
  const l = lead();
  for (const q of ["dunes", "RASHID", "dunesathletics.example", "ae", ""])
    assert.equal(matchesLead(q, l), true, q);
  assert.equal(matchesLead("falcon", l), false);
});

test("the invitation word and Recent invitations", () => {
  assert.equal(invitationWord("open"), "sent");
  assert.equal(invitationWord(null), "sent");
  assert.equal(invitationWord("redeemed"), "accepted");
  assert.equal(invitationWord("expired"), "expired");
  assert.equal(invitationWord("revoked"), "revoked");
  const inv = (sentAt: string) => ({
    id: "aci",
    status: "open" as const,
    sentAt,
    expiresAt: null,
    offer: null,
  });
  const recent = recentInvitations(
    [
      lead({ id: "sld_a", invitation: inv("2026-11-10T00:00:00.000Z") }),
      lead({ id: "sld_b" }),
      lead({ id: "sld_c", invitation: inv("2026-11-20T00:00:00.000Z") }),
    ],
    5,
  );
  assert.deepEqual(
    recent.map((l) => l.id),
    ["sld_c", "sld_a"],
  );
});

test("Send invitation needs an address and no open or used invitation", () => {
  assert.equal(sendRefusal(lead()), null);
  assert.equal(sendRefusal(lead({ email: null })), "noEmail");
  const open = { id: "aci", status: "open" as const, sentAt: null, expiresAt: null, offer: null };
  assert.equal(sendRefusal(lead({ stage: "invited", invitation: open })), "open");
  assert.equal(
    sendRefusal(lead({ stage: "invited", invitation: { ...open, status: "expired" } })),
    null,
  );
  assert.equal(sendRefusal(lead({ stage: "signed_up" })), "signedUp");
});

test("the form: the first problem, the full input and only the changes on an edit", () => {
  assert.equal(leadFormProblem(EMPTY_LEAD_FORM), "academyName");
  const ok = { ...EMPTY_LEAD_FORM, academyName: " Palm Padel " };
  assert.equal(leadFormProblem(ok), null);
  assert.equal(leadFormProblem({ ...ok, email: "nope" }), "email");
  assert.equal(leadFormProblem({ ...ok, phone: "call me" }), "phone");
  assert.equal(leadFormProblem({ ...ok, athletes: "-3" }), "athletes");
  assert.equal(leadFormProblem({ ...ok, athletes: "100001" }), "athletes");
  assert.equal(leadFormProblem({ ...ok, branches: "2.5" }), "branches");
  assert.equal(leadFormProblem({ ...ok, country: "UAE" }), "country");
  assert.deepEqual(leadInput({ ...ok, country: "ae", athletes: "80", email: " " }), {
    academyName: "Palm Padel",
    contactName: null,
    contactRole: null,
    email: null,
    phone: null,
    country: "AE",
    athletes: 80,
    branches: null,
    source: "website_demo",
    demoAt: null,
    plan: null,
  });
  const l = lead({ demoAt: "2026-11-16T07:00:00.000Z" });
  assert.deepEqual(leadChanges(l, formOf(l)), {});
  assert.deepEqual(leadChanges(l, { ...formOf(l), phone: "+971 50 123 4567", plan: "pro" }), {
    phone: "+971 50 123 4567",
    plan: "pro",
  });
  assert.deepEqual(leadChanges(l, { ...formOf(l), demoAt: "" }), { demoAt: null });
});

test("a saved section word reads back as the sales board unless it is trials", () => {
  assert.equal(parseLeadsSection("trials"), "trials");
  assert.equal(parseLeadsSection("x"), "sales");
  assert.equal(parseLeadsSection(null), "sales");
});
