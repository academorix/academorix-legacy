import assert from "node:assert/strict";
import { test } from "node:test";

import type { PortalCase } from "@academorix/oversight-api";

import { academyAppealStatusKey, appealIsOpen, appealOffer } from "../portal-cases.function.ts";

const c = (over: Partial<PortalCase>) =>
  ({ closed: false, appealable: null, appeal: null, ...over }) as PortalCase;
const window = (open: boolean) =>
  ({ step: "warning", issuedOn: "2026-11-01", windowEndsOn: "2026-11-15", open }) as const;

test("an appeal that exists is read, whatever else is true", () => {
  assert.equal(
    appealOffer(c({ appeal: { status: "in_progress", filedOn: "2026-11-02" }, closed: true })),
    "view",
  );
});

test("an open window offers the appeal; a closed one offers a late appeal", () => {
  assert.equal(appealOffer(c({ appealable: window(true) })), "file");
  assert.equal(appealOffer(c({ appealable: window(false) })), "file_late");
});

test("a case with no appealable step, or a closed one with no appeal, offers nothing", () => {
  assert.equal(appealOffer(c({})), "none");
  assert.equal(appealOffer(c({ appealable: window(true), closed: true })), "none");
});

test("an appeal is open until it is decided or declined as late", () => {
  assert.equal(appealIsOpen("late_waiting"), true);
  assert.equal(appealIsOpen("in_progress"), true);
  assert.equal(appealIsOpen("decision_proposed"), true);
  assert.equal(appealIsOpen("decided"), false);
  assert.equal(appealIsOpen("declined_late"), false);
});

test("the academy never reads that a decision waits for confirmation", () => {
  assert.equal(academyAppealStatusKey("decision_proposed"), "in_progress");
  assert.equal(academyAppealStatusKey("decided"), "decided");
});
