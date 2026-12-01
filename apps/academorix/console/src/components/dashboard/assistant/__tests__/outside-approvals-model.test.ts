import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ApiError, type OutsideApproval } from "@academorix/api";

import {
  cardsInOrder,
  decidedKey,
  outsideToolKey,
  pressRefusalOf,
  readRefusalOf,
} from "../outside-approvals-model";

/* ACA-2723: the Approvals page's words and order; the server decides every press. */

const card = (id: string, over: Partial<OutsideApproval> = {}): OutsideApproval => ({
  id,
  tool: "book_session",
  channel: "mcp",
  clientName: "Claude",
  preview: { title: "Book Under-10s training for Sam?", lines: [], amount: null },
  previewHash: "a".repeat(64),
  state: "pending",
  needsStepUp: false,
  createdAt: "2026-11-30T10:00:00.000Z",
  expiresAt: "2026-11-30T10:10:00.000Z",
  decidedAt: null,
  ...over,
});

describe("outside approvals page", () => {
  it("names the write in the present tense, and an unknown one as a change", () => {
    assert.equal(outsideToolKey("book_session"), "assistant.outsideApprovals.tool.book_session");
    assert.equal(
      outsideToolKey("cancel_booking"),
      "assistant.outsideApprovals.tool.cancel_booking",
    );
    assert.equal(outsideToolKey("pay_invoice"), "assistant.outsideApprovals.tool.other");
  });

  it("reads a refused read as not the person's, or not their own session", () => {
    assert.equal(readRefusalOf(new ApiError("not_found", "not found")), "not_found");
    assert.equal(readRefusalOf(new ApiError("permission_denied", "own session")), "own_session");
    assert.equal(readRefusalOf(new ApiError("unavailable", "down")), null);
    assert.equal(readRefusalOf(null), null);
  });

  it("asks to confirm it's you only on step_up_required; anything else is the server's words", () => {
    const stepUp = Object.assign(new ApiError("permission_denied", "confirm it's you first"), {
      errorCode: "step_up_required",
    });
    assert.equal(pressRefusalOf(stepUp), "step_up");
    assert.equal(pressRefusalOf(new ApiError("failed_precondition", "no longer open")), "refused");
    assert.equal(pressRefusalOf(new Error("offline")), "refused");
  });

  it("says a decided or expired card's outcome in words, and nothing while it waits", () => {
    assert.equal(decidedKey("pending"), null);
    assert.equal(decidedKey("approved"), "assistant.outsideApprovals.stateApproved");
    assert.equal(decidedKey("declined"), "assistant.outsideApprovals.stateDeclined");
    assert.equal(decidedKey("expired"), "assistant.outsideApprovals.stateExpired");
  });

  it("shows the card the push opened first, once, then the other waiting ones", () => {
    const a = card("aap_a");
    const b = card("aap_b");
    const opened = card("aap_b", { state: "approved", preview: null, previewHash: null });
    assert.deepEqual(
      cardsInOrder(null, [a, b]).map((c) => [c.approval.id, c.fromPush]),
      [
        ["aap_a", false],
        ["aap_b", false],
      ],
    );
    assert.deepEqual(
      cardsInOrder(opened, [a, b]).map((c) => [c.approval.id, c.fromPush]),
      [
        ["aap_b", true],
        ["aap_a", false],
      ],
    );
  });
});
