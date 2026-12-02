import { createHash, randomBytes } from "node:crypto";

import type { AcceptedApprovalSource, ApprovalSource } from "../security/approval-source";
import type { AssistantChannel } from "../security/channel-rules";

/*
 * Approval controls in every chat channel (ACA-2724; threats SA and RP,
 * apps/academorix/docs/src/internal/security/threat-model-ai-surface.md). Every write the assistant proposes in a chat app ends
 * with three controls, Approve, Change and Cancel, drawn as the channel allows (render.ts):
 * WhatsApp reply buttons, a Telegram inline keyboard, an Apple list picker.
 *
 * ACA-2738 (CTO ruling 4, 30 Nov): email is strict. An email turn is offered no write, so it never
 * has a preview to approve, and an email link never approves, changes or cancels anything: a press
 * on the email channel counts as typed text (`approvalSourceForPress`), so every email press is
 * refused before a set is even read. Approvals happen in the app only; an email link only opens it.
 *
 * Each control carries its own server-issued id (`ap.` + 128 random bits). The three ids of one
 * preview form a set: the set is bound to the person (academy + member), the channel, the sender
 * it was sent to, the paused question and tool call, and the pending confirmation (by its
 * SHA-256, never the token). Pressing any one of them uses the whole set, once. Only hashes are
 * stored, so a read of the table can't press anything.
 *
 * A press counts only when it arrives as the channel's own reply type (a reply button, a callback
 * query, a list-picker pick) or as the press on the signed-in page an email link opens. Typed text
 * never approves: a typed message is never looked up, even when its words are exactly an id. Every
 * refusal (unknown, expired, used, another person, another sender, another channel) answers the
 * same fixed words, so nothing can be learnt by guessing. Pure: no I/O; the clock and the random
 * source are passed in.
 */

export type ControlAction = "approve" | "change" | "cancel";
/** The three controls, in the order every channel draws them. */
export const CONTROL_ACTIONS: readonly ControlAction[] = ["approve", "change", "cancel"];

/**
 * The channels a control set may be stored for (the in-app chat has its own approval card). Email
 * stays readable here so a set stored before ACA-2738 is still recognised, and refused.
 */
export const CONTROL_CHANNELS: readonly AssistantChannel[] = [
  "whatsapp",
  "telegram",
  "apple",
  "email",
];

/** A control's id: `ap.` and 22 base64url characters (16 random bytes). */
export const CONTROL_ID_PREFIX = "ap.";
const CONTROL_ID = /^ap\.[A-Za-z0-9_-]{22}$/;

/** A set never outlives its confirmation, and never lasts longer than this (15 minutes). */
export const CONTROL_TTL_MS = 15 * 60_000;

/** A new control id from 16 random bytes (`random` is injectable for tests). */
export function newControlId(random: (n: number) => Buffer = randomBytes): string {
  const bytes = random(16);
  if (bytes.length !== 16) throw new Error("a control id needs 16 random bytes");
  return `${CONTROL_ID_PREFIX}${bytes.toString("base64url")}`;
}

/** Whether a presented value is shaped exactly like a control id (nothing around it). */
export const isControlId = (v: unknown): v is string => typeof v === "string" && CONTROL_ID.test(v);

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

/** What is stored for a control id (and looked up for a presented one). */
export const controlIdHash = (id: string): string => sha256(`approval-control:${id}`);

/** What is stored for the pending confirmation a set belongs to (never the token itself). */
export const confirmationHash = (token: string): string => sha256(`approval-confirmation:${token}`);

/**
 * What is stored for the sender a set was sent to: the channel and the provider's sender id
 * (a phone number, a Telegram user id, an Apple opaque id, an email address), hashed together.
 */
export function senderHash(channel: AssistantChannel, senderId: string): string {
  const id = channel === "email" ? senderId.trim().toLowerCase() : senderId.trim();
  return sha256(`approval-sender:${channel}:${id}`);
}

/** When a new set stops working: its confirmation's expiry, and never after the TTL. */
export function controlExpiry(confirmationExpiresAt: number, now: number): number {
  return Math.min(confirmationExpiresAt, now + CONTROL_TTL_MS);
}

/** The three ids of one preview. */
export interface ControlIds {
  approve: string;
  change: string;
  cancel: string;
}

/** Three fresh, distinct ids for one preview. */
export function newControlIds(random: (n: number) => Buffer = randomBytes): ControlIds {
  const ids = {
    approve: newControlId(random),
    change: newControlId(random),
    cancel: newControlId(random),
  };
  if (new Set([ids.approve, ids.change, ids.cancel]).size !== 3)
    throw new Error("control ids must be distinct");
  return ids;
}

// --- a press --------------------------------------------------------------------------------------

/**
 * How a press arrived:
 * - `button`: the channel's own reply type: a WhatsApp reply button or list row, a Telegram
 *   callback query, an Apple list-picker pick (the adapter reads it from the reply fields, never
 *   from the text);
 * - `link`: the press on the signed-in page an email link opened. Never an approval (ACA-2738);
 * - `text`: anything the person (or anyone) typed. Never an approval.
 */
export type PressKind = "button" | "link" | "text";

/** The approval source a press counts as (security/approval-source.ts), or a refused one. */
export function approvalSourceForPress(channel: AssistantChannel, kind: PressKind): ApprovalSource {
  if (kind === "text") return "channel_text";
  // ACA-2738: nothing that arrives by email, or from a link in one, approves.
  if (channel === "email") return "channel_text";
  return kind === "button" ? "channel_button" : "channel_text";
}

/** A stored set as the rules read it. */
export interface StoredControlSet {
  tenantId: string;
  userId: string;
  channel: AssistantChannel;
  senderHash: string;
  approveHash: string;
  changeHash: string;
  cancelHash: string;
  expiresAt: number;
  usedAt: number | null;
}

/** One press as the adapter (or the email page) hands it over. */
export interface ControlPress {
  channel: AssistantChannel;
  kind: PressKind;
  /** The reply id the channel carried (a button id, callback data, a list-picker identifier). */
  presentedId: unknown;
  /** The provider's sender id; for email, unused (the signed-in member is the check). */
  senderId?: string | null;
  /** The person, from the channel link or the session (never from the message). */
  tenantId: string;
  userId: string;
}

export type PressRefusal =
  /** Typed text: never looked up, never an approval. */
  | "typed_text"
  /** Not shaped like a control id. */
  | "malformed"
  /** No set with this id for this person's academy. */
  | "unknown"
  | "expired"
  | "used"
  /** The set is another member's. */
  | "wrong_person"
  /** Sent to another sender (a forwarded or copied id). */
  | "wrong_sender"
  /** Sent on another channel. */
  | "wrong_channel";

export type PressVerdict =
  | { ok: true; action: ControlAction; source: AcceptedApprovalSource }
  | { ok: false; reason: PressRefusal };

/** Whether a press may even be looked up: the channel's reply type and an id-shaped value. */
export function pressLookup(
  press: ControlPress,
): { ok: true; hash: string } | { ok: false; reason: "typed_text" | "malformed" } {
  if (approvalSourceForPress(press.channel, press.kind) === "channel_text")
    return { ok: false, reason: "typed_text" };
  if (!isControlId(press.presentedId)) return { ok: false, reason: "malformed" };
  return { ok: true, hash: controlIdHash(press.presentedId) };
}

/** Which control of the set the presented id is (null when none). */
export function controlActionOf(set: StoredControlSet, presentedId: string): ControlAction | null {
  const h = controlIdHash(presentedId);
  if (h === set.approveHash) return "approve";
  if (h === set.changeHash) return "change";
  if (h === set.cancelHash) return "cancel";
  return null;
}

/**
 * Threats SA and RP: whether this press counts for this stored set, now. The press must come as
 * the channel's reply type (or the signed-in page's press), carry one of the set's ids, from the
 * member the set was issued to, on its channel, from the sender it was sent to, unused and
 * unexpired. Single use itself is the store's atomic take (redeem.ts); this is the check before it.
 */
export function controlPressVerdict(
  set: StoredControlSet | null | undefined,
  press: ControlPress,
  now: number,
): PressVerdict {
  const lookup = pressLookup(press);
  if (!lookup.ok) return lookup;
  if (!set || typeof press.presentedId !== "string") return { ok: false, reason: "unknown" };
  const action = controlActionOf(set, press.presentedId);
  if (!action) return { ok: false, reason: "unknown" };
  if (set.tenantId !== press.tenantId || set.userId !== press.userId)
    return { ok: false, reason: "wrong_person" };
  if (set.channel !== press.channel) return { ok: false, reason: "wrong_channel" };
  if (press.channel !== "email") {
    const sender = typeof press.senderId === "string" ? press.senderId : "";
    if (!sender || senderHash(press.channel, sender) !== set.senderHash)
      return { ok: false, reason: "wrong_sender" };
  }
  if (set.usedAt !== null) return { ok: false, reason: "used" };
  if (set.expiresAt <= now) return { ok: false, reason: "expired" };
  const source = approvalSourceForPress(press.channel, press.kind);
  if (source !== "channel_button" && source !== "in_app_press")
    return { ok: false, reason: "typed_text" };
  return { ok: true, action, source };
}

/** The outcome a set records when it is used. */
export type ControlOutcome = "approved" | "change" | "cancelled";

export const outcomeOf = (action: ControlAction): ControlOutcome =>
  action === "approve" ? "approved" : action === "change" ? "change" : "cancelled";
