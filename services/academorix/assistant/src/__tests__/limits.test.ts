import { AI_NOTICE_VERSION, errorCodeOf } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, assistant, config, safety } from "~encore/clients";

import type { OpsWorld } from "../../../scheduling/src/__tests__/test-world";
import { careWorld, giveFamilyConsent } from "../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { operatorWithCapabilities } from "../../../../platform/support/src/contracts/testing/test-world";
import {
  aiClientBlock,
  aiClientBlocked,
  aiKillRefusal,
  limitsDeps,
  takeAiLimit,
} from "../modules/ai_consent/functions/limits";
import {
  handleMcp,
  MCP_AI_OFF,
  MCP_CLIENT_BLOCKED,
  MCP_CONSENT_REQUIRED,
  MCP_RATE_LIMITED,
} from "../modules/ai_consent/functions/mcp/legacy";
import {
  namedAiClient,
  registeredAiClient,
} from "../modules/ai_consent/functions/policy/client-identity-rule";
import {
  AI_KILL_MESSAGE,
  AI_LIMIT_MESSAGE,
  AI_PAGE_ROWS,
} from "../modules/ai_consent/functions/policy/limits-rule";

/*
 * ACA-2746 (threat EX, runbook R-4 / R-6), the I/O side. Encore test: written, run by the suite,
 * not by the builder. Refusal paths: each of the five kill switches answers its fixed words on the
 * very next request after it is switched off (and the next request after it is back on runs), the
 * 61st call of a minute is refused with the seconds to wait and is not counted, the academy's lower
 * policy applies, the counters are per academy (tenant isolation), and only an operator with
 * `platform_config` and a fresh second factor changes the client block list. The pure limits and
 * the load tests are policy/limits-rule.test.ts and policy/limits-load.test.ts.
 */

type Rpc = Awaited<ReturnType<typeof handleMcp>>;

const platformOperator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let A: OpsWorld;
let B: OpsWorld;
let n = 0;

const rpc = (who: AuthData, method: string, params?: Record<string, unknown>, token?: string) =>
  handleMcp(
    who,
    { jsonrpc: "2.0", id: ++n, method, ...(params ? { params } : {}) },
    token ? { connectorToken: token } : {},
  );
const balances = (who: AuthData, token?: string) =>
  rpc(who, "tools/call", { name: "child_balances", arguments: {} }, token);
const errorOf = (r: Rpc) => (r && "error" in r ? r.error : null);
const answered = (r: Rpc) => r !== null && "result" in r;

/** An Encore call's refusal as `code/stable code`, or ok. */
const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (e instanceof APIError) return `${e.code}/${errorCodeOf(e.details) ?? "-"}`;
    throw e;
  }
};

const aiSwitch = (w: OpsWorld, enabled: boolean) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );

const engine = (value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key: "ai.engine", value, reason: "test" },
    { authData: platformOperator },
  );

const consentFlag = (w: OpsWorld, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: "ai.connectors.consent",
      value,
      reason: "test",
    },
    { authData: platformOperator },
  );

const connect = (w: OpsWorld, clientId: string) =>
  assistant.createConnectorGrant(
    { idempotencyKey: idem(), clientId, clientName: clientId, scopes: ["billing.read"] },
    { authData: w.guardian },
  );

/** The guardian's child in a world (the AI consent is given for them). */
const firstChild = (w: OpsWorld): string => {
  const id = w.u10.athletes[0];
  if (!id) throw new Error("the world has no child");
  return id;
};

beforeAll(async () => {
  A = await careWorld("limits-a");
  B = await careWorld("limits-b");
  for (const w of [A, B]) {
    await aiSwitch(w, true);
    await giveFamilyConsent(w.guardian);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: firstChild(w), kind: "ai", granted: true },
      { authData: w.guardian },
    );
  }
});

afterEach(() => vi.restoreAllMocks());

/** Pin the counters' clock to a fresh minute (each test its own, so no test eats another's). */
let minute = Date.UTC(2031, 0, 1, 0, 0, 0);
const freshMinute = () => {
  minute += 120_000;
  const at = minute;
  vi.spyOn(limitsDeps, "now").mockReturnValue(at);
  return at;
};

describe("kill switches answer their fixed words within one request (MCP)", () => {
  it("1. platform ai.engine off: the next message is refused; back on, the next one runs", async () => {
    await engine(false);
    try {
      const r = await rpc(A.guardian, "tools/list");
      expect(errorOf(r)).toEqual({ code: MCP_AI_OFF, message: AI_KILL_MESSAGE.platform });
      expect(errorOf(await balances(A.guardian))).toMatchObject({
        message: AI_KILL_MESSAGE.platform,
      });
    } finally {
      await engine(null);
    }
    expect(answered(await rpc(A.guardian, "tools/list"))).toBe(true);
  });

  it("2. the academy's AI switch off: refused in that academy only", async () => {
    await aiSwitch(A, false);
    try {
      expect(errorOf(await rpc(A.guardian, "tools/list"))).toEqual({
        code: MCP_AI_OFF,
        message: AI_KILL_MESSAGE.academy,
      });
      // Academy B is not touched (tenant isolation of the switch).
      expect(answered(await rpc(B.guardian, "tools/list"))).toBe(true);
    } finally {
      await aiSwitch(A, true);
    }
    expect(answered(await rpc(A.guardian, "tools/list"))).toBe(true);
  });

  it("3. a chat channel's switch off: the channel level answers (every channel flag is off here)", async () => {
    const v = await aiKillRefusal(A.owner, { channel: "telegram" });
    expect(v).toEqual({
      ok: false,
      level: "channel",
      code: "assistant_channel_off",
      message: AI_KILL_MESSAGE.channel,
    });
    // No channel in play: the channel switch is not asked.
    expect(await aiKillRefusal(A.owner)).toEqual({ ok: true });
  });

  it("4. the person revokes the grant: the next call answers the grant's words", async () => {
    await consentFlag(A, true);
    try {
      const g = await connect(A, "claude");
      expect(answered(await balances(A.guardian, g.token))).toBe(true);
      await assistant.revokeConnectorGrant({ id: g.grant.id }, { authData: A.guardian });
      expect(errorOf(await balances(A.guardian, g.token))).toEqual({
        code: MCP_CONSENT_REQUIRED,
        message: AI_KILL_MESSAGE.grant,
      });
    } finally {
      await consentFlag(A, null);
    }
  });

  it("5. an operator blocks the app: refused in every academy at once; unblocked, it runs", async () => {
    const editor = await operatorWithCapabilities(["platform_config"], { name: "Bea Blocker" });
    await consentFlag(A, true);
    await consentFlag(B, true);
    try {
      const inA = await connect(A, "rogue-app");
      const inB = await connect(B, "rogue-app");
      const other = await connect(A, "good-app");
      await assistant.blockAiClient(
        {
          idempotencyKey: idem(),
          clientId: " Rogue-App ",
          reason: "Exfiltration pattern seen in incident drill",
        },
        { authData: editor },
      );
      const asking: [AuthData, string][] = [
        [A.guardian, inA.token],
        [B.guardian, inB.token],
      ];
      for (const [who, token] of asking) {
        expect(errorOf(await rpc(who, "tools/list", undefined, token))).toEqual({
          code: MCP_CLIENT_BLOCKED,
          message: AI_KILL_MESSAGE.client,
        });
        expect(errorOf(await balances(who, token))).toMatchObject({ code: MCP_CLIENT_BLOCKED });
      }
      // Another app of the same person is not blocked.
      expect(answered(await balances(A.guardian, other.token))).toBe(true);
      await assistant.unblockAiClient(
        { idempotencyKey: idem(), clientId: "rogue-app", reason: "Drill over, app cleared again" },
        { authData: editor },
      );
      expect(answered(await balances(A.guardian, inA.token))).toBe(true);
    } finally {
      await consentFlag(A, null);
      await consentFlag(B, null);
    }
  });

  it("ACA-2895: a block row holding an origin covers a new registration from it, and a named client never", async () => {
    vi.spyOn(limitsDeps, "blocksFor").mockResolvedValue([
      { clientId: "oac_blocked28950000000000000", origins: ["https://rogue.example.net"] },
    ]);
    expect(
      await aiClientBlock(
        registeredAiClient("oac_fresh2895000000000000000", ["https://rogue.example.net"]),
      ),
    ).toBe("origin");
    expect(await aiClientBlock(registeredAiClient("oac_blocked28950000000000000", []))).toBe(
      "client",
    );
    expect(await aiClientBlock(namedAiClient("rogue-app"))).toBeNull();
    expect(await aiClientBlock(null)).toBeNull();
    expect(await aiClientBlock("invalid")).toBe("invalid");
  });

  it("the block list fails closed: an unreadable list or an impossible client id is blocked", async () => {
    vi.spyOn(limitsDeps, "blocksFor").mockRejectedValue(new Error("db down"));
    expect(await aiClientBlocked("claude")).toBe(true);
    vi.restoreAllMocks();
    expect(await aiClientBlocked("has spaces")).toBe(true);
    expect(await aiClientBlocked(null)).toBe(false);
    expect(await aiClientBlocked("claude")).toBe(false);
  });

  it("the platform switch unreadable counts as off (fails closed)", async () => {
    vi.spyOn(limitsDeps, "availability").mockRejectedValue(new Error("ai down"));
    expect(await aiKillRefusal(A.owner)).toMatchObject({ ok: false, level: "platform" });
  });
});

describe("rate limits per grant, academy and client (MCP)", () => {
  // 62 MCP calls take 26-30 s on a test box, at the 30 s default: a timed-out body keeps running and
  // re-pins `now` to its next minute inside the following test (which then never reaches its limit).
  // Its own budget, so it finishes inside its own test.
  it("the 61st call of a minute is refused with the seconds to wait, and is not counted", async () => {
    const at = freshMinute();
    for (let i = 0; i < 60; i++) expect(answered(await balances(A.guardian))).toBe(true);
    const refused = await balances(A.guardian);
    expect(refused).toMatchObject({
      error: {
        code: MCP_RATE_LIMITED,
        message: AI_LIMIT_MESSAGE.per_minute,
        data: { retryAfter: 60 },
      },
    });
    // tools/list and ping are not calls: they still answer.
    expect(answered(await rpc(A.guardian, "tools/list"))).toBe(true);
    // The next minute takes calls again.
    vi.spyOn(limitsDeps, "now").mockReturnValue(at + 60_000);
    expect(answered(await balances(A.guardian))).toBe(true);
  }, 120_000);

  it("the academy's policy lowers the numbers for its grants", async () => {
    freshMinute();
    vi.spyOn(limitsDeps, "academyOverride").mockResolvedValue({ perMinute: 3 });
    for (let i = 0; i < 3; i++) expect(answered(await balances(A.otherGuardian))).toBe(true);
    expect(errorOf(await balances(A.otherGuardian))).toMatchObject({ code: MCP_RATE_LIMITED });
  });

  it("tenant isolation: academy A's spent allowance leaves academy B's untouched", async () => {
    freshMinute();
    vi.spyOn(limitsDeps, "academyOverride").mockResolvedValue({ perMinute: 2 });
    for (let i = 0; i < 2; i++) expect(answered(await balances(A.guardian))).toBe(true);
    expect(errorOf(await balances(A.guardian))).toMatchObject({ code: MCP_RATE_LIMITED });
    for (let i = 0; i < 2; i++) expect(answered(await balances(B.guardian))).toBe(true);
    // The academy's own allowance counts every grant in it: A's counters are A's only.
    const a = { ...A.guardian, tenantID: A.tenantId, userID: A.guardian.userID };
    const b = { ...B.guardian, tenantID: B.tenantId, userID: B.guardian.userID };
    expect(await takeAiLimit(a, { subject: { kind: "grant", id: "s:probe" } })).toEqual({
      ok: true,
    });
    expect(await takeAiLimit(b, { subject: { kind: "grant", id: "s:probe" } })).toEqual({
      ok: true,
    });
  });

  it("ACA-2895: a tenant-B member naming a client never spends tenant A's allowance for it", async () => {
    freshMinute();
    const keys: string[] = [];
    vi.spyOn(limitsDeps.store, "increment").mockImplementation(async (key, window) => {
      // The key is an AiLimitKey object (193a075fc9): compare it whole, never as "[object Object]".
      if (window === "minute") keys.push(JSON.stringify(key));
      return 1;
    });
    const a = { ...A.guardian, tenantID: A.tenantId, userID: A.guardian.userID };
    const b = { ...B.guardian, tenantID: B.tenantId, userID: B.guardian.userID };
    const subject = { kind: "grant" as const, id: "s:probe-2895" };
    const named = namedAiClient("claude");
    await takeAiLimit(a, { subject, client: named });
    await takeAiLimit(b, { subject, client: named });
    // grant, academy, client per call: the named client's counters differ by academy.
    expect(keys).toHaveLength(6);
    expect(keys[2]).not.toBe(keys[5]);
    keys.length = 0;
    const registered = registeredAiClient("oac_registered2895000000000", [
      "https://app.example.com",
    ]);
    await takeAiLimit(a, { subject, client: registered });
    await takeAiLimit(b, { subject, client: registered });
    // A registered app has one platform allowance, whichever academy calls.
    expect(keys[2]).toBe(keys[5]);
  });

  it("each connector grant has its own allowance, and a refused call records no use", async () => {
    freshMinute();
    vi.spyOn(limitsDeps, "academyOverride").mockResolvedValue({ perMinute: 1 });
    await consentFlag(A, true);
    try {
      const one = await connect(A, "claude");
      const two = await connect(A, "chatgpt");
      const spy = vi.spyOn(auditRecorded, "publish");
      expect(answered(await balances(A.guardian, one.token))).toBe(true);
      expect(errorOf(await balances(A.guardian, one.token))).toMatchObject({
        code: MCP_RATE_LIMITED,
      });
      expect(answered(await balances(A.guardian, two.token))).toBe(true);
      // Two calls ran, so two uses; the refused one recorded none.
      const uses = spy.mock.calls.filter((c) => c[0].action === "assistant.connector_used");
      expect(uses).toHaveLength(2);
    } finally {
      await consentFlag(A, null);
    }
  });

  it("the counters failing refuse the call (an outside assistant never runs unmetered)", async () => {
    freshMinute();
    vi.spyOn(limitsDeps.store, "increment").mockRejectedValue(new Error("cache down"));
    expect(errorOf(await balances(B.otherGuardian))).toMatchObject({
      code: MCP_RATE_LIMITED,
      message: AI_LIMIT_MESSAGE.unavailable,
    });
  });

  it("a tenant or academy argument changes nothing: it is refused before any count", async () => {
    freshMinute();
    const r = await rpc(B.guardian, "tools/call", {
      name: "child_balances",
      arguments: { tenantId: A.tenantId },
    });
    expect(r).toMatchObject({ result: { isError: true } });
  });

  it("pages are 50 rows at most", () => {
    expect(AI_PAGE_ROWS).toBe(50);
  });
});

describe("the operator's client block list (Ops)", () => {
  const REASON = "Abuse report from the platform security review";

  it("only operators read it; only platform_config with a fresh second factor changes it", async () => {
    const editor = await operatorWithCapabilities(["platform_config"], { name: "Ezra Editor" });
    const stale = await operatorWithCapabilities(["platform_config"], {
      fresh: false,
      name: "Sami Stale",
    });
    const reader = await operatorWithCapabilities(["support"], { name: "Rana Reader" });
    const block = (who: AuthData, clientId = "spam-bot", reason = REASON) =>
      assistant.blockAiClient({ idempotencyKey: idem(), clientId, reason }, { authData: who });

    // A member of an academy is not an operator: not found, for reads and writes alike.
    expect(await outcome(assistant.operatorAiClientBlocks({ authData: A.owner }))).toBe(
      "not_found/assistant_not_found",
    );
    expect(await outcome(block(A.owner))).toBe("not_found/assistant_not_found");
    // An operator without platform_config reads but can't write.
    expect(await assistant.operatorAiClientBlocks({ authData: reader })).toMatchObject({
      canEdit: false,
    });
    expect(await outcome(block(reader))).toBe("not_found/assistant_not_found");
    // platform_config without a fresh second factor is asked to confirm.
    expect(await outcome(block(stale))).toBe("permission_denied/operator_step_up_required");
    // A bad client id or a short reason is refused.
    expect(await outcome(block(editor, "a"))).toBe(
      "invalid_argument/assistant_ai_client_id_invalid",
    );
    expect(await outcome(block(editor, "spam-bot", "short"))).not.toBe("ok");

    const first = await block(editor, "Spam-Bot");
    expect(first.block).toMatchObject({ clientId: "spam-bot", reason: REASON });
    // Blocking again keeps the first block.
    const again = await block(editor, "spam-bot", "A second reason that is long enough");
    expect(again.block.blockedAt).toBe(first.block.blockedAt);
    const list = await assistant.operatorAiClientBlocks({ authData: reader });
    expect(list.blocks.map((b) => b.clientId)).toContain("spam-bot");

    const unblock = (who: AuthData, clientId = "spam-bot") =>
      assistant.unblockAiClient(
        { idempotencyKey: idem(), clientId, reason: "Cleared after review" },
        { authData: who },
      );
    expect(await outcome(unblock(reader))).toBe("not_found/assistant_not_found");
    expect(await unblock(editor)).toEqual({ clientId: "spam-bot" });
    expect(await outcome(unblock(editor))).toBe("not_found/assistant_ai_client_block_not_found");
  });
});
