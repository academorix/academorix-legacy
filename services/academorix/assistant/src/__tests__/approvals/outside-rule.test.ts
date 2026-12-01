import { describe, expect, it } from "vitest";

import { REFUSED_APPROVAL_SOURCES } from "../../modules/ai_consent/functions/security/approval-source";
import {
  DEFAULT_OUTSIDE_APPROVAL_MODE,
  OUTSIDE_APPROVAL_MODES,
  OUTSIDE_APPROVAL_MS,
  OUTSIDE_APPROVAL_NOTICE,
  acceptedSource,
  approvalIdShape,
  boundedPreview,
  channelButtonHash,
  channelButtonIdShape,
  elicitationAllowed,
  firstPartyPresser,
  inAppSource,
  newChannelButtonId,
  outsideApprovalExpiry,
  outsideApprovalModeError,
  outsidePressVerdict,
  outsidePreviewHash,
  outsideStandingOf,
  parseOutsideApprovalMode,
  previewHashShape,
  requesterKey,
  sessionKey,
  sessionKeyShape,
  tokenHash,
  type OutsideApprovalFacts,
  type OutsideApprovalMode,
  type OutsidePress,
  type PresserFacts,
} from "../../modules/ai_consent/functions/approvals/outside-rule";

/*
 * ACA-2723 (threat SA, RP): the pure rules of approvals for writes an outside assistant asked for.
 * Adversarial: a replayed approval, arguments changed after approval, a self-approval attempt
 * (tool input, typed text, the asking credential itself, a support session, an API key, an OAuth
 * credential), a switched-off or stricter academy mode, another person.
 */

const NOW = 1_800_000_000_000;
const preview = {
  title: "Book Under-10s training for Sam?",
  lines: ["Starts Sat 10:00", "Pay as you go: AED 50.00. Cancel before Fri 10:00 to get it back."],
  amount: { amountMinor: 5000, currency: "AED" },
};
const binding = {
  tool: "book_session",
  args: JSON.stringify([
    ["athleteId", "ath_1"],
    ["sessionId", "evt_1"],
  ]),
  subject: JSON.stringify({ sessionId: "evt_1", athleteId: "ath_1", quotedAmountMinor: 5000 }),
  preview,
};
const hash = outsidePreviewHash(binding);
const mcpSession = requesterKey({ kind: "session", sessionId: "sess-mcp" });
const oauth = requesterKey({ kind: "oauth", grantId: "ogr_1" });

const row = (over: Partial<OutsideApprovalFacts> = {}): OutsideApprovalFacts => ({
  userId: "usr_a",
  state: "pending",
  expiresAt: NOW + OUTSIDE_APPROVAL_MS,
  previewHash: hash,
  requester: oauth,
  askerSession: null,
  stepUpRequired: false,
  channelButtonHash: null,
  ...over,
});
const web = (over: Partial<PresserFacts> = {}): PresserFacts => ({
  method: "session_cookie",
  sessionRef: "sess-console",
  ...over,
});
const press = (
  over: Partial<OutsidePress> = {},
  mode: OutsideApprovalMode = "elicitation_or_app",
): OutsidePress => ({
  userId: "usr_a",
  previewHash: hash,
  mode,
  source: "in_app_press",
  presser: web(),
  ...over,
});

describe("the academy's approval mode (read on the server)", () => {
  it("defaults to the host's form or Academorix; a corrupt value is the strict app_only", () => {
    expect(parseOutsideApprovalMode(undefined)).toBe(DEFAULT_OUTSIDE_APPROVAL_MODE);
    expect(parseOutsideApprovalMode(null)).toBe("elicitation_or_app");
    expect(parseOutsideApprovalMode("")).toBe("elicitation_or_app");
    for (const m of OUTSIDE_APPROVAL_MODES) expect(parseOutsideApprovalMode(m)).toBe(m);
    for (const bad of ["ELICITATION_OR_APP", "on", 1, true, {}, ["off"], "app_only "])
      expect(parseOutsideApprovalMode(bad)).toBe("app_only");
  });

  it("validates exactly the three modes", () => {
    for (const m of OUTSIDE_APPROVAL_MODES) expect(outsideApprovalModeError(m)).toBeNull();
    for (const bad of ["", "always", 2, null]) expect(outsideApprovalModeError(bad)).not.toBeNull();
  });

  it("lets the host's form approve only in elicitation_or_app, for a client that declared it, without a write step-up", () => {
    expect(
      elicitationAllowed("elicitation_or_app", { clientSupports: true, stepUpRequired: false }),
    ).toBe(true);
    expect(elicitationAllowed("app_only", { clientSupports: true, stepUpRequired: false })).toBe(
      false,
    );
    expect(elicitationAllowed("off", { clientSupports: true, stepUpRequired: false })).toBe(false);
    expect(
      elicitationAllowed("elicitation_or_app", { clientSupports: false, stepUpRequired: false }),
    ).toBe(false);
    expect(
      elicitationAllowed("elicitation_or_app", { clientSupports: true, stepUpRequired: true }),
    ).toBe(false);
  });
});

describe("bound to the exact preview, short-lived", () => {
  it("changes the hash when the arguments, the resolved write, the tool or the card change", () => {
    expect(previewHashShape(hash)).toBe(true);
    expect(outsidePreviewHash(binding)).toBe(hash);
    const changed = [
      { ...binding, args: binding.args.replace("evt_1", "evt_2") },
      { ...binding, subject: binding.subject.replace("5000", "4000") },
      { ...binding, tool: "cancel_booking" },
      { ...binding, preview: { ...preview, title: "Book something else?" } },
      { ...binding, preview: { ...preview, lines: [...preview.lines, "extra"] } },
      { ...binding, preview: { ...preview, amount: { amountMinor: 5001, currency: "AED" } } },
      { ...binding, preview: { ...preview, amount: null } },
    ];
    for (const c of changed) expect(outsidePreviewHash(c)).not.toBe(hash);
  });

  it("never outlives the confirmation", () => {
    expect(outsideApprovalExpiry(NOW, NOW + 15 * 60_000)).toBe(NOW + OUTSIDE_APPROVAL_MS);
    expect(outsideApprovalExpiry(NOW, NOW + 60_000)).toBe(NOW + 60_000);
  });

  it("stores a bounded card without hidden characters", () => {
    const p = boundedPreview({
      title: `Book\u202e evil\u0007 ${"x".repeat(400)}`,
      lines: ["a\u200bb", "", "c", "d", "e", "f", "g", "h"],
      amount: { amountMinor: 1.5, currency: "AED" },
    });
    expect([...p.title].some((c) => c === "\u202e" || c === "\u0007")).toBe(false);
    expect(p.lines[0]).toBe("a b");
    expect([...p.title].length).toBeLessThanOrEqual(160);
    expect(p.lines.length).toBeLessThanOrEqual(6);
    expect(p.lines).not.toContain("");
    expect(p.amount).toBeNull();
    expect(boundedPreview({ title: "   ", lines: [], amount: null }).title).toBe(
      "Approve this change?",
    );
  });

  it("stores the token only as a hash and names credentials only by hashes", () => {
    expect(tokenHash("tok")).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash("tok")).not.toContain("tok");
    expect(requesterKey({ kind: "session", sessionId: "s" })).toBe(sessionKey("s"));
    expect(requesterKey({ kind: "oauth", grantId: "g" })).toMatch(/^g:[0-9a-f]{64}$/);
    expect(requesterKey({ kind: "connector", grantId: "g" })).toMatch(/^c:[0-9a-f]{64}$/);
    expect(requesterKey({ kind: "oauth", grantId: "g" })).not.toBe(
      requesterKey({ kind: "connector", grantId: "g" }),
    );
  });

  it("knows the id shapes the app sends", () => {
    expect(approvalIdShape(`aap_${"0".repeat(26)}`)).toBe(true);
    for (const bad of ["aap_", "apr_00000000000000000000000000", "aap_../x", 7, null])
      expect(approvalIdShape(bad)).toBe(false);
    expect(previewHashShape("A".repeat(64))).toBe(false);
  });
});

describe("a press in Academorix", () => {
  it("approves the person's own pending, unexpired approval for the preview they saw", () => {
    expect(outsidePressVerdict(row(), press(), NOW)).toBe("ok");
    expect(outsidePressVerdict(row(), press({ source: "out_of_band_push" }), NOW)).toBe("ok");
    expect(outsidePressVerdict(row(), press({ presser: web({ method: "bearer" }) }), NOW)).toBe(
      "ok",
    );
  });

  it("replay: a decided, expired or already taken approval is closed", () => {
    for (const state of ["approved", "declined", "expired"])
      expect(outsidePressVerdict(row({ state }), press(), NOW)).toBe("closed");
    expect(outsidePressVerdict(row({ expiresAt: NOW }), press(), NOW)).toBe("closed");
  });

  it("arguments changed after approval: another preview hash is refused", () => {
    const other = outsidePreviewHash({ ...binding, args: binding.args.replace("evt_1", "evt_9") });
    expect(outsidePressVerdict(row(), press({ previewHash: other }), NOW)).toBe("preview_changed");
    expect(outsidePressVerdict(row(), press({ previewHash: "" }), NOW)).toBe("preview_changed");
  });

  it("another person's approval is not found", () => {
    expect(outsidePressVerdict(row(), press({ userId: "usr_b" }), NOW)).toBe("not_found");
    expect(outsidePressVerdict(null, press(), NOW)).toBe("not_found");
  });

  it("self-approval: the credential that asked can't approve its own request", () => {
    const fromMcpSession = row({ requester: mcpSession });
    expect(
      outsidePressVerdict(fromMcpSession, press({ presser: web({ sessionRef: "sess-mcp" }) }), NOW),
    ).toBe("same_credential");
  });

  it("self-approval: a grant asking over the person's session can't be pressed from that session (D8)", () => {
    // A connector (or OAuth) grant asked, but the MCP message itself rode the person's bearer
    // session `sess-mcp`: that session is the asker too, and only another one presses.
    const connector = requesterKey({ kind: "connector", grantId: "acg_1" });
    const overSession = row({ requester: connector, askerSession: sessionKey("sess-mcp") });
    for (const method of ["bearer", "session_cookie"])
      expect(
        outsidePressVerdict(
          overSession,
          press({ presser: web({ method, sessionRef: "sess-mcp" }) }),
          NOW,
        ),
      ).toBe("same_credential");
    expect(outsidePressVerdict(overSession, press(), NOW)).toBe("ok");
    expect(
      outsidePressVerdict(
        overSession,
        press({ source: "out_of_band_push", presser: web({ sessionRef: "sess-mcp" }) }),
        NOW,
      ),
    ).toBe("same_credential");
    // No session on the asking message: only the requester is compared.
    expect(
      outsidePressVerdict(
        row({ requester: connector, askerSession: null }),
        press({ presser: web({ sessionRef: "sess-mcp" }) }),
        NOW,
      ),
    ).toBe("ok");
  });

  it("self-approval: only the person's own first-party session presses", () => {
    const refused: PresserFacts[] = [
      web({ method: "api_key", apiKeyId: "apk_1" }),
      web({ apiKeyAccess: "write" }),
      web({ method: "jwt" }),
      web({ sessionRef: null }), // an OAuth or connector credential carries no session
      web({ sessionRef: "" }),
      web({ actingFor: { operatorUserID: "usr_op" } }), // a support session acting for them
      web({ purpose: "ai.workflow.coach_brief" }),
      web({ readOnly: true }),
    ];
    for (const presser of refused) {
      expect(firstPartyPresser(presser)).toBe(false);
      expect(outsidePressVerdict(row(), press({ presser }), NOW)).toBe("source_refused");
    }
  });

  it("self-approval: tool input, typed chat or channel text and model text never approve", () => {
    for (const source of [...REFUSED_APPROVAL_SOURCES, "In_App_Press", "elicitation ", "", null])
      expect(outsidePressVerdict(row(), press({ source }), NOW)).toBe("source_refused");
  });

  it("a switched-off academy refuses every press", () => {
    expect(outsidePressVerdict(row(), press({}, "off"), NOW)).toBe("mode_refused");
    expect(outsidePressVerdict(row(), press({}, "app_only"), NOW)).toBe("ok");
  });
});

describe("the host's elicitation form", () => {
  const elicit = (
    over: Partial<OutsidePress> = {},
    mode: OutsideApprovalMode = "elicitation_or_app",
  ): OutsidePress =>
    press({ source: "elicitation", requester: oauth, presser: null, ...over }, mode);

  it("approves on the asking connection where the mode allows it", () => {
    expect(outsidePressVerdict(row(), elicit(), NOW)).toBe("ok");
  });

  it("is refused under app_only or off, and where writes need a fresh factor", () => {
    expect(outsidePressVerdict(row(), elicit({}, "app_only"), NOW)).toBe("mode_refused");
    expect(outsidePressVerdict(row(), elicit({}, "off"), NOW)).toBe("mode_refused");
    expect(outsidePressVerdict(row({ stepUpRequired: true }), elicit(), NOW)).toBe("mode_refused");
  });

  it("answered from another connection is refused", () => {
    expect(
      outsidePressVerdict(
        row(),
        elicit({ requester: requesterKey({ kind: "oauth", grantId: "x" }) }),
        NOW,
      ),
    ).toBe("source_refused");
  });

  it("replayed after the approval was taken is closed", () => {
    expect(outsidePressVerdict(row({ state: "approved" }), elicit(), NOW)).toBe("closed");
  });
});

describe("a channel button (ACA-2724's sets, bound to the server's single-use button id)", () => {
  const button = newChannelButtonId();
  const withButton = row({ channelButtonHash: channelButtonHash(button) });
  const tap = (over: Partial<OutsidePress> = {}, mode: OutsideApprovalMode = "app_only") =>
    press({ source: "channel_button", presser: null, buttonId: button, ...over }, mode);

  it("approves only with the button issued for this approval", () => {
    expect(channelButtonIdShape(button)).toBe(true);
    expect(channelButtonHash(button)).toMatch(/^[0-9a-f]{64}$/);
    expect(channelButtonHash(button)).not.toContain(button);
    expect(outsidePressVerdict(withButton, tap(), NOW)).toBe("ok");
    expect(outsidePressVerdict(withButton, tap({}, "elicitation_or_app"), NOW)).toBe("ok");
  });

  it("a press without the button id, with another approval's button or a forged id is refused", () => {
    for (const buttonId of [undefined, null, "", "yes", newChannelButtonId(), `${button}x`])
      expect(outsidePressVerdict(withButton, tap({ buttonId }), NOW)).toBe("source_refused");
    // No button was issued for this approval: no channel press can approve it.
    expect(outsidePressVerdict(row(), tap(), NOW)).toBe("source_refused");
  });

  it("replay: once the take cleared the button, or the approval is decided, nothing approves", () => {
    expect(outsidePressVerdict(row({ channelButtonHash: null }), tap(), NOW)).toBe(
      "source_refused",
    );
    expect(
      outsidePressVerdict(
        row({ state: "approved", channelButtonHash: channelButtonHash(button) }),
        tap(),
        NOW,
      ),
    ).toBe("closed");
  });

  it("can't stand in for a fresh factor, and a switched-off academy refuses it", () => {
    expect(
      outsidePressVerdict(
        row({ channelButtonHash: channelButtonHash(button), stepUpRequired: true }),
        tap(),
        NOW,
      ),
    ).toBe("mode_refused");
    expect(outsidePressVerdict(withButton, tap({}, "off"), NOW)).toBe("mode_refused");
  });
});

describe("who asks: one answer for the tool call and the host's reply (ACA-2723 D2, D3)", () => {
  const grant = { id: "acg_1", clientName: "Claude" };

  it("an OAuth token asks as its grant, with the academy's write step-up", () => {
    const s = outsideStandingOf({
      oauth: { grantId: "ogr_1", clientName: "Claude", writeStepUp: { required: true } },
      connectorsOn: true,
      grant,
      sessionRef: "sess-1",
    });
    expect(s).toEqual({
      requester: { kind: "oauth", grantId: "ogr_1" },
      clientName: "Claude",
      oauthGrantId: "ogr_1",
      stepUpRequired: true,
      askerSession: sessionKey("sess-1"),
    });
    expect(s && requesterKey(s.requester)).toBe(oauth);
  });

  it("an unread step-up rule counts as required; only an explicit no lets the host's form approve", () => {
    const of = (writeStepUp: { required: boolean } | null) =>
      outsideStandingOf({
        oauth: { grantId: "ogr_1", clientName: null, writeStepUp },
        connectorsOn: false,
        grant: null,
        sessionRef: null,
      })?.stepUpRequired;
    expect(of(null)).toBe(true);
    expect(of({ required: true })).toBe(true);
    expect(of({ required: false })).toBe(false);
    expect(
      outsideStandingOf({
        oauth: { grantId: "", clientName: null, writeStepUp: { required: false } },
        connectorsOn: false,
        grant: null,
        sessionRef: "sess-1",
      }),
    ).toBeNull();
  });

  it("with connector consent in force: the live grant, or nobody (never the session behind it)", () => {
    expect(outsideStandingOf({ oauth: null, connectorsOn: true, grant, sessionRef: "s" })).toEqual({
      requester: { kind: "connector", grantId: "acg_1" },
      clientName: "Claude",
      oauthGrantId: null,
      stepUpRequired: false,
      askerSession: sessionKey("s"),
    });
    expect(
      outsideStandingOf({ oauth: null, connectorsOn: true, grant: null, sessionRef: "s" }),
    ).toBeNull();
  });

  it("keeps the session the asking message came on, whatever asks, and only a well-formed key (D8)", () => {
    expect(
      outsideStandingOf({ oauth: null, connectorsOn: true, grant, sessionRef: null })?.askerSession,
    ).toBeNull();
    expect(
      outsideStandingOf({ oauth: null, connectorsOn: true, grant, sessionRef: "" })?.askerSession,
    ).toBeNull();
    expect(sessionKeyShape(sessionKey("s"))).toBe(true);
    for (const bad of [null, "", "s:abc", requesterKey({ kind: "connector", grantId: "g" }), 7])
      expect(sessionKeyShape(bad)).toBe(false);
  });

  it("otherwise the person's own session, or nobody", () => {
    expect(
      outsideStandingOf({ oauth: null, connectorsOn: false, grant: null, sessionRef: "s" }),
    ).toMatchObject({
      requester: { kind: "session", sessionId: "s" },
      stepUpRequired: false,
      askerSession: sessionKey("s"),
    });
    for (const sessionID of [null, undefined, ""])
      expect(
        outsideStandingOf({ oauth: null, connectorsOn: false, grant: null, sessionRef: sessionID }),
      ).toBeNull();
  });
});

describe("press sources", () => {
  it("records a card press or a push press, never anything wider", () => {
    expect(inAppSource("push")).toBe("out_of_band_push");
    expect(inAppSource("card")).toBe("in_app_press");
    expect(inAppSource("elicitation")).toBe("in_app_press");
    expect(acceptedSource("channel_button")).toBe("channel_button");
    expect(acceptedSource("tool_input")).toBeNull();
  });
});

describe("the waiting notice", () => {
  it("says only that something waits, never the card (the recipient's language is family-copy.ts's)", () => {
    const n = OUTSIDE_APPROVAL_NOTICE;
    expect(n.title.length).toBeGreaterThan(5);
    expect(`${n.title} ${n.body}`).not.toMatch(/Sam|AED|Book|50|aap_/);
  });
});
