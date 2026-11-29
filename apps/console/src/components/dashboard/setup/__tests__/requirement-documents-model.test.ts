import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AcademyRequirement } from "@academorix/api";

import {
  canSend,
  orderRequirements,
  referenceProblem,
  sendInput,
  waitingOnAcademy,
} from "../requirement-documents-model";

const r = (id: string, over: Partial<AcademyRequirement>): AcademyRequirement => ({
  id,
  kind: "trade_licence",
  requester: "academorix",
  status: "asked",
  reason: null,
  referenceMasked: null,
  hasDocument: false,
  sentAt: null,
  decidedAt: null,
  createdAt: "2026-11-20T10:00:00.000Z",
  ...over,
});

describe("documents asked of the academy", () => {
  it("the academy answers asked, send-again and rejected ones; not in review or approved", () => {
    assert.equal(canSend("asked"), true);
    assert.equal(canSend("reupload_requested"), true);
    assert.equal(canSend("rejected"), true);
    assert.equal(canSend("in_review"), false);
    assert.equal(canSend("approved"), false);
  });

  it("lists what waits on the academy first, newest first within a status", () => {
    const items = [
      r("a", { status: "approved" }),
      r("b", { status: "in_review" }),
      r("c", { status: "asked", createdAt: "2026-11-01T00:00:00.000Z" }),
      r("d", { status: "rejected" }),
      r("e", { status: "asked", createdAt: "2026-11-25T00:00:00.000Z" }),
      r("f", { status: "reupload_requested" }),
    ];
    assert.deepEqual(
      orderRequirements(items).map((x) => x.id),
      ["e", "c", "f", "d", "b", "a"],
    );
    assert.equal(waitingOnAcademy(items), 4);
    assert.equal(waitingOnAcademy([]), 0);
  });

  it("the reference is optional and follows the server's rule", () => {
    assert.equal(referenceProblem(""), null);
    assert.equal(referenceProblem("   "), null);
    assert.equal(referenceProblem(" CN-12/34.5 "), null);
    assert.equal(referenceProblem("رخصة 123"), null);
    assert.equal(referenceProblem("<script>"), "format");
    assert.equal(referenceProblem("-starts-with-dash"), "format");
    assert.equal(referenceProblem("1".repeat(65)), "format");
  });

  it("a send answers the requirement's kind and requester; a blank reference is left out", () => {
    const req = r("a", { kind: "proof_of_address", requester: "stripe" });
    assert.deepEqual(sendInput(req, "fil_1", "  "), {
      kind: "proof_of_address",
      requester: "stripe",
      fileId: "fil_1",
    });
    assert.deepEqual(sendInput(req, "fil_1", " AB-12 "), {
      kind: "proof_of_address",
      requester: "stripe",
      fileId: "fil_1",
      reference: "AB-12",
    });
  });
});
