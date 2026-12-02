import { createHash, randomBytes } from "node:crypto";

import type { AcceptedApprovalSource } from "../security/approval-source";
import { approvalSourceAccepted } from "../security/approval-source";

/*
 * Approvals the model can't fake, for writes an OUTSIDE assistant asks for (ACA-2723; threat SA,
 * apps/academorix/docs/src/internal/security/threat-model-ai-surface.md). Pure: no Encore import, unit-tested directly
 * (outside-rule.test.ts); outside-store.ts and mcp.ts apply it.
 *
 * An outside assistant (an MCP client) holds the confirmation token of a previewed write, so the
 * token proves nothing. The write runs only after the person approved THAT preview through a
 * control the model can't operate:
 *
 *   elicitation        an MCP elicitation form the host shows the person (the server asks; the
 *                      host answers outside the model), only where the academy's mode allows it
 *                      and the connection needs no fresh factor for writes;
 *   in_app_press       the approval card in Academorix (console `/ai/approvals`, the app's
 *                      Approvals screen), from the person's own first-party session;
 *   out_of_band_push   the same card opened from the "waiting for your approval" push or inbox item;
 *   channel_button     a WhatsApp / Telegram / Apple reply button whose payload is the server's
 *                      single-use button id (`issueOutsideChannelButton`, outside-store.ts): the
 *                      press counts only with that id, once (ACA-2724's channel sets, w6 join).
 *
 * Nothing the model can write or relay approves: tool input (the token included), chat text, model
 * text or a typed channel message never reach a press. An approval is one row bound to the exact
 * preview (`outsidePreviewHash`: the tool, the canonical arguments, the resolved write and the
 * card the person saw), single use (one conditional UPDATE), short-lived (`OUTSIDE_APPROVAL_MS`,
 * never past the confirmation's own expiry) and the person's own (RLS by academy, and the user).
 */

/** The academy's approval mode for outside assistants (tenant setting `ai.approvals.mode`). */
export type OutsideApprovalMode = "elicitation_or_app" | "app_only" | "off";

export const OUTSIDE_APPROVAL_MODES: readonly OutsideApprovalMode[] = [
  "elicitation_or_app",
  "app_only",
  "off",
];

/** The tenant setting holding the mode (assistant settings.ts). */
export const OUTSIDE_APPROVAL_MODE_KEY = "ai.approvals.mode";

/** No value chosen: the host's elicitation form or Academorix. */
export const DEFAULT_OUTSIDE_APPROVAL_MODE: OutsideApprovalMode = "elicitation_or_app";

/**
 * The stored value as a mode. Unset = the default; anything else that is not a mode (a corrupt or
 * unreadable value) = `app_only`: never more open than the academy could have meant.
 */
export function parseOutsideApprovalMode(v: unknown): OutsideApprovalMode {
  if (v === undefined || v === null || v === "") return DEFAULT_OUTSIDE_APPROVAL_MODE;
  return OUTSIDE_APPROVAL_MODES.find((m) => m === v) ?? "app_only";
}

/** The settings validator for `ai.approvals.mode`. */
export const outsideApprovalModeError = (v: unknown): string | null =>
  typeof v === "string" && OUTSIDE_APPROVAL_MODES.some((m) => m === v)
    ? null
    : `ai.approvals.mode is ${OUTSIDE_APPROVAL_MODES.join(" | ")}`;

/** How long a person has to approve (never past the confirmation's own 15 minutes). */
export const OUTSIDE_APPROVAL_MS = 10 * 60_000;
/** How long an elicitation id answers. */
export const ELICITATION_MS = 5 * 60_000;
/** How long one tool call keeps its stream open waiting on the host's form. */
export const ELICITATION_WAIT_MS = 120_000;
/** Decided and expired rows are deleted this long after their expiry. */
export const OUTSIDE_APPROVAL_KEEP_MS = 30 * 24 * 60 * 60_000;

/** The one answer for every refused press (never which check failed: no oracle). */
export const OUTSIDE_APPROVAL_CLOSED =
  "This approval is no longer open. Nothing changed. If the change is still wanted, ask the assistant again.";
/** Shown to the outside assistant when the academy turned outside writes off. */
export const OUTSIDE_WRITES_OFF =
  "This academy doesn't let outside assistants make changes. Nothing changed; the person can make it in Academorix.";
/** Shown to the outside assistant when the person declined. */
export const OUTSIDE_DECLINED = "The person declined this change. Nothing changed.";

export function outsideApprovalExpiry(now: number, confirmationExpiresAt: number): number {
  return Math.min(now + OUTSIDE_APPROVAL_MS, confirmationExpiresAt);
}

/** The server-built card (never written by the model). */
export interface OutsidePreview {
  title: string;
  lines: readonly string[];
  /** What the write charges, in integer minor units; null when nothing is charged. */
  amount: { amountMinor: number; currency: string } | null;
}

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

/** Control and bidi-override characters: never stored, so what the person reads is what is bound. */
const hidden = (c: string): boolean => {
  const n = c.codePointAt(0) ?? 0;
  return (
    n <= 0x1f ||
    (n >= 0x7f && n <= 0x9f) ||
    (n >= 0x202a && n <= 0x202e) ||
    (n >= 0x2066 && n <= 0x2069) ||
    n === 0x200b ||
    n === 0xfeff
  );
};

/** A card fit to store and show: bounded title and lines, no control characters. */
export function boundedPreview(p: OutsidePreview): OutsidePreview {
  const clean = (s: string, max: number) => {
    const plain = [...String(s)].map((c) => (hidden(c) ? " " : c));
    return (plain.length > max ? `${plain.slice(0, max - 1).join("")}…` : plain.join("")).trim();
  };
  return {
    title: clean(p.title, 160) || "Approve this change?",
    lines: p.lines
      .slice(0, 6)
      .map((l) => clean(l, 300))
      .filter((l) => l !== ""),
    amount:
      p.amount && Number.isSafeInteger(p.amount.amountMinor) && /^[A-Z]{3}$/.test(p.amount.currency)
        ? { amountMinor: p.amount.amountMinor, currency: p.amount.currency }
        : null,
  };
}

/**
 * What an approval is bound to: the tool, the exact arguments and the resolved write (the
 * confirmation's own binding) and the card the person saw. Any change gives another hash.
 */
export function outsidePreviewHash(b: {
  tool: string;
  args: string;
  subject: string;
  preview: OutsidePreview;
}): string {
  const p = boundedPreview(b.preview);
  return sha256(
    JSON.stringify([
      "outside-approval/v1",
      b.tool,
      b.args,
      b.subject,
      p.title,
      [...p.lines],
      p.amount ? [p.amount.amountMinor, p.amount.currency] : null,
    ]),
  );
}

/** A confirmation token is stored only as this. */
export const tokenHash = (token: string): string => sha256(`confirmation:${token}`);

/**
 * The credential that asked for the write: the person's session (`s:`), an OAuth grant (`g:`) or a
 * pasted connector grant (`c:`). A press from the same credential is not out of band.
 */
export type OutsideRequester =
  | { kind: "session"; sessionId: string }
  | { kind: "oauth"; grantId: string }
  | { kind: "connector"; grantId: string };

export function requesterKey(r: OutsideRequester): string {
  switch (r.kind) {
    case "session":
      return `s:${sha256(`session:${r.sessionId}`)}`;
    case "oauth":
      return `g:${sha256(`oauth:${r.grantId}`)}`;
    case "connector":
      return `c:${sha256(`connector:${r.grantId}`)}`;
  }
}

/** The key of the session pressing in Academorix (compared with the requester's). */
export const sessionKey = (sessionId: string): string =>
  requesterKey({ kind: "session", sessionId });

/**
 * An OAuth access token's standing at the MCP server, as identity's introspection answers it
 * (`oauthIntrospect`: the grant, the client and `writeStepUp`). The OAuth path at /assistant/mcp
 * (ACA-2725, w4 join) hands it in; nothing in a request can name it.
 */
export interface McpOAuthStanding {
  grantId: string;
  /** The OAuth client's id (the operator's block list and the client's allowance, ACA-2746). */
  clientId?: string | null;
  clientName: string | null;
  /** The academy's rule for this grant's writes (ACA-2715); null = unread, so required. */
  writeStepUp: { required: boolean } | null;
}

/** Who asks for a write, as an approval is bound to it (one answer for the call and the reply). */
export interface OutsideStanding {
  requester: OutsideRequester;
  clientName: string | null;
  /** The OAuth grant that asked: the press in Academorix proves identity's write step-up. */
  oauthGrantId: string | null;
  /** The connection's policy marks writes (ACA-2715): the host's form can't approve. */
  stepUpRequired: boolean;
  /**
   * The key (`sessionKey`) of the first-party session the MCP message itself came on, whenever it
   * had one, whatever the requester is: with a connector or OAuth grant asking, the request may
   * still ride the person's bearer or cookie session, and that session never presses its own
   * approval (ACA-2723 D8). Null when the message carried no session.
   */
  askerSession: string | null;
}

/**
 * The asking credential of one MCP message, the same for a tool call and for the host's reply to
 * an elicitation (one function, so the two never disagree):
 *
 *   an OAuth token     the grant (`g:`), its client, and the academy's write step-up; an unread
 *                      rule counts as required (the host's form never approves on a guess);
 *   connector consent  in force (`ai.connectors.consent`): the live connector grant (`c:`), or
 *                      none at all (the call is refused, so no reply can count either);
 *   otherwise          the person's own session (`s:`), or none.
 *
 * Whatever asks, the session the message came on (if any) is kept too (`askerSession`): it is the
 * session that asked, so it can't press in Academorix either.
 */
export function outsideStandingOf(i: {
  oauth: McpOAuthStanding | null;
  connectorsOn: boolean;
  grant: { id: string; clientName: string } | null;
  /** The caller's session handle (AuthData `sessionRef`, a stable per-session key). */
  sessionRef: string | null | undefined;
}): OutsideStanding | null {
  const session = typeof i.sessionRef === "string" && i.sessionRef !== "" ? i.sessionRef : null;
  const askerSession = session === null ? null : sessionKey(session);
  if (i.oauth) {
    const grantId = i.oauth.grantId;
    if (typeof grantId !== "string" || grantId === "") return null;
    return {
      requester: { kind: "oauth", grantId },
      clientName: i.oauth.clientName,
      oauthGrantId: grantId,
      stepUpRequired: i.oauth.writeStepUp?.required !== false,
      askerSession,
    };
  }
  if (i.connectorsOn || i.grant) {
    if (!i.grant) return null;
    return {
      requester: { kind: "connector", grantId: i.grant.id },
      clientName: i.grant.clientName,
      oauthGrantId: null,
      stepUpRequired: false,
      askerSession,
    };
  }
  if (session === null) return null;
  return {
    requester: { kind: "session", sessionId: session },
    clientName: null,
    oauthGrantId: null,
    stepUpRequired: false,
    askerSession,
  };
}

/** A session key as stored (`s:` + 64 hex), or null. */
export const sessionKeyShape = (v: unknown): v is string =>
  typeof v === "string" && /^s:[0-9a-f]{64}$/.test(v);

/** A channel button's single-use id (the button's payload; stored only as its hash). */
export const newChannelButtonId = (): string => `cb.${randomBytes(16).toString("base64url")}`;

export const channelButtonIdShape = (v: unknown): v is string =>
  typeof v === "string" && /^cb\.[A-Za-z0-9_-]{22}$/.test(v);

/** A channel button id is stored only as this. */
export const channelButtonHash = (id: string): string => sha256(`channel-button:${id}`);

/** The fields of AuthData a press is judged on. */
export interface PresserFacts {
  method: string;
  /** The session handle (AuthData `sessionRef`): a stable per-session key, never the row id. */
  sessionRef: string | null;
  actingFor?: unknown;
  purpose?: string | null;
  readOnly?: boolean;
  apiKeyId?: string;
  apiKeyAccess?: string;
}

/**
 * Whether this caller may press an approval in Academorix: the person's own first-party session
 * (a console cookie or the app's bearer session), never an API key, a system job, a support
 * session acting for them, or an OAuth / connector credential (those carry no session).
 */
export function firstPartyPresser(a: PresserFacts): boolean {
  if (a.method !== "session_cookie" && a.method !== "bearer") return false;
  if (typeof a.sessionRef !== "string" || a.sessionRef === "") return false;
  if (a.actingFor) return false;
  if (a.purpose || a.readOnly) return false;
  if (a.apiKeyId || a.apiKeyAccess) return false;
  return true;
}

/** Whether the host's elicitation form may approve under this mode and connection. */
export function elicitationAllowed(
  mode: OutsideApprovalMode,
  c: { clientSupports: boolean; stepUpRequired: boolean },
): boolean {
  return mode === "elicitation_or_app" && c.clientSupports && !c.stepUpRequired;
}

/** A stored approval, as the press judges it. */
export interface OutsideApprovalFacts {
  userId: string;
  state: string;
  expiresAt: number;
  previewHash: string;
  requester: string;
  /** The session the asking MCP message came on (`OutsideStanding.askerSession`); null when none. */
  askerSession: string | null;
  /** The connection must prove a fresh factor for writes: the elicitation form can't. */
  stepUpRequired: boolean;
  /** The hash of the channel button issued for this approval; null when none was. */
  channelButtonHash: string | null;
}

/** One press, as the verdict judges it. */
export interface OutsidePress {
  userId: string;
  /** The hash of the card the person saw (from the app; the elicitation's own for the form). */
  previewHash: string;
  /** The academy's mode, read on the server at the press. */
  mode: OutsideApprovalMode;
  /** The control: only an accepted source (security/approval-source.ts); anything else refused. */
  source: unknown;
  /** elicitation: the connection that answered the host's form. */
  requester?: string | null;
  /** in_app_press / out_of_band_push: the pressing caller. */
  presser?: PresserFacts | null;
  /** channel_button: the button's single-use id, from the button's payload. */
  buttonId?: string | null;
}

export type OutsideVerdict =
  | "ok"
  | "not_found"
  | "closed"
  | "preview_changed"
  | "source_refused"
  | "same_credential"
  | "mode_refused";

/**
 * Whether this press may approve this stored approval now. Pure; the store then takes the row in
 * one conditional UPDATE, so of two racing presses only one approves.
 */
export function outsidePressVerdict(
  row: OutsideApprovalFacts | null,
  press: OutsidePress,
  now: number,
): OutsideVerdict {
  if (!row || row.userId !== press.userId) return "not_found";
  const source = acceptedSource(press.source);
  if (!source) return "source_refused";
  if (press.mode === "off") return "mode_refused";
  if (row.state !== "pending" || row.expiresAt <= now) return "closed";
  if (typeof press.previewHash !== "string" || press.previewHash !== row.previewHash)
    return "preview_changed";
  switch (source) {
    case "elicitation":
      // The form answers on the asking connection, and only where the mode lets it.
      if (!press.requester || press.requester !== row.requester) return "source_refused";
      if (
        !elicitationAllowed(press.mode, {
          clientSupports: true,
          stepUpRequired: row.stepUpRequired,
        })
      )
        return "mode_refused";
      return "ok";
    case "in_app_press":
    case "out_of_band_push": {
      const presser = press.presser;
      if (!presser || !firstPartyPresser(presser)) return "source_refused";
      // Never the credential that asked, nor the session the asking message came on (a grant
      // asking over the person's own bearer or cookie session: ACA-2723 D8).
      const pressing = sessionKey(presser.sessionRef ?? "");
      if (pressing === row.requester || pressing === row.askerSession) return "same_credential";
      return "ok";
    }
    case "channel_button":
      // Only the server's button for this approval, once: no button id, another approval's or a
      // used one is refused (the take clears it). A button can't prove a fresh factor.
      if (
        !row.channelButtonHash ||
        !channelButtonIdShape(press.buttonId) ||
        channelButtonHash(press.buttonId) !== row.channelButtonHash
      )
        return "source_refused";
      if (row.stepUpRequired) return "mode_refused";
      return "ok";
  }
}

/** The press source a card press is recorded as. */
export function inAppSource(via: unknown): "in_app_press" | "out_of_band_push" {
  return via === "push" ? "out_of_band_push" : "in_app_press";
}

/** Narrow a press source to an accepted one (anything else refused). */
export function acceptedSource(v: unknown): AcceptedApprovalSource | null {
  return approvalSourceAccepted(v) ? v : null;
}

/** An approval id as the app sends it (`aap_` + the 26-character public id body). */
export const approvalIdShape = (v: unknown): v is string =>
  typeof v === "string" && /^aap_[0-9a-z]{26}$/.test(v);

/** A preview hash as the app sends it. */
export const previewHashShape = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

/**
 * The "waiting for your approval" notice (push and inbox), as the producer's text: it says only
 * that something waits, never the card, the amount or a child's name (notification previews carry
 * no child detail). The notifications service renders it in the recipient's language at delivery
 * (platform/notifications/family-copy.ts `account.ai_approval_waiting`: en / ar / ru written, the
 * other app languages read English, ACA-2072).
 */
export const OUTSIDE_APPROVAL_NOTICE: Readonly<{ title: string; body: string }> = {
  title: "An assistant is waiting for your approval",
  body: "Open Academorix to approve or decline the change. Nothing changes until you do.",
};
