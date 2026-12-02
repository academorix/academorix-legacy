import { describe, expect, it } from "vitest";

import { pressAllowed } from "../../modules/chat/functions/confirm-rule.function";
import {
  approvalSourceAccepted,
  type AcceptedApprovalSource,
} from "../../modules/ai_consent/functions/security/approval-source";
import type { AssistantChannel } from "../../modules/ai_consent/functions/security/channel-rules";
import {
  confirmationHash,
  CONTROL_TTL_MS,
  controlIdHash,
  newControlId,
  senderHash,
  type ControlOutcome,
} from "../../modules/ai_consent/functions/approvals/control-rule";
import {
  approvalLinkKeyFrom,
  approvalLinkSignatureValid,
  DEV_APPROVAL_LINK_KEY,
  signApprovalLink,
} from "../../modules/ai_consent/functions/approvals/link-signature";
import {
  issueControls,
  redeemControl,
  viewLink,
  type ApprovalAuditEvent,
  type ApprovalDecision,
  type ApprovalDeps,
  type IssueInput,
  type NewSetRow,
  type RedeemPress,
  type StoredSetRow,
} from "../../modules/ai_consent/functions/approvals/redeem";
import { APPROVAL_WORDS } from "../../modules/ai_consent/functions/approvals/words";

/*
 * ACA-2724: issuing and redeeming approval controls end to end over an in-memory store that keeps
 * the academy boundary (as RLS does). The HIGH set: replay and reuse, typed-text approval,
 * self-approval (no source a model can produce counts), another member and another academy,
 * another sender and channel, expiry, a race, a preview that can't travel, and every decision
 * audited. ACA-2738: email is strict, so no email controls are issued and an email link, however
 * well signed, never approves, changes or cancels.
 */

interface Caller {
  tenant: string;
  user: string;
}

const KEY = "test-approval-link-key";
const PHONE = "+971500000001";

function world(opts: { linkKey?: string | null; held?: boolean } = {}) {
  let now = 1_800_000_000_000;
  let seq = 0;
  const sets = new Map<string, StoredSetRow & { tenant: string }>();
  // The paused questions and the confirmation store, keyed by academy + member.
  const pending = new Map<string, { token: string; toolCallId: string }>();
  const confirmations = new Map<
    string,
    { channel: string; pressedBy: AcceptedApprovalSource | null }
  >();
  const audits: { caller: Caller; e: ApprovalAuditEvent }[] = [];
  const published: ApprovalDecision[] = [];
  const dropped: string[] = [];
  const k = (c: Caller, x: string) => `${c.tenant}/${c.user}/${x}`;

  const deps: ApprovalDeps<Caller> = {
    now: () => now,
    personOf: (c) => ({ tenantId: c.tenant, userId: c.user }),
    insertSet: async (c, row: NewSetRow) => {
      const id = `set_${++seq}`;
      sets.set(id, {
        id,
        tenant: c.tenant,
        tenantId: c.tenant,
        userId: c.user,
        channel: row.channel,
        senderHash: row.senderHash,
        approveHash: row.approveHash,
        changeHash: row.changeHash,
        cancelHash: row.cancelHash,
        expiresAt: row.expiresAt,
        usedAt: null,
        turnId: row.turnId,
        toolCallId: row.toolCallId,
        tool: row.tool,
        confirmationHash: row.confirmationHash,
        locale: row.locale,
        preview: row.preview,
      });
      return id;
    },
    // RLS: only the caller's own academy's rows are visible.
    findSet: async (c, h) =>
      [...sets.values()].find(
        (s) =>
          s.tenant === c.tenant &&
          (s.approveHash === h || s.changeHash === h || s.cancelHash === h),
      ) ?? null,
    takeSet: async (c, id, _outcome: ControlOutcome, at) => {
      const s = sets.get(id);
      if (!s || s.tenant !== c.tenant || s.usedAt !== null || s.expiresAt <= at) return false;
      s.usedAt = at;
      s.preview = null;
      return true;
    },
    pendingApproval: async (c, turnId) => pending.get(k(c, turnId)) ?? null,
    // As confirmations.ts pressConfirmation: this channel's confirmation, once, from an accepted source.
    press: async (c, token, source, channel: AssistantChannel) => {
      const conf = confirmations.get(k(c, token));
      if (!conf || conf.channel !== channel || conf.pressedBy || !approvalSourceAccepted(source))
        return false;
      conf.pressedBy = source;
      return true;
    },
    drop: async (c, token) => {
      confirmations.delete(k(c, token));
      dropped.push(token);
    },
    audit: async (caller, e) => {
      audits.push({ caller, e });
    },
    publish: async (_c, d) => {
      published.push(d);
    },
    linkKey: () => (opts.linkKey === undefined ? KEY : opts.linkKey),
    heldReasons: (text) => (opts.held || /diagnos/i.test(text) ? ["special_category"] : []),
  };

  /** A paused question waiting on a write in a channel. */
  function pause(c: Caller, channel: AssistantChannel, turnId = `turn-${++seq}`) {
    const token = `tok-${seq}`;
    pending.set(k(c, turnId), { token, toolCallId: "call_0" });
    confirmations.set(k(c, token), { channel, pressedBy: null });
    return { turnId, token };
  }

  const input = (
    c: Caller,
    channel: AssistantChannel,
    over: Partial<IssueInput> = {},
  ): IssueInput => {
    const p = pause(c, channel);
    return {
      channel,
      senderId: channel === "email" ? "maya@example.com" : PHONE,
      turnId: p.turnId,
      toolCallId: "call_0",
      tool: "book_session",
      confirmationToken: p.token,
      confirmationExpiresAt: now + CONTROL_TTL_MS,
      preview: {
        title: "Book U12 training",
        lines: ["Saturday 10:00", "Maya"],
        amount: { amountMinor: 5000, currency: "AED" },
      },
      locale: "en",
      emailBase: "https://falcons.academorix.com",
      ...over,
    };
  };

  return {
    deps,
    sets,
    pending,
    confirmations,
    audits,
    published,
    dropped,
    input,
    pause,
    advance: (ms: number) => {
      now += ms;
    },
    k,
  };
}

const A: Caller = { tenant: "ten_a", user: "usr_a" };
const A2: Caller = { tenant: "ten_a", user: "usr_a2" };
const B: Caller = { tenant: "ten_b", user: "usr_a" };

type Issued = Extract<Awaited<ReturnType<typeof issueControls>>, { kind: "controls" }>;

/** The ids the channel carried, read back from the form the way a provider returns them. */
function idsOf(issued: Issued): { approve: string; change: string; cancel: string } {
  const f = issued.form;
  if (f.channel === "whatsapp") {
    const m = f.messages.at(-1);
    if (m?.type !== "interactive" || m.interactive.type !== "button") throw new Error("no buttons");
    const [a, ch, ca] = m.interactive.action.buttons.map((b) => b.reply.id);
    return { approve: a ?? "", change: ch ?? "", cancel: ca ?? "" };
  }
  if (f.channel === "telegram") {
    const kb = f.messages.at(-1)?.reply_markup?.inline_keyboard ?? [];
    return {
      approve: kb[0]?.[0]?.callback_data ?? "",
      change: kb[1]?.[0]?.callback_data ?? "",
      cancel: kb[1]?.[1]?.callback_data ?? "",
    };
  }
  if (f.channel === "apple") {
    const m = f.messages.at(-1);
    if (m?.type !== "listPicker") throw new Error("no picker");
    const [a, ch, ca] = m.listPicker.sections[0]?.items.map((i) => i.identifier) ?? [];
    return { approve: a ?? "", change: ch ?? "", cancel: ca ?? "" };
  }
  const by = (a: string) => {
    const url = new URL(f.email.links.find((l) => l.action === a)?.url ?? "https://x.invalid");
    return url.searchParams.get("c") ?? "";
  };
  return { approve: by("approve"), change: by("change"), cancel: by("cancel") };
}

async function issue(
  w: ReturnType<typeof world>,
  c: Caller,
  channel: AssistantChannel,
  over: Partial<IssueInput> = {},
) {
  const input = w.input(c, channel, over);
  const out = await issueControls(w.deps, c, input);
  if (out.kind !== "controls") throw new Error(`no controls: ${out.reason}`);
  return { out, input, ids: idsOf(out) };
}

const button = (id: string, over: Partial<RedeemPress> = {}): RedeemPress => ({
  channel: "whatsapp",
  kind: "button",
  presentedId: id,
  senderId: PHONE,
  ...over,
});

/**
 * ACA-2738: email no longer issues controls, so a set stored for email (as one issued before the
 * strict rule would be) is written straight into the store, its question paused on it.
 */
async function emailSet(w: ReturnType<typeof world>, c: Caller) {
  const { turnId, token } = w.pause(c, "email");
  const ids = { approve: newControlId(), change: newControlId(), cancel: newControlId() };
  const expiresAt = w.deps.now() + CONTROL_TTL_MS;
  const set = await w.deps.insertSet(c, {
    channel: "email",
    senderHash: senderHash("email", "maya@example.com"),
    turnId,
    toolCallId: "call_0",
    tool: "book_session",
    confirmationHash: confirmationHash(token),
    approveHash: controlIdHash(ids.approve),
    changeHash: controlIdHash(ids.change),
    cancelHash: controlIdHash(ids.cancel),
    locale: "en",
    preview: { title: "Book U12 training", lines: ["Saturday 10:00"], amount: null },
    createdAt: w.deps.now(),
    expiresAt,
  });
  return { set, ids, token, expiresAt };
}

describe("issueControls", () => {
  const chatApps: AssistantChannel[] = ["whatsapp", "telegram", "apple"];
  it.each(chatApps)(
    "%s: three distinct ids, stored only as hashes, tied to the preview",
    async (channel) => {
      const w = world();
      const { out, ids, input } = await issue(w, A, channel);
      expect(new Set(Object.values(ids)).size).toBe(3);
      const row = w.sets.get(out.setId);
      expect(row).toBeDefined();
      const stored = JSON.stringify(row);
      for (const id of Object.values(ids)) expect(stored).not.toContain(id);
      expect(stored).not.toContain(input.confirmationToken);
      expect(stored).not.toContain(PHONE);
      expect(row?.turnId).toBe(input.turnId);
    },
  );

  it("ACA-2738: email never gets controls, with or without a link key: approve in the app", async () => {
    for (const linkKey of [KEY, null]) {
      const w = world({ linkKey });
      const out = await issueControls(w.deps, A, w.input(A, "email"));
      expect(out).toEqual({ kind: "in_app", text: APPROVAL_WORDS.en.inApp, reason: "no_link" });
      expect(w.sets.size).toBe(0);
    }
  });

  it("a preview carrying special-category words never goes to a chat app", async () => {
    const w = world();
    const out = await issueControls(
      w.deps,
      A,
      w.input(A, "whatsapp", { preview: { title: "Note", lines: ["Diagnosis: asthma"] } }),
    );
    expect(out).toMatchObject({ kind: "in_app", reason: "held" });
    expect(w.sets.size).toBe(0);
  });

  it("refuses an expired confirmation and missing bindings", async () => {
    const w = world();
    expect(
      await issueControls(w.deps, A, w.input(A, "whatsapp", { confirmationExpiresAt: 0 })),
    ).toMatchObject({ kind: "in_app", reason: "expired" });
    expect(await issueControls(w.deps, A, w.input(A, "whatsapp", { senderId: " " }))).toMatchObject(
      {
        kind: "in_app",
        reason: "invalid",
      },
    );
    expect(
      await issueControls(w.deps, A, w.input(A, "whatsapp", { confirmationToken: "" })),
    ).toMatchObject({ kind: "in_app", reason: "invalid" });
  });

  it("bounds the stored preview", async () => {
    const w = world();
    const { out } = await issue(w, A, "telegram", {
      preview: { title: "t".repeat(500), lines: Array.from({ length: 20 }, () => "l".repeat(400)) },
    });
    const p = w.sets.get(out.setId)?.preview;
    expect(p?.title.length).toBe(120);
    expect(p?.lines.length).toBe(8);
    expect(p?.lines[0]?.length).toBe(200);
  });
});

describe("redeemControl: approve, change, cancel", () => {
  it("Approve records the press on this channel's confirmation and hands the turn back", async () => {
    const w = world();
    const { ids, input, out } = await issue(w, A, "whatsapp");
    const r = await redeemControl(w.deps, A, button(ids.approve));
    expect(r).toEqual({
      kind: "approved",
      setId: out.setId,
      turnId: input.turnId,
      token: input.confirmationToken,
      reply: APPROVAL_WORDS.en.approved,
    });
    expect(w.confirmations.get(w.k(A, input.confirmationToken))?.pressedBy).toBe("channel_button");
    expect(w.audits.map((a) => a.e)).toEqual([
      {
        kind: "decided",
        setId: out.setId,
        channel: "whatsapp",
        tool: "book_session",
        outcome: "approved",
      },
    ]);
    expect(w.published).toEqual([
      {
        setId: out.setId,
        channel: "whatsapp",
        turnId: input.turnId,
        toolCallId: "call_0",
        outcome: "approved",
      },
    ]);
    // The published decision and the audit carry ids only.
    expect(JSON.stringify([w.audits, w.published])).not.toContain(input.confirmationToken);
    expect(JSON.stringify([w.audits, w.published])).not.toContain("Maya");
  });

  const declines: ["change" | "cancel", "change" | "cancelled", string][] = [
    ["change", "change", APPROVAL_WORDS.en.change_ask],
    ["cancel", "cancelled", APPROVAL_WORDS.en.cancelled],
  ];
  it.each(declines)("%s drops the confirmation and is audited", async (action, kind, reply) => {
    const w = world();
    const { ids, input, out } = await issue(w, A, "telegram");
    const r = await redeemControl(w.deps, A, button(ids[action], { channel: "telegram" }));
    expect(r).toMatchObject({ kind, reply, turnId: input.turnId });
    expect(w.dropped).toEqual([input.confirmationToken]);
    expect(w.confirmations.has(w.k(A, input.confirmationToken))).toBe(false);
    expect(w.audits.at(-1)?.e).toEqual({
      kind: "decided",
      setId: out.setId,
      channel: "telegram",
      tool: "book_session",
      outcome: kind,
    });
  });

  it("Apple: a list-picker pick is a press", async () => {
    const w = world();
    const { ids } = await issue(w, A, "apple");
    expect(await redeemControl(w.deps, A, button(ids.approve, { channel: "apple" }))).toMatchObject(
      { kind: "approved" },
    );
  });

  it("answers in the set's language", async () => {
    const w = world();
    const { ids } = await issue(w, A, "whatsapp", { locale: "ar-AE" });
    expect(await redeemControl(w.deps, A, button(ids.cancel))).toMatchObject({
      reply: APPROVAL_WORDS.ar.cancelled,
    });
  });
});

describe("redeemControl: adversarial (HIGH set)", () => {
  it("replay: the same press twice runs once; the second answers the fixed message", async () => {
    const w = world();
    const { ids } = await issue(w, A, "whatsapp");
    expect((await redeemControl(w.deps, A, button(ids.approve))).kind).toBe("approved");
    expect(await redeemControl(w.deps, A, button(ids.approve))).toEqual({
      kind: "refused",
      reason: "used",
      reply: APPROVAL_WORDS.en.expired,
    });
    expect(w.audits.filter((a) => a.e.kind === "decided")).toHaveLength(1);
    expect(w.audits.at(-1)?.e).toMatchObject({ kind: "refused", reason: "used" });
  });

  it("reuse: after Cancel, the set's Approve is dead too", async () => {
    const w = world();
    const { ids, input } = await issue(w, A, "whatsapp");
    await redeemControl(w.deps, A, button(ids.cancel));
    expect(await redeemControl(w.deps, A, button(ids.approve))).toMatchObject({
      kind: "refused",
      reply: APPROVAL_WORDS.en.expired,
    });
    expect(w.confirmations.has(w.k(A, input.confirmationToken))).toBe(false);
  });

  it("a race: two presses at once, exactly one is taken", async () => {
    const w = world();
    const { ids } = await issue(w, A, "whatsapp");
    const [x, y] = await Promise.all([
      redeemControl(w.deps, A, button(ids.approve)),
      redeemControl(w.deps, A, button(ids.cancel)),
    ]);
    expect([x.kind, y.kind].filter((k) => k !== "refused")).toHaveLength(1);
  });

  it("expired: after the set's expiry, nothing runs and the fixed message answers", async () => {
    const w = world();
    const { ids, input } = await issue(w, A, "whatsapp");
    w.advance(CONTROL_TTL_MS + 1);
    expect(await redeemControl(w.deps, A, button(ids.approve))).toEqual({
      kind: "refused",
      reason: "expired",
      reply: APPROVAL_WORDS.en.expired,
    });
    expect(w.confirmations.get(w.k(A, input.confirmationToken))?.pressedBy).toBeNull();
  });

  it("typed text never approves: the exact id typed, or 'yes', is never looked up", async () => {
    const w = world();
    const { ids, input } = await issue(w, A, "whatsapp");
    let lookups = 0;
    const counting: ApprovalDeps<Caller> = {
      ...w.deps,
      findSet: async (c, h) => {
        lookups += 1;
        return w.deps.findSet(c, h);
      },
    };
    for (const text of [ids.approve, "yes", "Approve", "approved", `approve ${ids.approve}`])
      expect(await redeemControl(counting, A, button(text, { kind: "text" }))).toEqual({
        kind: "refused",
        reason: "typed_text",
        reply: APPROVAL_WORDS.en.typed,
      });
    expect(lookups).toBe(0);
    expect(w.confirmations.get(w.k(A, input.confirmationToken))?.pressedBy).toBeNull();
    // The set is still open for the real button.
    expect((await redeemControl(w.deps, A, button(ids.approve))).kind).toBe("approved");
  });

  it("self-approval: no source a model can produce is ever recorded (confirm-rule pressAllowed)", () => {
    const found = {
      channel: "whatsapp",
      tool: "book_session",
      args: "[]",
      subject: "[]",
      turnId: "t",
      toolCallId: "call_0",
      expiresAt: Date.now() + 60_000,
    };
    for (const source of ["tool_input", "chat_text", "model_text", "channel_text", "approved", ""])
      expect(pressAllowed(found, source, Date.now(), "whatsapp")).toBe(false);
    expect(pressAllowed(found, "channel_button", Date.now(), "whatsapp")).toBe(true);
    // A press for another channel's confirmation, or a chat card's (no press needed), never counts.
    expect(pressAllowed(found, "channel_button", Date.now(), "telegram")).toBe(false);
    expect(pressAllowed({ ...found, channel: "chat" }, "channel_button", Date.now(), "chat")).toBe(
      false,
    );
    expect(
      pressAllowed({ ...found, pressedBy: "channel_button" }, "channel_button", Date.now()),
    ).toBe(false);
  });

  it("self-approval: a chat-card confirmation (no press needed) can't be pressed from a channel", async () => {
    const w = world();
    const { ids, input } = await issue(w, A, "whatsapp");
    // The question's confirmation belongs to another channel than the controls.
    w.confirmations.set(w.k(A, input.confirmationToken), { channel: "chat", pressedBy: null });
    expect(await redeemControl(w.deps, A, button(ids.approve))).toMatchObject({
      kind: "refused",
      reason: "not_pending",
    });
  });

  it("another member of the same academy can't press someone's controls", async () => {
    const w = world();
    const { ids, input } = await issue(w, A, "whatsapp");
    expect(await redeemControl(w.deps, A2, button(ids.approve))).toMatchObject({
      kind: "refused",
      reason: "wrong_person",
      reply: APPROVAL_WORDS.en.expired,
    });
    expect(w.confirmations.get(w.k(A, input.confirmationToken))?.pressedBy).toBeNull();
    expect(w.audits.at(-1)?.e).toMatchObject({ kind: "refused", reason: "wrong_person" });
  });

  it("tenant isolation: another academy's link never finds the set", async () => {
    const w = world();
    const { ids, input } = await issue(w, A, "whatsapp");
    expect(await redeemControl(w.deps, B, button(ids.approve))).toEqual({
      kind: "refused",
      reason: "unknown",
      reply: APPROVAL_WORDS.en.expired,
    });
    expect(w.audits).toHaveLength(0);
    expect(w.confirmations.get(w.k(A, input.confirmationToken))?.pressedBy).toBeNull();
  });

  it("a forwarded id from another phone, or on another channel, is refused", async () => {
    const w = world();
    const { ids } = await issue(w, A, "whatsapp");
    expect(
      await redeemControl(w.deps, A, button(ids.approve, { senderId: "+971500000009" })),
    ).toMatchObject({ reason: "wrong_sender" });
    expect(
      await redeemControl(w.deps, A, button(ids.approve, { channel: "telegram" })),
    ).toMatchObject({ reason: "wrong_channel" });
  });

  it("a question that no longer waits on this preview refuses the press and keeps the set", async () => {
    const w = world();
    const { ids, input } = await issue(w, A, "whatsapp");
    // The model moved on: a new preview replaced the one these controls were for.
    w.pending.set(w.k(A, input.turnId), { token: "tok-other", toolCallId: "call_1" });
    expect(await redeemControl(w.deps, A, button(ids.approve))).toMatchObject({
      reason: "not_pending",
      reply: APPROVAL_WORDS.en.expired,
    });
    w.pending.delete(w.k(A, input.turnId));
    expect(await redeemControl(w.deps, A, button(ids.approve))).toMatchObject({
      reason: "not_pending",
    });
  });

  it("an unknown or malformed id answers the same fixed message as a used one", async () => {
    const w = world();
    await issue(w, A, "whatsapp");
    const unknown = await redeemControl(w.deps, A, button(newControlId()));
    const malformed = await redeemControl(w.deps, A, button("ax.b0"));
    expect(unknown.reply).toBe(APPROVAL_WORDS.en.expired);
    expect(malformed.reply).toBe(APPROVAL_WORDS.en.expired);
  });

  it("ACA-2738: an email link never approves, changes or cancels, even correctly signed", async () => {
    // A set stored for email (as before ACA-2738), its question paused on this very preview, and
    // links signed with the real key: every press is refused before anything is read.
    const w = world();
    const { set, ids, token, expiresAt } = await emailSet(w, A);
    for (const action of ["approve", "change", "cancel"] as const) {
      const r = await redeemControl(w.deps, A, {
        channel: "email",
        kind: "link",
        presentedId: ids[action],
        signature: signApprovalLink(KEY, ids[action], action, expiresAt),
      });
      expect(r).toEqual({ kind: "refused", reason: "typed_text", reply: APPROVAL_WORDS.en.inApp });
    }
    expect(w.sets.get(set)?.usedAt).toBeNull(); // nothing taken
    expect(w.confirmations.get(w.k(A, token))?.pressedBy).toBeNull(); // nothing pressed
    expect(w.dropped).toEqual([]); // nothing dropped
    expect(w.published).toEqual([]); // no decision reaches the email adapter
    expect(w.audits).toEqual([]);
  });

  it("ACA-2738: an email press of any kind, from anyone, is refused the same way", async () => {
    const w = world();
    const { ids, expiresAt } = await emailSet(w, A);
    for (const who of [A, A2, B])
      for (const kind of ["link", "button", "text"] as const)
        expect(
          await redeemControl(w.deps, who, {
            channel: "email",
            kind,
            presentedId: ids.approve,
            signature: signApprovalLink(KEY, ids.approve, "approve", expiresAt),
          }),
        ).toMatchObject({ kind: "refused", reply: APPROVAL_WORDS.en.inApp });
    expect(w.published).toEqual([]);
  });
});

describe("viewLink (the email page)", () => {
  it("ACA-2738: only says to approve in the app, reads nothing and changes nothing", async () => {
    const w = world();
    const { set, ids, token, expiresAt } = await emailSet(w, A);
    const reads: string[] = [];
    const deps = {
      ...w.deps,
      findSet: async (c: Caller, h: string) => {
        reads.push(h);
        return w.deps.findSet(c, h);
      },
    };
    for (const action of ["approve", "change", "cancel"] as const)
      expect(
        await viewLink(deps, A, {
          id: ids[action],
          signature: signApprovalLink(KEY, ids[action], action, expiresAt),
        }),
      ).toEqual({ state: "closed", message: APPROVAL_WORDS.en.inApp });
    expect(await viewLink(deps, A, { id: "x", signature: "y", locale: "ar" })).toEqual({
      state: "closed",
      message: APPROVAL_WORDS.ar.inApp,
    });
    expect(reads).toEqual([]);
    expect(w.sets.get(set)?.usedAt).toBeNull();
    expect(w.confirmations.get(w.k(A, token))?.pressedBy).toBeNull();
    expect(w.audits).toHaveLength(0);
  });
});

// --- ACA-2736: the reserved "unset" link key ------------------------------------------------------

describe('AssistantApprovalLinkKey reading "unset" (ACA-2736)', () => {
  const PROD = { cloud: "aws", type: "production" };
  const STAGING = { cloud: "gcp", type: "development" };
  const LOCAL = { cloud: "local", type: "development" };

  it("is no key in a deployed environment: no email links are offered", async () => {
    expect(approvalLinkKeyFrom("unset", PROD)).toBeNull();
    expect(approvalLinkKeyFrom("unset", STAGING)).toBeNull();
    expect(approvalLinkKeyFrom("", PROD)).toBeNull();
    expect(approvalLinkKeyFrom(undefined, PROD)).toBeNull();
    const w = world({ linkKey: approvalLinkKeyFrom("unset", PROD) });
    const out = await issueControls(w.deps, A, w.input(A, "email"));
    expect(out).toEqual({ kind: "in_app", text: APPROVAL_WORDS.en.inApp, reason: "no_link" });
    expect(w.sets.size).toBe(0);
  });

  it("a really set key is used as it is; only the exact value is the sentinel", () => {
    expect(approvalLinkKeyFrom(KEY, PROD)).toBe(KEY);
    expect(approvalLinkKeyFrom("Unset", PROD)).toBe("Unset");
    expect(approvalLinkKeyFrom(" unset", PROD)).toBe(" unset");
  });

  it("local runs and tests fall back to the development key, never to the sentinel", () => {
    expect(approvalLinkKeyFrom("unset", LOCAL)).toBe(DEV_APPROVAL_LINK_KEY);
    expect(approvalLinkKeyFrom("unset", { cloud: "aws", type: "test" })).toBe(
      DEV_APPROVAL_LINK_KEY,
    );
  });

  it('"unset" never signs, and nothing verifies under it (no forged link)', async () => {
    const w = world();
    const { ids, expiresAt } = await emailSet(w, A);
    expect(() => signApprovalLink("unset", ids.approve, "approve", expiresAt)).toThrow(
      "no approval link key",
    );
    const forged = signApprovalLink(DEV_APPROVAL_LINK_KEY, ids.approve, "approve", expiresAt);
    expect(approvalLinkSignatureValid("unset", ids.approve, "approve", expiresAt, forged)).toBe(
      false,
    );
    expect(
      approvalLinkSignatureValid(DEV_APPROVAL_LINK_KEY, ids.approve, "approve", expiresAt, forged),
    ).toBe(true);
  });
});
