import { describe, expect, it } from "vitest";

import type { StoredConfirmation } from "../../modules/chat/functions/confirm-rule.function";
import {
  IDLE_STEP_UP_HOURS,
  WRITE_STEP_UP_MINUTES,
} from "../../modules/ai_consent/functions/channels/link-rule";
import {
  WRITE_GRANT_MS,
  confirmationRef,
  grantIdShaped,
  grantKey,
  newGrantId,
  redeemVerdict,
  type GrantLink,
  type WriteGrant,
} from "../../modules/ai_consent/functions/channels/write-grant-rule";

/*
 * ACA-2718 verify D2 — the one-use grant behind a linked chat's write session (threats CD, SA, RP):
 * identity issues a write AuthData only for a grant that is live, asked for its own academy and
 * person, on a live link stepped up in the last ten minutes, for a confirmation still open and
 * pressed from an accepted source on that channel.
 */

const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);
const MIN = 60_000;
const T = "ten_aaaaaaaaaaaaaaaaaaaaaa";
const U = "usr_aaaaaaaaaaaaaaaaaaaaaa";
const L = "acl_aaaaaaaaaaaaaaaaaaaaaa";
const TOKEN = "confirmation-token-abc";

const grant = (over: Partial<WriteGrant> = {}): WriteGrant => ({
  tenantId: T,
  userId: U,
  linkId: L,
  channel: "whatsapp",
  confirmationToken: TOKEN,
  expiresAt: NOW + WRITE_GRANT_MS,
  ...over,
});

const link = (over: Partial<GrantLink> = {}): GrantLink => ({
  id: L,
  userId: U,
  channel: "whatsapp",
  activity: { verifiedAt: NOW - 60 * MIN, lastUsedAt: NOW - MIN, steppedUpAt: NOW - 2 * MIN },
  ...over,
});

const pressed = (over: Partial<StoredConfirmation> = {}): StoredConfirmation => ({
  channel: "whatsapp",
  tool: "book_session",
  args: "{}",
  subject: "{}",
  turnId: "trn_1",
  toolCallId: "call_1",
  expiresAt: NOW + 10 * MIN,
  pressedBy: "channel_button",
  ...over,
});

const verdict = (x: {
  grant?: WriteGrant | null;
  ask?: { tenantId: string; userId: string };
  link?: GrantLink | null;
  confirmation?: StoredConfirmation | null;
  now?: number;
}) =>
  redeemVerdict({
    grant: x.grant === undefined ? grant() : x.grant,
    ask: x.ask ?? { tenantId: T, userId: U },
    link: x.link === undefined ? link() : x.link,
    confirmation: x.confirmation === undefined ? pressed() : x.confirmation,
    now: x.now ?? NOW,
  });

describe("redeemVerdict", () => {
  it("a live grant for a pressed confirmation on a stepped-up link: ids and the channel only", () => {
    const v = verdict({});
    expect(v).toEqual({ linkId: L, channel: "whatsapp", confirmationRef: confirmationRef(TOKEN) });
    expect(JSON.stringify(v)).not.toContain(TOKEN);
  });

  it("no grant (unknown, already taken, never made): nothing", () => {
    expect(verdict({ grant: null })).toBeNull();
  });

  it("an expired grant: nothing", () => {
    expect(verdict({ grant: grant({ expiresAt: NOW - 1 }) })).toBeNull();
    expect(verdict({ now: NOW + WRITE_GRANT_MS + 1 })).toBeNull();
  });

  it("asked for another academy or another person (confused deputy): nothing", () => {
    expect(verdict({ ask: { tenantId: "ten_bbbbbbbbbbbbbbbbbbbbbb", userId: U } })).toBeNull();
    expect(verdict({ ask: { tenantId: T, userId: "usr_bbbbbbbbbbbbbbbbbbbbbb" } })).toBeNull();
  });

  it("the link is gone, someone else's, another link or on another channel: nothing", () => {
    expect(verdict({ link: null })).toBeNull();
    expect(verdict({ link: link({ userId: "usr_bbbbbbbbbbbbbbbbbbbbbb" }) })).toBeNull();
    expect(verdict({ link: link({ id: "acl_bbbbbbbbbbbbbbbbbbbbbb" }) })).toBeNull();
    expect(verdict({ link: link({ channel: "telegram" }) })).toBeNull();
  });

  it("the link needs a step-up for a write now (none in ten minutes, or idle 12 hours): nothing", () => {
    const stale = NOW - (WRITE_STEP_UP_MINUTES + 1) * MIN;
    expect(
      verdict({
        link: link({ activity: { verifiedAt: NOW - MIN, lastUsedAt: NOW, steppedUpAt: stale } }),
      }),
    ).toBeNull();
    expect(
      verdict({
        link: link({ activity: { verifiedAt: NOW - MIN, lastUsedAt: NOW, steppedUpAt: null } }),
      }),
    ).toBeNull();
    const idle = NOW - (IDLE_STEP_UP_HOURS + 1) * 60 * MIN;
    expect(
      verdict({
        link: link({ activity: { verifiedAt: idle, lastUsedAt: idle, steppedUpAt: idle } }),
      }),
    ).toBeNull();
  });

  it("the confirmation is gone, expired, not pressed, pressed by text, or on another channel (self-approval, replay): nothing", () => {
    expect(verdict({ confirmation: null })).toBeNull();
    expect(verdict({ confirmation: pressed({ expiresAt: NOW - 1 }) })).toBeNull();
    expect(verdict({ confirmation: pressed({ pressedBy: null }) })).toBeNull();
    expect(verdict({ confirmation: pressed({ pressedBy: "channel_text" }) })).toBeNull();
    expect(verdict({ confirmation: pressed({ pressedBy: "model_text" }) })).toBeNull();
    expect(verdict({ confirmation: pressed({ channel: "telegram" }) })).toBeNull();
    expect(verdict({ confirmation: pressed({ channel: "chat" }) })).toBeNull();
  });

  it("ACA-2738: never a write session for an email turn, even with every other check passing", () => {
    // A DMARC-passing email from the linked address, a stepped-up email link, a confirmation
    // pressed from the email page: identity still gets nothing.
    for (const pressedBy of ["in_app_press", "channel_button"] as const)
      expect(
        verdict({
          grant: grant({ channel: "email" }),
          link: link({ channel: "email" }),
          confirmation: pressed({ channel: "email", pressedBy }),
        }),
      ).toBeNull();
  });
});

describe("grant ids", () => {
  it("are 192 random bits in base64url, and only their SHA-256 keys the cache", () => {
    const a = newGrantId();
    const b = newGrantId();
    expect(a).not.toBe(b);
    expect(grantIdShaped(a)).toBe(true);
    expect(grantKey(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(grantKey(a)).not.toContain(a);
    expect(grantKey(a)).toBe(grantKey(a));
  });

  it("anything not shaped like a grant id is refused unread", () => {
    for (const v of ["", "short", `${newGrantId()}x`, "a".repeat(31), "a b".repeat(11), null, 42])
      expect(grantIdShaped(v)).toBe(false);
  });

  it("the audit reference of a confirmation is a short hash, never the token", () => {
    expect(confirmationRef(TOKEN)).toMatch(/^[0-9a-f]{16}$/);
    expect(confirmationRef(TOKEN)).not.toContain(TOKEN);
  });
});
