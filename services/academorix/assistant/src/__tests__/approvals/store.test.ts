import { randomUUID } from "node:crypto";

import { withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assistant, config } from "~encore/clients";

import { auditRecorded } from "../../../../../platform/audit/src/infra/topics";
import type { OpsWorld } from "../../../../scheduling/src/__tests__/test-world";
import { careWorld } from "../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../platform/service-kit/testing";
import { agentTurns } from "../../infra/cache";
import {
  confirmationState,
  consumeConfirmation,
  issueConfirmation,
  type ConfirmBinding,
} from "../../modules/chat/services/confirmations.service";
import { AssistantApprovalSetRow } from "../../database/entities/entities";
import { onAccountErased } from "../../modules/data_lifecycle/listeners/member-erasure.listener";
import { getOrm } from "../../database/orm";
import type { AssistantChannel } from "../../modules/ai_consent/functions/security/channel-rules";
import { sweepApprovalSets } from "../../modules/ai_consent/functions/approvals/api";
import { CONTROL_TTL_MS } from "../../modules/ai_consent/functions/approvals/control-rule";
import { assistantApprovalDecided } from "../../modules/ai_consent/functions/approvals/events";
import { signApprovalLink } from "../../modules/ai_consent/functions/approvals/link-signature";
import type { IssueResult, RedeemPress } from "../../modules/ai_consent/functions/approvals/redeem";
import {
  issueApprovalControls,
  redeemApprovalControl,
  setApprovalLinkKeyForTests,
} from "../../modules/ai_consent/functions/approvals/store";
import { APPROVAL_WORDS } from "../../modules/ai_consent/functions/approvals/words";

/*
 * ACA-2724 against the real store, confirmation store and paused-question store: the flag gate
 * (`ai.channels.*`, off by default), hashes only in assistant_approval_sets, single use, typed text,
 * another member, another academy (RLS), the email link endpoints as the signed-in member, the
 * audit of every approve / change / cancel, the decision topic (ids only), member erasure and the
 * sweep.
 */

type Caller = AuthData & { tenantID: string; userID: string };

function caller(a: AuthData): Caller {
  const { tenantID, userID } = a;
  if (typeof tenantID !== "string" || typeof userID !== "string") throw new Error("not a member");
  return { ...a, tenantID, userID };
}

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const PHONE = "+971500000101";
let A: OpsWorld;
let B: OpsWorld;

const flag = (tenantId: string, channel: AssistantChannel, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: `ai.channels.${channel}`,
      value,
      reason: "test",
    },
    { authData: operator },
  );

/** A question paused on a write in a chat app: its confirmation and its saved state. */
async function paused(a: Caller, channel: AssistantChannel) {
  const turnId = randomUUID();
  const binding: ConfirmBinding = {
    channel,
    tool: "book_session",
    args: '[["session","r1"]]',
    subject: '[["sessionId","evt_1"]]',
    turnId,
    toolCallId: "call_0",
  };
  const { token, expiresAt } = await issueConfirmation(a, binding);
  await agentTurns.set(
    { tenant: a.tenantID, user: a.userID, turn: turnId },
    {
      state: JSON.stringify({
        state: { turnId, pending: { kind: "approval", token, toolCallId: "call_0", channel } },
        meta: {},
      }),
    },
  );
  return { turnId, token, expiresAt, binding };
}

async function issue(a: Caller, channel: AssistantChannel) {
  const q = await paused(a, channel);
  const out: IssueResult = await issueApprovalControls(a, {
    channel,
    senderId: channel === "email" ? "olive@example.test" : PHONE,
    turnId: q.turnId,
    toolCallId: "call_0",
    tool: "book_session",
    confirmationToken: q.token,
    confirmationExpiresAt: q.expiresAt,
    preview: { title: "Book U10 training", lines: ["Saturday 10:00", "Adam"] },
    locale: "en",
    emailBase: "https://falcons.academorix.com",
  });
  return { q, out };
}

function whatsappIds(out: IssueResult) {
  if (out.kind !== "controls" || out.form.channel !== "whatsapp") throw new Error("no controls");
  const m = out.form.messages.at(-1);
  if (m?.type !== "interactive" || m.interactive.type !== "button") throw new Error("no buttons");
  const [approve, change, cancel] = m.interactive.action.buttons.map((b) => b.reply.id);
  return { approve: approve ?? "", change: change ?? "", cancel: cancel ?? "" };
}

/** The email link key the store signs with in these tests. */
const LINK_KEY = "test-approval-link-key";

/**
 * An email approval link as an inbox from before ACA-2738 may still hold one: `c` a control id, `s`
 * a valid signature with the store's link key (`setApprovalLinkKeyForTests` below). Since ACA-2738
 * (CTO ruling 4, 30 Nov) email issues no controls, so the test signs one itself.
 */
function signedEmailLink(action: "approve" | "change" | "cancel" = "approve") {
  const c = randomUUID();
  return { c, s: signApprovalLink(LINK_KEY, c, action, Date.now() + CONTROL_TTL_MS) };
}

const rows = (tenantId: string) =>
  getOrm().then((orm) =>
    withTenant(orm, { tenantID: tenantId }, (em) => em.find(AssistantApprovalSetRow, {})),
  );

beforeAll(async () => {
  A = await careWorld("approvals-a");
  B = await careWorld("approvals-b");
  setApprovalLinkKeyForTests(LINK_KEY);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the flag gate", () => {
  it("while ai.channels.whatsapp is off: no controls, and a press reads nothing", async () => {
    const g = caller(A.guardian);
    const { out } = await issue(g, "whatsapp");
    expect(out).toMatchObject({ kind: "in_app", text: APPROVAL_WORDS.en.inApp });
    expect(
      await redeemApprovalControl(g, {
        channel: "whatsapp",
        kind: "button",
        presentedId: "ap.AAAAAAAAAAAAAAAAAAAAAA",
        senderId: PHONE,
      }),
    ).toMatchObject({ kind: "refused", reply: APPROVAL_WORDS.en.expired });
  });
});

describe("WhatsApp controls on the real store", () => {
  beforeAll(async () => {
    await flag(A.tenantId, "whatsapp", true);
    await flag(B.tenantId, "whatsapp", true);
  });

  it("stores hashes only, then Approve records the press and the write may run once", async () => {
    const g = caller(A.guardian);
    const audits = vi.spyOn(auditRecorded, "publish");
    const decided = vi.spyOn(assistantApprovalDecided, "publish");
    const { q, out } = await issue(g, "whatsapp");
    const ids = whatsappIds(out);
    const stored = JSON.stringify(await rows(A.tenantId));
    for (const id of Object.values(ids)) expect(stored).not.toContain(id);
    expect(stored).not.toContain(q.token);
    expect(stored).not.toContain(PHONE);

    expect(await confirmationState(g, q.token, q.binding)).toBe("waiting");
    const r = await redeemApprovalControl(g, {
      channel: "whatsapp",
      kind: "button",
      presentedId: ids.approve,
      senderId: PHONE,
    });
    expect(r).toMatchObject({ kind: "approved", turnId: q.turnId, token: q.token });
    expect(await confirmationState(g, q.token, q.binding)).toBe("approved");
    expect(await consumeConfirmation(g, q.token, q.binding)).not.toBeNull();

    expect(audits).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "assistant.approval_approved",
        target: expect.objectContaining({ type: "ai_approval", label: "book_session" }),
      }),
    );
    expect(decided).toHaveBeenCalledWith(
      expect.objectContaining({ turnId: q.turnId, outcome: "approved", channel: "whatsapp" }),
    );
    // Ids only on the topic and in the audit.
    expect(JSON.stringify([audits.mock.calls, decided.mock.calls])).not.toContain(q.token);
    expect(JSON.stringify([audits.mock.calls, decided.mock.calls])).not.toContain("Adam");
    // The set is used and its preview gone.
    const row = (await rows(A.tenantId)).find((x) => x.turnId === q.turnId);
    expect(row).toMatchObject({ outcome: "approved", previewTitle: null, previewLines: null });
  });

  it("replay: the same button again answers the fixed message and is audited as refused", async () => {
    const g = caller(A.guardian);
    const { out } = await issue(g, "whatsapp");
    const ids = whatsappIds(out);
    const press: RedeemPress = {
      channel: "whatsapp",
      kind: "button",
      presentedId: ids.approve,
      senderId: PHONE,
    };
    expect((await redeemApprovalControl(g, press)).kind).toBe("approved");
    const audits = vi.spyOn(auditRecorded, "publish");
    expect(await redeemApprovalControl(g, press)).toMatchObject({
      kind: "refused",
      reply: APPROVAL_WORDS.en.expired,
    });
    expect(audits).toHaveBeenCalledWith(
      expect.objectContaining({ action: "assistant.approval_refused" }),
    );
  });

  it("Cancel drops the confirmation; the set's Approve is dead after it", async () => {
    const g = caller(A.guardian);
    const { q, out } = await issue(g, "whatsapp");
    const ids = whatsappIds(out);
    const audits = vi.spyOn(auditRecorded, "publish");
    expect(
      await redeemApprovalControl(g, {
        channel: "whatsapp",
        kind: "button",
        presentedId: ids.cancel,
        senderId: PHONE,
      }),
    ).toMatchObject({ kind: "cancelled", reply: APPROVAL_WORDS.en.cancelled });
    expect(await confirmationState(g, q.token, q.binding)).toBe("none");
    expect(audits).toHaveBeenCalledWith(
      expect.objectContaining({ action: "assistant.approval_cancelled" }),
    );
    expect(
      await redeemApprovalControl(g, {
        channel: "whatsapp",
        kind: "button",
        presentedId: ids.approve,
        senderId: PHONE,
      }),
    ).toMatchObject({ kind: "refused" });
  });

  it("Change drops the confirmation and asks what to change, audited", async () => {
    const g = caller(A.guardian);
    const { q, out } = await issue(g, "whatsapp");
    const audits = vi.spyOn(auditRecorded, "publish");
    expect(
      await redeemApprovalControl(g, {
        channel: "whatsapp",
        kind: "button",
        presentedId: whatsappIds(out).change,
        senderId: PHONE,
      }),
    ).toMatchObject({ kind: "change", reply: APPROVAL_WORDS.en.change_ask });
    expect(await confirmationState(g, q.token, q.binding)).toBe("none");
    expect(audits).toHaveBeenCalledWith(
      expect.objectContaining({ action: "assistant.approval_changed" }),
    );
  });

  it("typed text never approves, even the exact id", async () => {
    const g = caller(A.guardian);
    const { q, out } = await issue(g, "whatsapp");
    const ids = whatsappIds(out);
    for (const text of [ids.approve, "yes", "Approve"])
      expect(
        await redeemApprovalControl(g, {
          channel: "whatsapp",
          kind: "text",
          presentedId: text,
          senderId: PHONE,
        }),
      ).toMatchObject({ kind: "refused", reason: "typed_text", reply: APPROVAL_WORDS.en.typed });
    expect(await confirmationState(g, q.token, q.binding)).toBe("waiting");
  });

  it("another member of the academy can't press it; neither can another academy", async () => {
    const g = caller(A.guardian);
    const { q, out } = await issue(g, "whatsapp");
    const ids = whatsappIds(out);
    const press: RedeemPress = {
      channel: "whatsapp",
      kind: "button",
      presentedId: ids.approve,
      senderId: PHONE,
    };
    expect(await redeemApprovalControl(caller(A.otherGuardian), press)).toMatchObject({
      kind: "refused",
      reason: "wrong_person",
    });
    expect(await redeemApprovalControl(caller(B.guardian), press)).toMatchObject({
      kind: "refused",
      reason: "unknown",
    });
    expect(await confirmationState(g, q.token, q.binding)).toBe("waiting");
    // The owner pressing for the family is someone else too.
    expect(await redeemApprovalControl(caller(A.owner), press)).toMatchObject({ kind: "refused" });
    expect((await redeemApprovalControl(g, press)).kind).toBe("approved");
  });

  it("an expired set answers the fixed message", async () => {
    const g = caller(A.guardian);
    const { out } = await issue(g, "whatsapp");
    const ids = whatsappIds(out);
    const at = Date.now() + CONTROL_TTL_MS + 1_000;
    vi.spyOn(Date, "now").mockReturnValue(at);
    expect(
      await redeemApprovalControl(g, {
        channel: "whatsapp",
        kind: "button",
        presentedId: ids.approve,
        senderId: PHONE,
      }),
    ).toMatchObject({ kind: "refused", reply: APPROVAL_WORDS.en.expired });
  });

  it("RLS fails closed: without the academy set, no rows; another academy sees none", async () => {
    const orm = await getOrm();
    const all = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_approval_sets");
    expect(all[0]?.n).toBe("0");
    const ownCount = (await rows(A.tenantId)).length;
    expect(ownCount).toBeGreaterThan(0);
    const fromB = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.count(AssistantApprovalSetRow, { tenantId: A.tenantId }),
    );
    expect(fromB).toBe(0);
  });
});

/*
 * ACA-2738 (CTO ruling 4, 30 Nov): email is strict. No approval controls are issued for email (the
 * write is approved in the app); the page an email link opens answers only "approve it in the app"
 * and reads nothing; a press is refused on the server whatever the link carries. These cases
 * replaced the ACA-2724 ones that expected an email link to open and approve.
 */
describe("email links on the signed-in page", () => {
  beforeAll(async () => {
    await flag(A.tenantId, "email", true);
  });

  it("email issues no controls and keeps no set: approve in the app", async () => {
    const g = caller(A.guardian);
    const before = (await rows(A.tenantId)).length;
    const { q, out } = await issue(g, "email");
    expect(out).toMatchObject({
      kind: "in_app",
      reason: "no_link",
      text: APPROVAL_WORDS.en.inApp,
    });
    expect((await rows(A.tenantId)).length).toBe(before);
    expect(await confirmationState(g, q.token, q.binding)).toBe("waiting");
  });

  it("a validly signed link (one already in an inbox) views only the in-app line and presses nothing", async () => {
    const g = caller(A.guardian);
    const { q } = await issue(g, "email");
    const link = signedEmailLink("approve");
    const audits = vi.spyOn(auditRecorded, "publish");
    const decided = vi.spyOn(assistantApprovalDecided, "publish");
    expect(await assistant.approvalLinkView(link, { authData: A.guardian })).toMatchObject({
      state: "closed",
      action: null,
      preview: null,
      message: APPROVAL_WORDS.en.inApp,
    });
    for (const action of ["approve", "change", "cancel"] as const)
      expect(
        await assistant.approvalLinkPress(signedEmailLink(action), { authData: A.guardian }),
      ).toEqual({ outcome: "refused", message: APPROVAL_WORDS.en.inApp });
    expect(await confirmationState(g, q.token, q.binding)).toBe("waiting");
    expect(audits).not.toHaveBeenCalled();
    expect(decided).not.toHaveBeenCalled();
  });

  it("no link key: email offers no links, approve in the app", async () => {
    setApprovalLinkKeyForTests(null);
    try {
      const { out } = await issue(caller(A.guardian), "email");
      expect(out).toMatchObject({ kind: "in_app", reason: "no_link" });
    } finally {
      setApprovalLinkKeyForTests(LINK_KEY);
    }
  });

  it("while ai.channels.email is off, the page is closed", async () => {
    await flag(A.tenantId, "email", false);
    try {
      expect(
        await assistant.approvalLinkView(signedEmailLink("approve"), { authData: A.guardian }),
      ).toMatchObject({ state: "closed", message: APPROVAL_WORDS.en.expired });
    } finally {
      await flag(A.tenantId, "email", true);
    }
  });
});

describe("retention and erasure", () => {
  it("the sweep clears expired previews, then deletes rows 30 days after expiry", async () => {
    await flag(A.tenantId, "whatsapp", true);
    await issue(caller(A.guardian), "whatsapp");
    const later = new Date(Date.now() + CONTROL_TTL_MS + 60_000).toISOString();
    const first = await sweepApprovalSets({ at: later });
    expect(first.cleared).toBeGreaterThan(0);
    expect((await rows(A.tenantId)).every((r) => r.previewTitle === null)).toBe(true);
    const month = new Date(Date.now() + 31 * 24 * 60 * 60_000).toISOString();
    await sweepApprovalSets({ at: month });
    expect(await rows(A.tenantId)).toEqual([]);
  });

  it("a member's erasure deletes their approval sets in every academy", async () => {
    await flag(A.tenantId, "whatsapp", true);
    const g = caller(A.guardian);
    await issue(g, "whatsapp");
    expect((await rows(A.tenantId)).some((r) => r.userId === g.userID)).toBe(true);
    const out = await onAccountErased({ version: 1, userId: g.userID });
    expect(out.approvals).toBeGreaterThan(0);
    expect((await rows(A.tenantId)).some((r) => r.userId === g.userID)).toBe(false);
  });
});
