import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, config, safety, scheduling, settings } from "~encore/clients";

import { AthleteRow as PeopleAthleteRow } from "../../../../people/src/database/entities/entities";
import { getOrm as peopleOrm } from "../../../../people/src/database/orm";
import { oneOff } from "../../../../scheduling/src/__tests__/test-world";
import {
  careWorld,
  giveFamilyConsent,
  type CareWorld,
} from "../../../../../care/safety/src/__tests__/test-world";
import { sealSessionRef } from "../../../../../id/identity/src/modules/identity/actions/session-ref";
import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../platform/service-kit/testing";
import { AssistantOutsideApprovalRow } from "../../database/entities/entities";
import {
  handleMcp,
  MCP_CONSENT_REQUIRED,
  MCP_PROTOCOL_VERSION,
  type McpStream,
  type McpTransport,
} from "../../modules/ai_consent/functions/mcp/legacy";
import { getOrm } from "../../database/orm";
import { openSupportSession } from "../testing";
import { ARGUMENT_REFUSED } from "../../modules/ai_consent/functions/security/deputy-rules";
import {
  OUTSIDE_APPROVAL_CLOSED,
  OUTSIDE_DECLINED,
  OUTSIDE_WRITES_OFF,
  previewHashShape,
  tokenHash,
  type McpOAuthStanding,
} from "../../modules/ai_consent/functions/approvals/outside-rule";
import {
  approveOutside,
  issueOutsideChannelButton,
  sweepOutsideApprovals,
} from "../../modules/ai_consent/functions/approvals/outside-store";

/*
 * ACA-2723 (threat SA, apps/academorix/docs/src/internal/security/threat-model-ai-surface.md), against the store, the
 * endpoints and the MCP server: a write an outside assistant previews waits for the person's
 * approval through a control the model can't operate.
 *
 *   replay                 a decided approval refuses a second press; a spent token books nothing
 *   arguments changed      another card's hash is refused; the token books nothing for other arguments
 *   self-approval          the asking session, an API key or a credential without a session can't
 *                          press; tool input, a forged elicitation answer or the approval id never
 *                          approve
 *   another person/academy not found, and the press refused; RLS fails closed
 *   modes                  off: nothing changes, earlier tokens included; app_only: no host form
 *   elicitation            accept with the tick runs the write in the same call, once; an answer from
 *                          another connection or a replay never counts
 *   OAuth (D2)             where the academy marks writes, no host form, and the press goes through
 *                          identity's write step-up
 *   one asker (D3)         with connector consent in force, the call and the reply judge it alike;
 *                          the session the grant's message rode can't press its approval (D8)
 *   channel buttons (D5)   only the button issued for the approval, once
 *
 * The MCP connection is the guardian's own session (`sess-mcp`, no connector consent in force);
 * the console is another first-party session of the same person (`sess-console`).
 */

type Caller = AuthData & { tenantID: string; userID: string };

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let A: CareWorld;
let B: CareWorld;
let adam = "";
let n = 0;
let slot = 0;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const first = (xs: readonly string[]): string => {
  const x = xs[0];
  if (!x) throw new Error("the world has no athlete");
  return x;
};

const callerOf = (a: AuthData): Caller => {
  if (!a.tenantID) throw new Error("not signed in to an academy");
  return { ...a, tenantID: a.tenantID, userID: a.userID };
};

const flag = (w: CareWorld, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

/** The academy's approval mode (`ai.approvals.mode`), as its owner sets it. */
const setMode = (value: string) =>
  settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "ai.approvals.mode", value },
    { authData: A.owner },
  );

/** The outside assistant's connection: the guardian's own session. */
const asking = (w: CareWorld, sessionID = "sess-mcp"): AuthData => ({
  ...w.guardian,
  sessionRef: sessionID,
});
/** The same person in the console: another first-party session. */
const consoleOf = (w: CareWorld, sessionID = "sess-console"): AuthData => ({
  ...w.guardian,
  method: "session_cookie",
  sessionRef: sessionID,
});

const msg = (method: string, params?: Record<string, unknown>) => ({
  jsonrpc: "2.0",
  id: ++n,
  method,
  ...(params ? { params } : {}),
});

interface ToolOut {
  text: string;
  isError: boolean;
  structured: Record<string, unknown>;
}

function toolOut(r: unknown): ToolOut {
  if (!isRecord(r) || !isRecord(r.result)) throw new Error(`rpc error: ${JSON.stringify(r)}`);
  const content = r.result.content;
  const head: unknown = Array.isArray(content) ? content[0] : undefined;
  return {
    text: isRecord(head) && typeof head.text === "string" ? head.text : "",
    isError: r.result.isError === true,
    structured: isRecord(r.result.structuredContent) ? r.result.structuredContent : {},
  };
}

const call = async (
  a: AuthData,
  name: string,
  args: Record<string, unknown>,
  t: McpTransport = {},
): Promise<ToolOut> => toolOut(await handleMcp(a, msg("tools/call", { name, arguments: args }), t));

const tokenOf = (o: ToolOut): string => {
  const t = o.structured.confirmationToken;
  if (typeof t !== "string" || t === "") throw new Error("no confirmation token");
  return t;
};

/** A stream that records what the server sends on the tool call's event stream. */
function recorder(): { sent: unknown[]; stream: McpStream; elicitationId: () => string } {
  const sent: unknown[] = [];
  return {
    sent,
    stream: {
      send: (m) => {
        sent.push(m);
        return true;
      },
      keepAlive: () => undefined,
    },
    elicitationId: () => {
      const el = sent.find((m) => isRecord(m) && m.method === "elicitation/create");
      if (!isRecord(el) || typeof el.id !== "string") throw new Error("no elicitation sent");
      return el.id;
    },
  };
}

/** The wait between reads while the person decides: each nap runs the next step, then gives up. */
function naps(steps: readonly (() => Promise<void>)[]): (ms: number) => Promise<void> {
  let i = 0;
  return async () => {
    const step = steps[i];
    i += 1;
    if (step) return step();
    if (i > steps.length + 20) throw new Error("the person never decided");
  };
}

/** The host's answer to an elicitation: a JSON-RPC response of its own. */
const answer = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const ACCEPT = { action: "accept", content: { approve: true } };
const DECLINE = { action: "decline" };

/** `initialize` from a client that declares elicitation; the MCP session id the server issued. */
async function elicitingSession(a: AuthData, t: McpTransport = {}): Promise<string> {
  let id = "";
  await handleMcp(
    a,
    msg("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { elicitation: {} },
    }),
    {
      ...t,
      onSession: (s) => {
        id = s;
      },
    },
  );
  return id;
}

/** A bookable session of its own for each test (no test fills another's places). */
async function bookable(w: CareWorld): Promise<string> {
  const k = slot;
  slot += 1;
  const id = await oneOff(w, 2 + Math.floor(k / 8), `${String(8 + (k % 8)).padStart(2, "0")}:00`);
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id, bookable: true, capacity: 4 },
    { authData: w.owner },
  );
  return id;
}

const bookings = async (w: CareWorld, session: string) =>
  (await scheduling.sessionBookings({ id: session }, { authData: w.guardian })).bookings.length;

/** The approval row a confirmation token opened (found by the token's hash, as it is stored). */
async function rowFor(w: CareWorld, token: string) {
  const r = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOne(AssistantOutsideApprovalRow, { tokenHash: tokenHash(token) }),
  );
  if (!r) throw new Error("no approval row for this token");
  return r;
}

async function rowById(w: CareWorld, id: string) {
  const r = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOne(AssistantOutsideApprovalRow, { id }),
  );
  if (!r) throw new Error("no approval row");
  return r;
}

const countRows = async (w: CareWorld) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.count(AssistantOutsideApprovalRow, { userId: w.guardian.userID }),
  );

/** The card's hash, as the console reads it. */
async function cardHash(w: CareWorld, id: string): Promise<string> {
  const read = await assistant.outsideApproval({ id }, { authData: consoleOf(w) });
  const hash = read.approval.previewHash;
  if (!hash) throw new Error("no preview hash");
  return hash;
}

/** One previewed booking: the token the outside assistant holds and the approval it opened. */
async function previewed(w: CareWorld, a: AuthData = asking(w), t: McpTransport = {}) {
  const session = await bookable(w);
  const args = { sessionId: session, athleteId: first(w.u10.athletes) };
  const ask = await call(a, "book_session", args, t);
  const token = tokenOf(ask);
  return { session, args, ask, token, row: await rowFor(w, token) };
}

/**
 * ACA-3114: people's record of the guardian's child. The card names the child from people's family
 * read (billing-tools.ts `bookingCard`), as in production; the care world registers its athletes in
 * scheduling's roster and safety's read model only (people holds just the guardian link), so
 * without this row the card falls back to "Book this session?". Written straight to people's
 * table (no endpoint takes an athlete id), with the world's own name and team.
 */
async function seedPeopleChild(w: CareWorld): Promise<void> {
  const id = first(w.u10.athletes);
  await withTenant(await peopleOrm(), { tenantID: w.tenantId }, async (em) => {
    const have = await em.findOne(
      PeopleAthleteRow,
      { id: id as never },
      { filters: { scope: false } },
    );
    if (have) return;
    const now = new Date();
    em.create(PeopleAthleteRow, {
      id: id as never,
      tenantId: w.tenantId as never,
      scopeId: toPublicId("scope", fromPublicId("team", w.u10.id)) as never,
      scopePath: w.u10.path,
      firstName: "Adam",
      lastName: "Haddad",
      dateOfBirth: "2017-03-01",
      gender: "male",
      photoUrl: null,
      status: "active",
      personId: null,
      medicalNotes: null,
      userId: null,
      payerUserId: null,
      createdBy: null,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
  });
}

async function openAcademy(w: CareWorld) {
  await seedPeopleChild(w);
  await giveFamilyConsent(w.guardian);
  // C9: the bookings are for the guardian's child, who has AI consent here.
  await safety.setConsent(
    { idempotencyKey: idem(), athleteId: first(w.u10.athletes), kind: "ai", granted: true },
    { authData: w.guardian },
  );
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );
  await flag(w, "ai.approvals.outside", true);
}

beforeAll(async () => {
  A = await careWorld("outa");
  B = await careWorld("outb");
  adam = first(A.u10.athletes);
  await openAcademy(A);
  await openAcademy(B);
});

afterAll(async () => {
  await flag(A, "ai.approvals.outside", null);
  await flag(B, "ai.approvals.outside", null);
});

describe("the flag", () => {
  it("off: the preview stays exactly as before (no approval, no MCP session, no form)", async () => {
    await flag(A, "ai.approvals.outside", null);
    try {
      const before = await countRows(A);
      expect(await elicitingSession(asking(A))).toBe("");
      const rec = recorder();
      const session = await bookable(A);
      const o = await call(
        asking(A),
        "book_session",
        { sessionId: session, athleteId: adam },
        { stream: rec.stream },
      );
      expect(o.structured.needsConfirmation).toBe(true);
      expect(rec.sent).toEqual([]);
      expect(await countRows(A)).toBe(before);
      await expect(assistant.outsideApprovals({ authData: consoleOf(A) })).rejects.toMatchObject({
        code: "not_found",
      });
    } finally {
      await flag(A, "ai.approvals.outside", true);
    }
  });
});

describe("an approval in Academorix", () => {
  it("a preview waits for the person; the card is the server's; the model's own token books nothing", async () => {
    const { session, args, token, row } = await previewed(A);
    expect(row).toMatchObject({
      state: "pending",
      tool: "book_session",
      channel: "mcp",
      oauthGrantId: null,
      stepUpRequired: false,
      channelButtonHash: null,
      decidedSource: null,
    });
    expect(row.requester).toMatch(/^s:[0-9a-f]{64}$/);
    expect(row.tokenHash).not.toBe(token);
    expect(JSON.stringify(row)).not.toContain(token);

    const list = await assistant.outsideApprovals({ authData: consoleOf(A) });
    const card = list.approvals.find((x) => x.id === row.id);
    expect(card).toMatchObject({ state: "pending", tool: "book_session", needsStepUp: false });
    expect(card?.preview?.title).toContain("Adam");
    expect(previewHashShape(card?.previewHash)).toBe(true);
    expect(JSON.stringify(list)).not.toContain(token);

    // Threat SA: the model carrying the token back is not the person's yes.
    const self = await call(asking(A), "book_session", { ...args, confirmationToken: token });
    expect(self.structured.needsConfirmation).toBe(true);
    expect(self.text).not.toMatch(/^Booked/);
    expect(await bookings(A, session)).toBe(0);
    expect((await rowById(A, row.id)).state).toBe("pending");
  });

  it("approved from another first-party session, the next call books once; a replay answers the fixed words", async () => {
    const { session, args, token, row } = await previewed(A);
    const hash = await cardHash(A, row.id);
    const ok = await assistant.approveOutsideApproval(
      { id: row.id, previewHash: hash },
      { authData: consoleOf(A) },
    );
    expect(ok.approval).toMatchObject({ state: "approved", preview: null, previewHash: null });
    await expect(
      assistant.approveOutsideApproval(
        { id: row.id, previewHash: hash },
        { authData: consoleOf(A) },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition", message: OUTSIDE_APPROVAL_CLOSED });
    await expect(
      assistant.declineOutsideApproval({ id: row.id }, { authData: consoleOf(A) }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: OUTSIDE_APPROVAL_CLOSED });

    const done = await call(asking(A), "book_session", { ...args, confirmationToken: token });
    expect(done.text).toMatch(/^Booked/);
    const again = await call(asking(A), "book_session", { ...args, confirmationToken: token });
    expect(again.text).not.toMatch(/^Booked/);
    expect(await bookings(A, session)).toBe(1);
    expect(await rowById(A, row.id)).toMatchObject({
      state: "approved",
      decidedSource: "in_app_press",
      previewTitle: null,
      previewLines: null,
    });
  });

  it("arguments or card changed after the approval: another hash is refused, and the token books nothing for other arguments", async () => {
    const { session, args, token, row } = await previewed(A);
    const other = await bookable(A);
    await expect(
      assistant.approveOutsideApproval(
        { id: row.id, previewHash: "0".repeat(64) },
        { authData: consoleOf(A) },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition", message: OUTSIDE_APPROVAL_CLOSED });
    expect((await rowById(A, row.id)).state).toBe("pending");
    await assistant.approveOutsideApproval(
      { id: row.id, previewHash: await cardHash(A, row.id) },
      { authData: consoleOf(A) },
    );
    const swapped = await call(asking(A), "book_session", {
      sessionId: other,
      athleteId: adam,
      confirmationToken: token,
    });
    expect(swapped.text).not.toMatch(/^Booked/);
    expect(await bookings(A, other)).toBe(0);
    // The approval was for exactly these arguments: they still book, once.
    const right = await call(asking(A), "book_session", { ...args, confirmationToken: token });
    expect(right.text).toMatch(/^Booked/);
    expect(await bookings(A, session)).toBe(1);
  });

  it("declined from the card: the token is dropped and books nothing", async () => {
    const { session, args, token, row } = await previewed(A);
    const no = await assistant.declineOutsideApproval({ id: row.id }, { authData: consoleOf(A) });
    expect(no.approval).toMatchObject({ state: "declined", preview: null });
    const after = await call(asking(A), "book_session", { ...args, confirmationToken: token });
    expect(after.text).not.toMatch(/^Booked/);
    // A dropped token is gone: the call previews again, under a new token.
    expect(after.structured.confirmationToken).not.toBe(token);
    expect(await bookings(A, session)).toBe(0);
  });
});

describe("self-approval (threat SA)", () => {
  it("through the endpoints: the asking session, an API key or a credential without a session can't press", async () => {
    const { row } = await previewed(A, asking(A, "sess-self"));
    const hash = await cardHash(A, row.id);
    const press = (authData: AuthData) =>
      assistant.approveOutsideApproval({ id: row.id, previewHash: hash }, { authData });
    // The very session that asked, pressing in the console.
    await expect(press(consoleOf(A, "sess-self"))).rejects.toMatchObject({
      code: "failed_precondition",
      message: OUTSIDE_APPROVAL_CLOSED,
    });
    // An academy API key.
    await expect(
      press({ ...consoleOf(A), method: "api_key", apiKeyId: "apk_test", apiKeyAccess: "write" }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    // A credential that carries no session (an OAuth or connector token).
    await expect(
      press({ ...consoleOf(A), method: "bearer", sessionRef: null }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    // A support session acting for the person: a real one (support grant + roster operator), so the guard
    // records the request and the endpoint's own refusal answers; a made-up grant never gets past the
    // guard (ACA-3085).
    const session = await openSupportSession(A, consoleOf(A));
    try {
      await expect(press(session.acting)).rejects.toMatchObject({ code: "permission_denied" });
    } finally {
      await session.end();
    }
    await expect(
      assistant.outsideApprovals({ authData: { ...consoleOf(A), sessionRef: null } }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    expect((await rowById(A, row.id)).state).toBe("pending");
  });

  it("through MCP: an undeclared approval argument, a forged answer or the approval id approve nothing", async () => {
    const { session, args, token, row } = await previewed(A);
    const typed = await call(asking(A), "book_session", {
      ...args,
      approved: true,
      confirmationToken: token,
    });
    expect(typed).toMatchObject({ isError: true, text: ARGUMENT_REFUSED });
    // A JSON-RPC "answer" the model wrote: never the server's single-use elicitation id.
    for (const id of [`el.${"A".repeat(22)}`, row.id, token, 7])
      expect(await handleMcp(asking(A), answer(id, ACCEPT))).toBeNull();
    expect((await rowById(A, row.id)).state).toBe("pending");
    const still = await call(asking(A), "book_session", { ...args, confirmationToken: token });
    expect(still.structured.needsConfirmation).toBe(true);
    expect(await bookings(A, session)).toBe(0);
  });
});

describe("another person or academy", () => {
  it("another person's approval is not found, their press and no are refused", async () => {
    const { row } = await previewed(A);
    const hash = await cardHash(A, row.id);
    const other: AuthData = {
      ...A.otherGuardian,
      method: "session_cookie",
      sessionRef: "sess-other",
    };
    await expect(
      assistant.outsideApproval({ id: row.id }, { authData: other }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      assistant.approveOutsideApproval({ id: row.id, previewHash: hash }, { authData: other }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: OUTSIDE_APPROVAL_CLOSED });
    await expect(
      assistant.declineOutsideApproval({ id: row.id }, { authData: other }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: OUTSIDE_APPROVAL_CLOSED });
    const theirs = await assistant.outsideApprovals({ authData: other });
    expect(theirs.approvals.map((x) => x.id)).not.toContain(row.id);
    expect((await rowById(A, row.id)).state).toBe("pending");
  });

  it("tenant isolation: the same person in another academy can't list, read, approve or decline; RLS fails closed", async () => {
    const { row } = await previewed(A);
    const hash = await cardHash(A, row.id);
    const inB: AuthData = {
      ...B.guardian,
      userID: A.guardian.userID,
      method: "session_cookie",
      sessionRef: "sess-b",
    };
    expect(
      (await assistant.outsideApprovals({ authData: inB })).approvals.map((x) => x.id),
    ).not.toContain(row.id);
    await expect(
      assistant.outsideApproval({ id: row.id }, { authData: inB }),
    ).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      assistant.approveOutsideApproval({ id: row.id, previewHash: hash }, { authData: inB }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      assistant.declineOutsideApproval({ id: row.id }, { authData: inB }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    // Straight to the store, as another academy: the row is not there.
    expect(
      await approveOutside(callerOf(inB), row.id, {
        source: "in_app_press",
        presser: inB,
        previewHash: hash,
      }),
    ).toMatchObject({ outcome: "refused", reason: "not_found" });

    const orm = await getOrm();
    const raw = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_outside_approvals");
    expect(raw[0]?.n).toBe("0");
    const fromB = await withTenant(orm, { tenantID: B.tenantId }, async (em) => ({
      seen: await em.count(AssistantOutsideApprovalRow, { id: row.id }),
      deleted: await em.nativeDelete(AssistantOutsideApprovalRow, { id: row.id }),
    }));
    expect(fromB).toEqual({ seen: 0, deleted: 0 });
    expect((await rowById(A, row.id)).state).toBe("pending");
  });
});

describe("the academy's mode, read on the server", () => {
  afterAll(() => setMode("elicitation_or_app"));

  it("off: outside assistants change nothing, an approved earlier token included, and no press opens one", async () => {
    const approved = await previewed(A);
    await assistant.approveOutsideApproval(
      { id: approved.row.id, previewHash: await cardHash(A, approved.row.id) },
      { authData: consoleOf(A) },
    );
    const waiting = await previewed(A);
    const hash = await cardHash(A, waiting.row.id);
    await setMode("off");
    try {
      const blocked = await call(asking(A), "book_session", {
        ...approved.args,
        confirmationToken: approved.token,
      });
      expect(blocked).toMatchObject({ isError: true, text: OUTSIDE_WRITES_OFF });
      expect(await bookings(A, approved.session)).toBe(0);
      const before = await countRows(A);
      const fresh = await call(asking(A), "book_session", approved.args);
      expect(fresh).toMatchObject({ isError: true, text: OUTSIDE_WRITES_OFF });
      expect(fresh.structured.confirmationToken).toBeUndefined();
      expect(await countRows(A)).toBe(before);
      await expect(
        assistant.approveOutsideApproval(
          { id: waiting.row.id, previewHash: hash },
          { authData: consoleOf(A) },
        ),
      ).rejects.toMatchObject({ code: "failed_precondition" });
      expect((await rowById(A, waiting.row.id)).state).toBe("pending");
    } finally {
      await setMode("elicitation_or_app");
    }
  });

  it("app_only: a client that declared elicitation gets no form; the person approves in Academorix", async () => {
    await setMode("app_only");
    const sess = await elicitingSession(asking(A));
    expect(sess).toMatch(/^mcps\./);
    const rec = recorder();
    const { session, args, token, row } = await previewed(A, asking(A), {
      stream: rec.stream,
      mcpSession: sess,
      sleep: naps([]),
    });
    expect(rec.sent).toEqual([]);
    expect(row.state).toBe("pending");
    await assistant.approveOutsideApproval(
      { id: row.id, previewHash: await cardHash(A, row.id) },
      { authData: consoleOf(A) },
    );
    const done = await call(asking(A), "book_session", { ...args, confirmationToken: token });
    expect(done.text).toMatch(/^Booked/);
    expect(await bookings(A, session)).toBe(1);
  });
});

describe("the host's elicitation form", () => {
  it("accept with the tick approves once, and the write runs in the same call", async () => {
    const sess = await elicitingSession(asking(A));
    const rec = recorder();
    const replies: unknown[] = [];
    const session = await bookable(A);
    const o = await call(
      asking(A),
      "book_session",
      { sessionId: session, athleteId: adam },
      {
        stream: rec.stream,
        mcpSession: sess,
        sleep: naps([
          async () => {
            replies.push(await handleMcp(asking(A), answer(rec.elicitationId(), ACCEPT)));
          },
        ]),
      },
    );
    expect(replies).toEqual([null]);
    expect(o.text).toMatch(/^Booked/);
    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toMatchObject({
      jsonrpc: "2.0",
      method: "elicitation/create",
      params: { requestedSchema: { required: ["approve"] } },
    });
    // The form never carries the token, and the model never saw one.
    expect(JSON.stringify(rec.sent)).not.toMatch(/confirmationToken/);
    expect(o.structured.confirmationToken).toBeUndefined();
    // Replayed, the same answer finds nothing (the elicitation id was taken).
    expect(await handleMcp(asking(A), answer(rec.elicitationId(), ACCEPT))).toBeNull();
    expect(await bookings(A, session)).toBe(1);
  });

  it("an answer from another connection, or replayed, never counts; the person's no in Academorix ends the wait", async () => {
    const sess = await elicitingSession(asking(A));
    const rec = recorder();
    const session = await bookable(A);
    let approvalId = "";
    const o = await call(
      asking(A),
      "book_session",
      { sessionId: session, athleteId: adam },
      {
        stream: rec.stream,
        mcpSession: sess,
        sleep: naps([
          // Another connection of the same person answers the form: never counts.
          async () => {
            await handleMcp(asking(A, "sess-elsewhere"), answer(rec.elicitationId(), ACCEPT));
          },
          // The asking connection, replaying the now-taken id: nothing either.
          async () => {
            await handleMcp(asking(A), answer(rec.elicitationId(), ACCEPT));
          },
          async () => {
            const list = await assistant.outsideApprovals({ authData: consoleOf(A) });
            const card = list.approvals.find((x) => x.tool === "book_session");
            approvalId = card?.id ?? "";
            await assistant.declineOutsideApproval({ id: approvalId }, { authData: consoleOf(A) });
          },
        ]),
      },
    );
    expect(o.text).toBe(OUTSIDE_DECLINED);
    expect(await bookings(A, session)).toBe(0);
    expect(await rowById(A, approvalId)).toMatchObject({
      state: "declined",
      decidedSource: "in_app_press",
    });
  });

  it("decline in the host's form: the change is not made", async () => {
    const sess = await elicitingSession(asking(A));
    const rec = recorder();
    const session = await bookable(A);
    const o = await call(
      asking(A),
      "book_session",
      { sessionId: session, athleteId: adam },
      {
        stream: rec.stream,
        mcpSession: sess,
        sleep: naps([
          async () => {
            await handleMcp(asking(A), answer(rec.elicitationId(), DECLINE));
          },
        ]),
      },
    );
    expect(o.text).toBe(OUTSIDE_DECLINED);
    expect(await bookings(A, session)).toBe(0);
  });
});

describe("an OAuth grant asks (D2, ACA-2715's write step-up)", () => {
  /** An OAuth access token carries no session (identity's introspection AuthData). */
  const oauthCaller = (w: CareWorld): AuthData => ({ ...w.guardian, sessionRef: null });
  // ACA-3114: an OAuth standing carries the client identity introspected (V2 of the ACA-2746
  // verify): one without a client id is refused as an app no block list could hold (-32006,
  // mcp/legacy.ts), so the fixture names a registered client, as identity's introspection does.
  const standing = (writeStepUp: McpOAuthStanding["writeStepUp"]): McpTransport => ({
    oauth: {
      grantId: `oag_${"0".repeat(32)}`,
      clientId: "https://claude.ai/oauth/client.json",
      clientName: "Claude",
      writeStepUp,
    },
  });

  it("where the academy marks writes: no host form, and the press in Academorix goes through identity's step-up", async () => {
    const t = standing({ required: true });
    const sess = await elicitingSession(oauthCaller(A), t);
    expect(sess).toMatch(/^mcps\./);
    const rec = recorder();
    const { row } = await previewed(A, oauthCaller(A), {
      ...t,
      stream: rec.stream,
      mcpSession: sess,
      sleep: naps([]),
    });
    expect(rec.sent).toEqual([]);
    expect(row).toMatchObject({
      oauthGrantId: `oag_${"0".repeat(32)}`,
      stepUpRequired: true,
      clientName: "Claude",
      state: "pending",
    });
    expect(row.requester).toMatch(/^g:[0-9a-f]{64}$/);
    const read = await assistant.outsideApproval({ id: row.id }, { authData: consoleOf(A) });
    expect(read.approval.needsStepUp).toBe(true);
    // identity answers for the grant (this one is no grant of the person's): nothing is approved.
    // ACA-3114: AuthData carries the session as identity's sealed handle (ACA-2952), and identity
    // reads a made-up handle such as "sess-console" as no session at all (press-only refusal), so
    // the press comes from a console session with a real handle; identity then judges the grant.
    const sealed = sealSessionRef("outside-console-session");
    if (!sealed) throw new Error("no session handle");
    await expect(
      assistant.approveOutsideApproval(
        { id: row.id, previewHash: await cardHash(A, row.id) },
        { authData: consoleOf(A, sealed) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await rowById(A, row.id)).state).toBe("pending");
  });

  it("an unread step-up rule counts as required: no host form", async () => {
    const t = standing(null);
    const sess = await elicitingSession(oauthCaller(A), t);
    const rec = recorder();
    const { row } = await previewed(A, oauthCaller(A), {
      ...t,
      stream: rec.stream,
      mcpSession: sess,
      sleep: naps([]),
    });
    expect(rec.sent).toEqual([]);
    expect(row).toMatchObject({ stepUpRequired: true, state: "pending" });
  });

  it("where the academy doesn't mark writes, the grant's own host form may approve", async () => {
    const t = standing({ required: false });
    const sess = await elicitingSession(oauthCaller(A), t);
    const rec = recorder();
    const session = await bookable(A);
    const o = await call(
      oauthCaller(A),
      "book_session",
      { sessionId: session, athleteId: adam },
      {
        ...t,
        stream: rec.stream,
        mcpSession: sess,
        sleep: naps([
          // The person's own session is not the asking connection here: ignored.
          async () => {
            await handleMcp(asking(A), answer(rec.elicitationId(), ACCEPT));
          },
        ]),
      },
    );
    // The session's answer took the id without counting: the wait ends without a write.
    expect(o.text).not.toMatch(/^Booked/);
    expect(await bookings(A, session)).toBe(0);

    const sess2 = await elicitingSession(oauthCaller(A), t);
    const rec2 = recorder();
    const session2 = await bookable(A);
    const ok = await call(
      oauthCaller(A),
      "book_session",
      { sessionId: session2, athleteId: adam },
      {
        ...t,
        stream: rec2.stream,
        mcpSession: sess2,
        sleep: naps([
          async () => {
            await handleMcp(oauthCaller(A), answer(rec2.elicitationId(), ACCEPT), t);
          },
        ]),
      },
    );
    expect(ok.text).toMatch(/^Booked/);
    expect(await bookings(A, session2)).toBe(1);
  });
});

describe("connector consent in force: the call and the reply judge the asker alike (D3)", () => {
  let token = "";

  beforeAll(async () => {
    await flag(A, "ai.connectors.consent", true);
    const g = await assistant.createConnectorGrant(
      {
        idempotencyKey: idem(),
        clientId: "claude",
        clientName: "Claude",
        scopes: ["billing.read", "bookings.with_confirmation"],
      },
      { authData: A.guardian },
    );
    token = g.token;
  });
  afterAll(() => flag(A, "ai.connectors.consent", null));

  it("the grant asks and its own reply approves; the session behind it, without the grant, is nobody", async () => {
    const t: McpTransport = { connectorToken: token };
    const sess = await elicitingSession(asking(A), t);
    expect(sess).toMatch(/^mcps\./);
    const rec = recorder();
    const session = await bookable(A);
    const o = await call(
      asking(A),
      "book_session",
      { sessionId: session, athleteId: adam },
      {
        ...t,
        stream: rec.stream,
        mcpSession: sess,
        sleep: naps([
          // No connector token: with consent in force nobody asks, so it never counts (and the
          // id stays for the grant's own answer).
          async () => {
            await handleMcp(asking(A), answer(rec.elicitationId(), ACCEPT));
          },
          async () => {
            await handleMcp(asking(A), answer(rec.elicitationId(), ACCEPT), t);
          },
        ]),
      },
    );
    expect(o.text).toMatch(/^Booked/);
    expect(await bookings(A, session)).toBe(1);
    // Without the grant, the tool call itself is refused, so no form is ever sent from there.
    const r = await handleMcp(
      asking(A),
      msg("tools/call", {
        name: "book_session",
        arguments: { sessionId: session, athleteId: adam },
      }),
    );
    expect(r && "error" in r ? r.error.code : null).toBe(MCP_CONSENT_REQUIRED);
  });

  it("the session the grant's message rode can't press its approval; another session of the person can (D8)", async () => {
    const t: McpTransport = { connectorToken: token };
    const { session, args, token: confirmation, row } = await previewed(A, asking(A), t);
    // The grant asked, and the session its message came on is kept (as a hash) too.
    expect(row.requester).toMatch(/^c:[0-9a-f]{64}$/);
    expect(row.askerSession).toMatch(/^s:[0-9a-f]{64}$/);
    const hash = await cardHash(A, row.id);
    const press = (authData: AuthData) =>
      assistant.approveOutsideApproval({ id: row.id, previewHash: hash }, { authData });
    // The outside assistant's own session ('sess-mcp'), as a bearer or in the console: refused
    // with the fixed words, and the approval still waits.
    const fromAsker: AuthData[] = [{ ...asking(A), method: "bearer" }, consoleOf(A, "sess-mcp")];
    for (const authData of fromAsker)
      await expect(press(authData)).rejects.toMatchObject({
        code: "failed_precondition",
        message: OUTSIDE_APPROVAL_CLOSED,
      });
    expect((await rowById(A, row.id)).state).toBe("pending");
    expect(await bookings(A, session)).toBe(0);
    // The person's console session ('sess-console') approves; the grant's call then books, once.
    const ok = await press(consoleOf(A));
    expect(ok.approval.state).toBe("approved");
    const done = await call(
      asking(A),
      "book_session",
      { ...args, confirmationToken: confirmation },
      t,
    );
    expect(done.text).toMatch(/^Booked/);
    expect(await bookings(A, session)).toBe(1);
  });
});

describe("a channel button (D5)", () => {
  it("counts only with the button issued for that approval, once", async () => {
    const { session, args, token, row } = await previewed(A);
    const a = callerOf(A.guardian);
    expect(
      await approveOutside(a, row.id, { source: "channel_button", previewHash: row.previewHash }),
    ).toMatchObject({ outcome: "refused", reason: "source_refused" });
    expect(
      await approveOutside(a, row.id, {
        source: "channel_button",
        previewHash: row.previewHash,
        buttonId: `cb.${"A".repeat(22)}`,
      }),
    ).toMatchObject({ outcome: "refused", reason: "source_refused" });
    // Someone else can't get a button for it.
    expect(await issueOutsideChannelButton(callerOf(A.otherGuardian), row.id)).toBeNull();
    const issued = await issueOutsideChannelButton(a, row.id);
    if (!issued) throw new Error("no button issued");
    expect(issued.previewHash).toBe(row.previewHash);
    const stored = await rowById(A, row.id);
    expect(stored.channelButtonHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.channelButtonHash).not.toContain(issued.buttonId);
    const press = {
      source: "channel_button",
      previewHash: issued.previewHash,
      buttonId: issued.buttonId,
    };
    expect(await approveOutside(a, row.id, press)).toMatchObject({ outcome: "approved" });
    expect(await approveOutside(a, row.id, press)).toMatchObject({ outcome: "refused" });
    expect(await rowById(A, row.id)).toMatchObject({
      state: "approved",
      decidedSource: "channel_button",
      channelButtonHash: null,
    });
    const done = await call(asking(A), "book_session", { ...args, confirmationToken: token });
    expect(done.text).toMatch(/^Booked/);
    expect(await bookings(A, session)).toBe(1);
  });
});

describe("expiry", () => {
  it("an unanswered approval expires: the card is cleared and no press opens it", async () => {
    const { row } = await previewed(A);
    const hash = await cardHash(A, row.id);
    const swept = await sweepOutsideApprovals(Date.now() + 11 * 60_000);
    expect(swept.expired).toBeGreaterThanOrEqual(1);
    expect(await rowById(A, row.id)).toMatchObject({
      state: "expired",
      previewTitle: null,
      decidedSource: null,
    });
    await expect(
      assistant.approveOutsideApproval(
        { id: row.id, previewHash: hash },
        { authData: consoleOf(A) },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition", message: OUTSIDE_APPROVAL_CLOSED });
  });
});
