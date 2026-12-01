import { describe, expect, it } from "vitest";

import { approvalSourceAccepted } from "../../modules/ai_consent/functions/security/approval-source";
import type { AssistantChannel } from "../../modules/ai_consent/functions/security/channel-rules";
import {
  approvalSourceForPress,
  confirmationHash,
  controlActionOf,
  controlExpiry,
  controlIdHash,
  controlPressVerdict,
  CONTROL_TTL_MS,
  isControlId,
  newControlId,
  newControlIds,
  outcomeOf,
  pressLookup,
  senderHash,
  type ControlPress,
  type StoredControlSet,
} from "../../modules/ai_consent/functions/approvals/control-rule";

/*
 * ACA-2724: the pure rules of approval controls. Adversarial: typed text (even the exact id),
 * another member, another sender, another channel, reuse, expiry, look-alike ids, and the sources
 * a model could produce.
 */

const NOW = 1_800_000_000_000;
const ids = newControlIds();
const set = (over: Partial<StoredControlSet> = {}): StoredControlSet => ({
  tenantId: "ten_a",
  userId: "usr_a",
  channel: "whatsapp",
  senderHash: senderHash("whatsapp", "+971500000001"),
  approveHash: controlIdHash(ids.approve),
  changeHash: controlIdHash(ids.change),
  cancelHash: controlIdHash(ids.cancel),
  expiresAt: NOW + 60_000,
  usedAt: null,
  ...over,
});
const press = (over: Partial<ControlPress> = {}): ControlPress => ({
  channel: "whatsapp",
  kind: "button",
  presentedId: ids.approve,
  senderId: "+971500000001",
  tenantId: "ten_a",
  userId: "usr_a",
  ...over,
});

describe("control ids", () => {
  it("are ap. and 22 base64url characters from 16 random bytes", () => {
    const id = newControlId();
    expect(id).toMatch(/^ap\.[A-Za-z0-9_-]{22}$/);
    expect(isControlId(id)).toBe(true);
    expect(newControlId(() => Buffer.alloc(16, 1))).toBe(
      `ap.${Buffer.alloc(16, 1).toString("base64url")}`,
    );
  });

  it("refuse a random source of the wrong size and three equal ids", () => {
    expect(() => newControlId(() => Buffer.alloc(8))).toThrow();
    expect(() => newControlIds(() => Buffer.alloc(16, 7))).toThrow(/distinct/);
  });

  it.each([
    "",
    "ap.",
    "ap.short",
    ` ${ids.approve}`,
    `${ids.approve} `,
    `${ids.approve}x`,
    `AP.${ids.approve.slice(3)}`,
    `ax.${ids.approve.slice(3)}`,
    `yes ${ids.approve}`,
    "ax.b0",
  ])("a look-alike %j is not an id", (v) => {
    expect(isControlId(v)).toBe(false);
  });

  it("non-strings are not ids", () => {
    expect(isControlId(undefined)).toBe(false);
    expect(isControlId(42)).toBe(false);
    expect(isControlId({ id: ids.approve })).toBe(false);
  });

  it("hashes are domain-separated: an id, a token and a sender never share a hash", () => {
    expect(controlIdHash("x")).not.toBe(confirmationHash("x"));
    expect(controlIdHash(ids.approve)).toMatch(/^[0-9a-f]{64}$/);
    expect(senderHash("email", " Maya@Example.com ")).toBe(senderHash("email", "maya@example.com"));
    expect(senderHash("whatsapp", "+1")).not.toBe(senderHash("telegram", "+1"));
  });

  it("a set expires with its confirmation, never after 15 minutes", () => {
    expect(controlExpiry(NOW + 5_000, NOW)).toBe(NOW + 5_000);
    expect(controlExpiry(NOW + 60 * 60_000, NOW)).toBe(NOW + CONTROL_TTL_MS);
  });
});

describe("approval sources (threat SA)", () => {
  it("a channel button is accepted; typed text and anything from an email never", () => {
    expect(approvalSourceForPress("whatsapp", "button")).toBe("channel_button");
    expect(approvalSourceForPress("telegram", "button")).toBe("channel_button");
    expect(approvalSourceForPress("apple", "button")).toBe("channel_button");
    // ACA-2738: an email link only opens the app; its press is never an approval source.
    expect(approvalSourceForPress("email", "link")).toBe("channel_text");
    expect(approvalSourceAccepted(approvalSourceForPress("email", "link"))).toBe(false);
    const channels: AssistantChannel[] = ["whatsapp", "telegram", "apple", "email"];
    for (const c of channels)
      expect(approvalSourceAccepted(approvalSourceForPress(c, "text"))).toBe(false);
    // An email has no buttons, and a chat app has no signed-in page.
    expect(approvalSourceAccepted(approvalSourceForPress("email", "button"))).toBe(false);
    expect(approvalSourceAccepted(approvalSourceForPress("whatsapp", "link"))).toBe(false);
  });
});

describe("controlPressVerdict", () => {
  it("accepts each control of the set from its member, channel and sender", () => {
    expect(controlPressVerdict(set(), press(), NOW)).toEqual({
      ok: true,
      action: "approve",
      source: "channel_button",
    });
    expect(controlPressVerdict(set(), press({ presentedId: ids.change }), NOW)).toMatchObject({
      ok: true,
      action: "change",
    });
    expect(controlPressVerdict(set(), press({ presentedId: ids.cancel }), NOW)).toMatchObject({
      ok: true,
      action: "cancel",
    });
  });

  it("typed text never approves, even when its words are exactly the id", () => {
    expect(controlPressVerdict(set(), press({ kind: "text" }), NOW)).toEqual({
      ok: false,
      reason: "typed_text",
    });
    expect(pressLookup(press({ kind: "text" }))).toEqual({ ok: false, reason: "typed_text" });
  });

  it("refuses another member, another academy, another sender, another channel", () => {
    expect(controlPressVerdict(set(), press({ userId: "usr_b" }), NOW)).toMatchObject({
      reason: "wrong_person",
    });
    expect(controlPressVerdict(set(), press({ tenantId: "ten_b" }), NOW)).toMatchObject({
      reason: "wrong_person",
    });
    expect(controlPressVerdict(set(), press({ senderId: "+971500000002" }), NOW)).toMatchObject({
      reason: "wrong_sender",
    });
    expect(controlPressVerdict(set(), press({ senderId: null }), NOW)).toMatchObject({
      reason: "wrong_sender",
    });
    expect(controlPressVerdict(set(), press({ channel: "telegram" }), NOW)).toMatchObject({
      reason: "wrong_channel",
    });
  });

  it("refuses a used set (replay) and an expired one", () => {
    expect(controlPressVerdict(set({ usedAt: NOW - 1 }), press(), NOW)).toMatchObject({
      reason: "used",
    });
    expect(controlPressVerdict(set({ expiresAt: NOW }), press(), NOW)).toMatchObject({
      reason: "expired",
    });
  });

  it("refuses an id that is not the set's, and a missing set", () => {
    expect(controlPressVerdict(set(), press({ presentedId: newControlId() }), NOW)).toMatchObject({
      reason: "unknown",
    });
    expect(controlPressVerdict(null, press(), NOW)).toMatchObject({ reason: "unknown" });
    expect(controlPressVerdict(set(), press({ presentedId: "approve" }), NOW)).toMatchObject({
      reason: "malformed",
    });
  });

  it("ACA-2738: an email press is refused before the set is read, whatever control it is", () => {
    const e = set({ channel: "email", senderHash: senderHash("email", "a@b.c") });
    for (const presentedId of [ids.approve, ids.change, ids.cancel])
      for (const kind of ["link", "button", "text"] as const)
        expect(
          controlPressVerdict(
            e,
            press({ channel: "email", kind, presentedId, senderId: null }),
            NOW,
          ),
        ).toEqual({ ok: false, reason: "typed_text" });
  });

  it("maps each control to the id it was pressed with and its outcome", () => {
    expect(controlActionOf(set(), ids.cancel)).toBe("cancel");
    expect(controlActionOf(set(), newControlId())).toBeNull();
    expect(outcomeOf("approve")).toBe("approved");
    expect(outcomeOf("change")).toBe("change");
    expect(outcomeOf("cancel")).toBe("cancelled");
  });
});
