import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AI_APPROVE_NEXT,
  aiApprovePath,
  aiApprovePending,
  aiApproveSignInPath,
  aiApproveView,
  approvalLinkOf,
  forgetAiApprove,
  rememberAiApprove,
} from "../ai-approve";
import { roleless } from "../session-status.function";

/*
 * ACA-2724: the email approval page's link handling. Only the two values the server issued, in
 * their exact shape, are read, carried through sign-in and kept as a destination; anything else
 * is an invalid link the page never sends.
 */

const c = "ap.AbCdEfGhIjKlMnOpQrStUv";
const s = "A".repeat(43);

describe("approvalLinkOf", () => {
  it("reads exactly the control id and the signature", () => {
    assert.deepEqual(approvalLinkOf(`?c=${c}&s=${s}`), { c, s });
    assert.deepEqual(approvalLinkOf(`s=${s}&c=${c}`), { c, s });
  });

  it("refuses a missing, short, long, foreign or padded value", () => {
    for (const q of [
      "",
      `?c=${c}`,
      `?s=${s}`,
      `?c=ap.short&s=${s}`,
      `?c=${c}x&s=${s}`,
      `?c=${c}&s=${s.slice(1)}`,
      `?c=ax.b0&s=${s}`,
      `?c=${encodeURIComponent(`${c} `)}&s=${s}`,
    ])
      assert.equal(approvalLinkOf(q), null, q);
  });
});

describe("sign-in round trip", () => {
  it("comes back to this exact link and nothing else, never with the signature (ACA-2952)", () => {
    const back = aiApprovePath({ c, s });
    assert.equal(back, `/ai/approve?c=${c}`);
    assert.ok(!(back ?? "").includes(s));
    assert.equal(aiApproveSignInPath({ c, s }), `/sign-in?next=${encodeURIComponent(back ?? "")}`);
    assert.equal(AI_APPROVE_NEXT.test(back ?? ""), true);
    // A next that carries the signature is refused.
    assert.equal(AI_APPROVE_NEXT.test(`/ai/approve?c=${c}&s=${s}`), false);
    assert.equal(AI_APPROVE_NEXT.test(`/ai/approve?c=${c}&s=${s}&x=1`), false);
    assert.equal(AI_APPROVE_NEXT.test(`//evil.example/ai/approve?c=${c}&s=${s}`), false);
    assert.equal(aiApproveSignInPath(null), null);
  });

  it("a family member's session is kept for the page (roleless), by its next", () => {
    assert.equal(roleless("/ai/approve"), true);
    assert.equal(aiApprovePending(`?next=${encodeURIComponent(`/ai/approve?c=${c}`)}`), true);
    assert.equal(aiApprovePending("?next=%2Fdashboard"), false);
    // Without browser storage the tab flag is a no-op, never an error.
    rememberAiApprove();
    forgetAiApprove();
  });
});

describe("aiApproveView", () => {
  const base: Parameters<typeof aiApproveView>[0] = {
    status: "ready",
    link: { c, s },
    pending: false,
    error: false,
    state: null,
    pressed: null,
  };

  it("walks invalid, sign-in, loading, open, closed, done and failed", () => {
    assert.equal(aiApproveView({ ...base, link: null }), "invalid");
    assert.equal(aiApproveView({ ...base, status: "signed_out" }), "sign_in");
    assert.equal(aiApproveView({ ...base, status: "loading" }), "loading");
    assert.equal(aiApproveView({ ...base, pending: true }), "loading");
    assert.equal(aiApproveView({ ...base, state: "open" }), "open");
    assert.equal(aiApproveView({ ...base, state: "closed" }), "closed");
    assert.equal(aiApproveView({ ...base, error: true }), "failed");
    assert.equal(aiApproveView({ ...base, state: "open", pressed: "approved" }), "done");
    assert.equal(aiApproveView({ ...base, state: "open", pressed: "refused" }), "closed");
  });
});
