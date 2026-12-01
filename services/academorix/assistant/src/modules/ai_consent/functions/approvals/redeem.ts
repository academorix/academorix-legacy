import type { AcceptedApprovalSource } from "../security/approval-source";
import type { AssistantChannel } from "../security/channel-rules";
import {
  CONTROL_CHANNELS,
  confirmationHash,
  controlExpiry,
  controlIdHash,
  controlPressVerdict,
  newControlIds,
  outcomeOf,
  pressLookup,
  senderHash,
  type ControlAction,
  type ControlIds,
  type ControlOutcome,
  type ControlPress,
  type PressRefusal,
  type StoredControlSet,
} from "./control-rule";
import { approvalLinkSignatureValid } from "./link-signature";
import {
  approvalControlsForm,
  previewText,
  type ApprovalControlsForm,
  type ControlPreview,
} from "./render";
import { approvalWords } from "./words";

/*
 * Issuing and redeeming approval controls (ACA-2724; threats SA and RP). The rules are in
 * control-rule.ts; this is the order they run in, with the store, the paused question, the
 * confirmation store and the audit passed in (approvals/store.ts wires the real ones), so every
 * path is unit-tested without a database.
 *
 * Redeeming a press, in order:
 *  1. typed text is refused before anything is read (`pressLookup`); so is a value that isn't
 *     shaped like a control id;
 *  2. the set is read by the id's hash inside the person's own academy (RLS: the academy comes
 *     from the channel link or the session, never the message);
 *  3. `controlPressVerdict`: the set's member, channel and sender, unused, unexpired; an email
 *     link's signature too;
 *  4. the paused question must still wait on exactly this preview (the confirmation's hash and
 *     the tool call);
 *  5. the set is taken atomically (`takeSet`): of two presses racing, one wins, the other is
 *     "used";
 *  6. Approve records the press on the confirmation from an accepted source (`press`, which
 *     refuses a confirmation of another channel or one already pressed); Change and Cancel drop the
 *     confirmation;
 *  7. the decision is audited and published (ids only), and the fixed reply goes back.
 * Every refusal answers `expired` (typed text answers `typed`), whatever the reason.
 *
 * ACA-2738 (CTO ruling 4, 30 Nov): email is strict. No controls are issued for email (an email turn
 * has no write to approve; a write is approved in the app), an email link's press is refused before
 * anything is read, taken, pressed, dropped or published, and the page an email link opens shows
 * only "approve it in the app". Server-side, not only hidden: `redeemControl` refuses it whatever
 * the link carries.
 */

export interface ApprovalPerson {
  tenantId: string;
  userId: string;
}

/** A stored set (assistant_approval_sets) as redeem reads it. */
export interface StoredSetRow extends StoredControlSet {
  id: string;
  turnId: string;
  toolCallId: string;
  tool: string;
  confirmationHash: string;
  locale: string;
  preview: ControlPreview | null;
}

/** A set to store (the ids themselves are never stored, only their hashes). */
export interface NewSetRow {
  channel: AssistantChannel;
  senderHash: string;
  turnId: string;
  toolCallId: string;
  tool: string;
  confirmationHash: string;
  approveHash: string;
  changeHash: string;
  cancelHash: string;
  locale: string;
  preview: ControlPreview;
  createdAt: number;
  expiresAt: number;
}

export type ApprovalAuditEvent =
  | {
      kind: "decided";
      setId: string;
      channel: AssistantChannel;
      tool: string;
      outcome: ControlOutcome;
    }
  | {
      kind: "refused";
      setId: string;
      channel: AssistantChannel;
      tool: string;
      reason: PressRefusal | "not_pending";
    };

export interface ApprovalDecision {
  setId: string;
  channel: AssistantChannel;
  turnId: string;
  toolCallId: string;
  outcome: ControlOutcome;
}

export interface ApprovalDeps<C> {
  now(): number;
  random?: (n: number) => Buffer;
  personOf(caller: C): ApprovalPerson;
  insertSet(caller: C, row: NewSetRow): Promise<string>;
  /** The set holding this id hash in the caller's own academy, or null. */
  findSet(caller: C, idHash: string): Promise<StoredSetRow | null>;
  /** Mark the set used (and drop its preview); true only for the press that took it. */
  takeSet(caller: C, setId: string, outcome: ControlOutcome, now: number): Promise<boolean>;
  /** The paused question's pending approval (server-side only; never sent anywhere). */
  pendingApproval(caller: C, turnId: string): Promise<{ token: string; toolCallId: string } | null>;
  /** confirmations.ts `pressConfirmation`, for this channel's confirmation only. */
  press(
    caller: C,
    token: string,
    source: AcceptedApprovalSource,
    channel: AssistantChannel,
  ): Promise<boolean>;
  /** confirmations.ts `dropConfirmation`. */
  drop(caller: C, token: string): Promise<void>;
  audit(caller: C, e: ApprovalAuditEvent): Promise<void>;
  /** The decision for the channel adapter that resumes the question (ids only). */
  publish(caller: C, d: ApprovalDecision): Promise<void>;
  /** The email link key, or null where it isn't set (email controls are then not offered). */
  linkKey(): string | null;
  /** The output checks over the preview's words (contact details, special-category terms). */
  heldReasons(text: string): string[];
}

// --- issue ----------------------------------------------------------------------------------------

export interface IssueInput {
  channel: AssistantChannel;
  /** The provider's id of the person the controls go to (from the channel link). */
  senderId: string;
  turnId: string;
  toolCallId: string;
  tool: string;
  /** The pending confirmation (from the paused question); only its hash is stored. */
  confirmationToken: string;
  confirmationExpiresAt: number;
  preview: ControlPreview;
  locale?: string | null;
  /** Unused since ACA-2738 (email carries no controls); kept so callers compile unchanged. */
  emailBase?: string | null;
}

export type IssueResult =
  | { kind: "controls"; setId: string; expiresAt: number; form: ApprovalControlsForm }
  /** No controls: approve in the app (`text`), e.g. a held preview, or email (ACA-2738). */
  | { kind: "in_app"; text: string; reason: "held" | "no_link" | "expired" | "invalid" };

const MAX_LINES = 8;
const MAX_LINE = 200;
const MAX_TITLE = 120;

/** The preview as stored and sent: trimmed, bounded, no empty lines. */
export function boundedPreview(p: ControlPreview): ControlPreview {
  return {
    title: p.title.trim().slice(0, MAX_TITLE),
    lines: p.lines
      .map((l) => l.trim().slice(0, MAX_LINE))
      .filter(Boolean)
      .slice(0, MAX_LINES),
    amount:
      p.amount && Number.isSafeInteger(p.amount.amountMinor) && /^[A-Z]{3}$/.test(p.amount.currency)
        ? { amountMinor: p.amount.amountMinor, currency: p.amount.currency }
        : null,
  };
}

/** Draw and store the controls for one previewed write in a chat channel. */
export async function issueControls<C>(
  deps: ApprovalDeps<C>,
  caller: C,
  input: IssueInput,
): Promise<IssueResult> {
  const words = approvalWords(input.locale);
  const inApp = (reason: "held" | "no_link" | "expired" | "invalid"): IssueResult => ({
    kind: "in_app",
    text: words.inApp,
    reason,
  });
  // ACA-2738: email never carries approval controls; the write is approved in the app.
  if (input.channel === "email") return inApp("no_link");
  if (
    !CONTROL_CHANNELS.includes(input.channel) ||
    !input.senderId.trim() ||
    !input.turnId ||
    !input.toolCallId ||
    !input.tool ||
    !input.confirmationToken
  )
    return inApp("invalid");
  const now = deps.now();
  const expiresAt = controlExpiry(input.confirmationExpiresAt, now);
  if (!(expiresAt > now)) return inApp("expired");
  const preview = boundedPreview(input.preview);
  const locale = input.locale ?? "en";
  // Medical, safeguarding and contact details never travel to a chat app: approve in the app.
  if (deps.heldReasons(previewText(preview, words, locale)).length) return inApp("held");
  const ids: ControlIds = newControlIds(deps.random);
  const form = approvalControlsForm(input.channel, preview, ids, { locale, email: null });
  if (!form) return inApp("no_link");
  const setId = await deps.insertSet(caller, {
    channel: input.channel,
    senderHash: senderHash(input.channel, input.senderId),
    turnId: input.turnId,
    toolCallId: input.toolCallId,
    tool: input.tool,
    confirmationHash: confirmationHash(input.confirmationToken),
    approveHash: controlIdHash(ids.approve),
    changeHash: controlIdHash(ids.change),
    cancelHash: controlIdHash(ids.cancel),
    locale,
    preview,
    createdAt: now,
    expiresAt,
  });
  return { kind: "controls", setId, expiresAt, form };
}

// --- redeem ---------------------------------------------------------------------------------------

export type RedeemResult =
  /** Resume the paused question with `approve` and this token (server-side only). */
  | { kind: "approved"; setId: string; turnId: string; token: string; reply: string }
  /** Resume it with `deny`: the confirmation is already dropped. */
  | { kind: "change" | "cancelled"; setId: string; turnId: string; token: string; reply: string }
  | { kind: "refused"; reason: PressRefusal | "not_pending"; reply: string };

export interface RedeemPress extends Omit<ControlPress, "tenantId" | "userId"> {
  /** email only: the link's signature. */
  signature?: unknown;
  /** The reader's language for a refusal (a decided set answers in its own). */
  locale?: string | null;
}

/** Look a press up and run every check but the take; shared by redeem and the email page view. */
async function checkedSet<C>(
  deps: ApprovalDeps<C>,
  caller: C,
  press: RedeemPress,
): Promise<
  | { ok: true; set: StoredSetRow; action: ControlAction; source: AcceptedApprovalSource }
  | { ok: false; reason: PressRefusal; set: StoredSetRow | null }
> {
  const who = deps.personOf(caller);
  const full: ControlPress = { ...press, tenantId: who.tenantId, userId: who.userId };
  const lookup = pressLookup(full);
  if (!lookup.ok) return { ok: false, reason: lookup.reason, set: null };
  const set = await deps.findSet(caller, lookup.hash);
  const verdict = controlPressVerdict(set, full, deps.now());
  if (!verdict.ok) return { ok: false, reason: verdict.reason, set };
  if (!set) return { ok: false, reason: "unknown", set: null };
  if (press.channel === "email") {
    // The link's signature: a link edited into another control or expiry is unknown.
    const key = deps.linkKey();
    if (
      !key ||
      !approvalLinkSignatureValid(
        key,
        press.presentedId,
        verdict.action,
        set.expiresAt,
        press.signature,
      )
    )
      return { ok: false, reason: "unknown", set };
  }
  return { ok: true, set, action: verdict.action, source: verdict.source };
}

/**
 * ACA-2737: which control a press would be, after every check but the take, or null when it would
 * be refused. Reads only: nothing is taken, pressed, dropped or audited (the brain asks before an
 * Approve so a step-up can come first while the set stays unused; `redeemControl` checks it all
 * again). Not for email links (their page has `viewLink`).
 */
export async function peekControl<C>(
  deps: ApprovalDeps<C>,
  caller: C,
  press: RedeemPress,
): Promise<ControlAction | null> {
  if (press.channel === "email") return null;
  const checked = await checkedSet(deps, caller, press);
  return checked.ok ? checked.action : null;
}

const AUDITED_REFUSALS: ReadonlySet<PressRefusal> = new Set([
  "expired",
  "used",
  "wrong_person",
  "wrong_sender",
  "wrong_channel",
]);

/** Redeem one press of an approval control. */
export async function redeemControl<C>(
  deps: ApprovalDeps<C>,
  caller: C,
  press: RedeemPress,
): Promise<RedeemResult> {
  const refusedWords = approvalWords(press.locale);
  const refuse = async (
    reason: PressRefusal | "not_pending",
    set: StoredSetRow | null,
  ): Promise<RedeemResult> => {
    // A refusal on a set the person's academy holds is audited (ids and the reason only); an id
    // that matches nothing has no record to hang it on.
    if (set && (reason === "not_pending" || AUDITED_REFUSALS.has(reason)))
      await deps.audit(caller, {
        kind: "refused",
        setId: set.id,
        channel: set.channel,
        tool: set.tool,
        reason,
      });
    return {
      kind: "refused",
      reason,
      reply: reason === "typed_text" ? refusedWords.typed : refusedWords.expired,
    };
  };

  // ACA-2738: an email link never approves, changes or cancels: refused before anything is read.
  if (press.channel === "email")
    return { kind: "refused", reason: "typed_text", reply: refusedWords.inApp };

  const checked = await checkedSet(deps, caller, press);
  if (!checked.ok) return refuse(checked.reason, checked.set);
  const { set, action, source } = checked;

  // The paused question must still wait on exactly this preview.
  const pending = await deps.pendingApproval(caller, set.turnId);
  if (
    !pending ||
    pending.toolCallId !== set.toolCallId ||
    confirmationHash(pending.token) !== set.confirmationHash
  )
    return refuse("not_pending", set);

  const outcome = outcomeOf(action);
  if (!(await deps.takeSet(caller, set.id, outcome, deps.now()))) return refuse("used", set);

  if (action === "approve") {
    if (!(await deps.press(caller, pending.token, source, set.channel)))
      return refuse("not_pending", set);
  } else await deps.drop(caller, pending.token);

  await deps.audit(caller, {
    kind: "decided",
    setId: set.id,
    channel: set.channel,
    tool: set.tool,
    outcome,
  });
  await deps.publish(caller, {
    setId: set.id,
    channel: set.channel,
    turnId: set.turnId,
    toolCallId: set.toolCallId,
    outcome,
  });
  const words = approvalWords(set.locale);
  if (action === "approve")
    return {
      kind: "approved",
      setId: set.id,
      turnId: set.turnId,
      token: pending.token,
      reply: words.approved,
    };
  return {
    kind: action === "change" ? "change" : "cancelled",
    setId: set.id,
    turnId: set.turnId,
    token: pending.token,
    reply: action === "change" ? words.change_ask : words.cancelled,
  };
}

// --- the email page -------------------------------------------------------------------------------

export type LinkView =
  | {
      state: "open";
      action: ControlAction;
      preview: ControlPreview;
      expiresAt: number;
    }
  | { state: "closed"; message: string };

/**
 * What the signed-in page an email link opens shows. ACA-2738: always the closed message "approve
 * this change in the app", read from nothing (the link only opens the app; nothing on the page can
 * approve, change or cancel). Reads only (a mail scanner opening the link changes nothing).
 */
export async function viewLink<C>(
  _deps: ApprovalDeps<C>,
  _caller: C,
  link: { id: unknown; signature: unknown; locale?: string | null },
): Promise<LinkView> {
  return { state: "closed", message: approvalWords(link.locale).inApp };
}
