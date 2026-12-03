import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION, DEFAULT_AI_POLICY } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, config, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import {
  authAs,
  grant,
  idem,
  refusalCode,
  testSlug,
} from "../../../../../platform/service-kit/testing";
import { opsWorld, type OpsWorld } from "../../../../scheduling/src/__tests__/test-world";
import { briefAvailableFor } from "../../modules/ai_consent/functions/brief/api";
import {
  AssistantAiPolicyCeilingRow,
  AssistantAiPolicyRow,
  AssistantMessageRow,
  AssistantThreadRow,
} from "../../database/entities/entities";
import { outsideApprovalMode } from "../../modules/ai_consent/functions/approvals/outside-store";
import { handleMcp, MCP_POLICY_OFF } from "../../modules/ai_consent/functions/mcp/legacy";
import { getOrm } from "../../database/orm";
import { purgeOldThreads } from "../../modules/data_lifecycle/actions/thread-retention.action";
import { POLICY_FLAG, POLICY_TOOLS } from "../../modules/ai_consent/functions/policy/rules";
import {
  aiPolicyFor,
  effectivePolicyOf,
  policyApprovalSourceOpen,
  policyBriefOpen,
  policyChannelOpen,
  policyChatGate,
  policyGeneratedToolsFor,
  policyTranscriptDaysFor,
} from "../../modules/ai_consent/functions/policy/store";

/*
 * The academy's AI policy (ACA-2744, HIGH), Encore test: written, run by the changed-service gate.
 *
 *   - switch off (the default): the page says unavailable, a save is refused, nothing changes on
 *     any call (MCP, approvals, brief, generated tools: no narrowing);
 *   - who: owners and admins only; a coach, front desk or guardian is refused;
 *   - every change needs a fresh second factor and the version the page loaded; a stale save is
 *     refused, a replayed save answers the same and saves once; an invalid policy and a made-up
 *     tool are refused;
 *   - read on every call: MCP off or a role that may not connect refuses the next MCP message and a
 *     new connection; app_only refuses a chat-app button and an MCP form, never a press in the app;
 *     the brief off makes it unavailable; generated tools are only the ones picked for the role;
 *     transcript days are the policy's, and the purge removes a thread and its messages at the
 *     policy's 7 days while another academy's of the same age stay; a chat channel (WhatsApp,
 *     Telegram, email, Apple) is closed at THE gate by the channel switch, and a conversation by
 *     the roles that may connect, the brief by the channel only;
 *   - the organization's ceiling: only its owner (or an admin reaching every academy), with a
 *     fresh factor; it narrows every academy at once, and an academy save above it is refused; a
 *     non-member learns nothing (not_found);
 *   - tenant isolation: another academy keeps its own policy; RLS fails closed without the tenant.
 */

let w: OpsWorld;
let other: OpsWorld;

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const tenantFlag = (tenantId: string, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );
/** The same person, with a factor proved a minute ago. */
const stepped = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});
const save = (
  who: AuthData,
  version: number,
  policy: Parameters<typeof assistant.setAiPolicy>[0]["policy"],
  idempotencyKey = idem(),
) => assistant.setAiPolicy({ idempotencyKey, version, policy }, { authData: who });
const stored = async (tenantID: string) =>
  withTenant(await getOrm(), { tenantID }, (em) => em.find(AssistantAiPolicyRow, {}));
const versionOf = async (who: AuthData) => (await assistant.aiPolicy({ authData: who })).version;
const caller = (a: AuthData) => ({ ...a, tenantID: a.tenantID ?? "" });

const DAY = 86_400_000;

/** An in-app thread with one question, both `ageDays` old, in `tenantID` (seen by the purge). */
async function seedThread(tenantID: string, who: AuthData, ageDays: number) {
  const at = new Date(Date.now() - ageDays * DAY);
  return withTenant(await getOrm(), { tenantID }, async (em) => {
    await em.execute(
      "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
      [fromPublicId("tenant", tenantID)],
    );
    const thread = em.create(AssistantThreadRow, {
      id: newPublicId("aiThread"),
      tenantId: tenantID,
      userId: who.userID,
      title: "Who is missing today?",
      titleSource: "user",
      sample: false,
      channel: null,
      createdAt: at,
      updatedAt: at,
      lastMessageAt: at,
    });
    // thread_id is a plain column (no relation), so MikroORM can't order one flush holding both:
    // the thread first, then its message, as the product does (ACA-3140, 2b38766856).
    await em.flush();
    const message = em.create(AssistantMessageRow, {
      id: newPublicId("aiMessage"),
      tenantId: tenantID,
      threadId: thread.id,
      userId: who.userID,
      role: "user",
      kind: "message",
      text: "Who is missing today?",
      status: "done",
      createdAt: at,
    });
    await em.flush();
    return { threadId: thread.id, messageId: message.id };
  });
}
const threadExists = async (tenantID: string, id: string) =>
  (await withTenant(await getOrm(), { tenantID }, (em) => em.count(AssistantThreadRow, { id }))) ===
  1;
const messageExists = async (tenantID: string, id: string) =>
  (await withTenant(await getOrm(), { tenantID }, (em) =>
    em.count(AssistantMessageRow, { id }),
  )) === 1;

beforeAll(async () => {
  w = await opsWorld("aipolicy");
  other = await opsWorld("aipolicy2");
  for (const x of [w, other]) {
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: true,
        provider: "anthropic",
        monthlyCap: null,
      },
      { authData: x.owner },
    );
    await tenantFlag(x.tenantId, "ai.connectors.consent", true);
  }
});

describe("switch off (the default)", () => {
  it("the page is unavailable, a save is refused, and nothing changes on any call", async () => {
    const view = await assistant.aiPolicy({ authData: w.owner });
    expect(view.available).toBe(false);
    expect(view.version).toBe(0);
    expect(view.policy).toEqual(DEFAULT_AI_POLICY);
    expect(
      refusalCode(await save(stepped(w.owner), 0, { transcriptDays: 30 }).catch((e) => e)),
    ).toBe("assistant_policy_unavailable");
    expect(await stored(w.tenantId)).toHaveLength(0);
    expect(await aiPolicyFor(caller(w.guardian))).toBeNull();
    expect(await policyChannelOpen(caller(w.guardian), "mcp")).toBe(true);
    expect(await policyApprovalSourceOpen(caller(w.guardian), "channel_button")).toBe(true);
    expect(await policyBriefOpen(caller(w.owner))).toBe(true);
    expect(await policyGeneratedToolsFor(caller(w.owner))).toBeNull();
    expect(await policyTranscriptDaysFor(w.tenantId)).toBeNull();
  });
});

describe("switch on: owners and admins change it", () => {
  beforeAll(async () => {
    await tenantFlag(w.tenantId, POLICY_FLAG, true);
  });

  it("anyone else is refused, reading or writing", async () => {
    for (const who of [w.coach, w.headCoach, w.frontDesk, w.guardian]) {
      expect(refusalCode(await assistant.aiPolicy({ authData: who }).catch((e) => e))).toBe(
        "missing_permission",
      );
      expect(refusalCode(await save(stepped(who), 0, { transcriptDays: 30 }).catch((e) => e))).toBe(
        "missing_permission",
      );
    }
    expect(await stored(w.tenantId)).toHaveLength(0);
  });

  it("a change without a fresh second factor is refused and saves nothing", async () => {
    expect(refusalCode(await save(w.owner, 0, { transcriptDays: 30 }).catch((e) => e))).toBe(
      "step_up_required",
    );
    const old: AuthData = {
      ...w.owner,
      secondFactor: "totp",
      secondFactorAt: new Date(Date.now() - 3_600_000).toISOString(),
    };
    expect(refusalCode(await save(old, 0, { transcriptDays: 30 }).catch((e) => e))).toBe(
      "step_up_required",
    );
    expect(await stored(w.tenantId)).toHaveLength(0);
  });

  it("an invalid policy or a made-up tool is refused", async () => {
    const owner = stepped(w.owner);
    for (const bad of [
      { transcriptDays: 365 },
      { transcriptDays: 6 },
      { connectRoles: ["medical"] },
      { approvalMode: "model_says_yes" },
      { tools: [{ role: "coach", tools: ["Not A Name"] }] },
    ])
      expect(refusalCode(await save(owner, 0, bad).catch((e) => e))).toBe(
        "assistant_policy_invalid",
      );
    expect(
      refusalCode(
        await save(owner, 0, { tools: [{ role: "coach", tools: ["made_up_tool"] }] }).catch(
          (e) => e,
        ),
      ),
    ).toBe("assistant_policy_above_ceiling");
    expect(refusalCode(await save(owner, 0, {}).catch((e) => e))).toBe(
      "assistant_policy_nothing_to_change",
    );
    expect(await stored(w.tenantId)).toHaveLength(0);
  });

  it("saves with a fresh factor, once per key, and refuses a stale version", async () => {
    const owner = stepped(w.owner);
    const key = idem();
    const first = await save(owner, 0, { transcriptDays: 30 }, key);
    expect(first.version).toBe(1);
    expect(first.policy.transcriptDays).toBe(30);
    const replay = await save(owner, 0, { transcriptDays: 30 }, key);
    expect(replay.version).toBe(1);
    expect(await stored(w.tenantId)).toHaveLength(1);
    expect(refusalCode(await save(owner, 0, { transcriptDays: 14 }).catch((e) => e))).toBe(
      "assistant_policy_changed_elsewhere",
    );
    expect(await policyTranscriptDaysFor(w.tenantId)).toBe(30);
  });
});

describe("read on every call", () => {
  beforeAll(async () => {
    await tenantFlag(w.tenantId, POLICY_FLAG, true);
  });

  it("MCP off refuses the next MCP message and a new connection", async () => {
    const owner = stepped(w.owner);
    await save(owner, await versionOf(owner), {
      channels: { mcp: false },
    });
    const res = await handleMcp(w.guardian, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(res && "error" in res ? res.error.code : null).toBe(MCP_POLICY_OFF);
    expect(
      refusalCode(
        await assistant
          .createConnectorGrant(
            {
              idempotencyKey: idem(),
              clientId: "claude",
              clientName: "Claude",
              scopes: ["billing.read"],
            },
            { authData: w.guardian },
          )
          .catch((e) => e),
      ),
    ).toBe("assistant_policy_channel_off");
    // The consent (the OAuth consent asks it too) is refused, and nothing is in force.
    expect(
      refusalCode(
        await assistant
          .connectorConsent({ client: "claude", name: "Claude" }, { authData: w.guardian })
          .catch((e) => e),
      ),
    ).toBe("assistant_policy_channel_off");
    expect((await assistant.connectorScopesNow({ authData: w.guardian })).scopes).toEqual([]);
  });

  it("a role that may not connect is refused on MCP, while the channel is on", async () => {
    const owner = stepped(w.owner);
    await save(owner, await versionOf(owner), {
      channels: { mcp: true },
      connectRoles: ["owner"],
    });
    const res = await handleMcp(w.guardian, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect(res && "error" in res ? res.error.code : null).toBe(MCP_POLICY_OFF);
    expect(await policyChannelOpen(caller(w.guardian), "mcp")).toBe(false);
    expect(await policyChannelOpen(caller(w.owner), "mcp")).toBe(true);
    expect(
      refusalCode(
        await assistant
          .connectorConsent({ client: "claude", name: "Claude" }, { authData: w.guardian })
          .catch((e) => e),
      ),
    ).toBe("assistant_policy_role_cannot_connect");
    expect((await assistant.connectorScopesNow({ authData: w.guardian })).scopes).toEqual([]);
  });

  it("app_only accepts a press in the app and refuses chat-app buttons and MCP forms", async () => {
    const owner = stepped(w.owner);
    await save(owner, await versionOf(owner), { approvalMode: "app_only" });
    const g = caller(w.guardian);
    // ACA-2723 reads the stricter of its own setting (unset: elicitation_or_app) and the policy.
    expect(await outsideApprovalMode(g)).toBe("app_only");
    expect(await policyApprovalSourceOpen(g, "in_app_press")).toBe(true);
    expect(await policyApprovalSourceOpen(g, "out_of_band_push")).toBe(true);
    expect(await policyApprovalSourceOpen(g, "channel_button")).toBe(false);
    expect(await policyApprovalSourceOpen(g, "elicitation")).toBe(false);
    for (const typed of ["chat_text", "tool_input", "model_text", "channel_text", 42, null])
      expect(await policyApprovalSourceOpen(g, typed)).toBe(false);
  });

  it("off: outside assistants and chat apps change nothing, the app still approves", async () => {
    const owner = stepped(w.owner);
    await save(owner, await versionOf(owner), { approvalMode: "off" });
    const g = caller(w.guardian);
    expect(await outsideApprovalMode(g)).toBe("off");
    expect(await policyApprovalSourceOpen(g, "in_app_press")).toBe(true);
    expect(await policyApprovalSourceOpen(g, "channel_button")).toBe(false);
    expect(await policyApprovalSourceOpen(g, "elicitation")).toBe(false);
    await save(owner, await versionOf(owner), { approvalMode: "elicitation_or_app" });
    expect(await outsideApprovalMode(g)).toBe("elicitation_or_app");
  });

  it("chat channels: THE gate reads the channel and, outside the brief, the roles that may connect", async () => {
    const owner = stepped(w.owner);
    // From the case above: MCP on, owners only may connect; the chat channels are off by default.
    await save(owner, await versionOf(owner), {
      channels: { email: true },
      connectRoles: ["owner"],
    });
    expect(await policyChatGate(caller(w.owner), "telegram", false)).toBe("channel_off");
    expect(await policyChatGate(caller(w.owner), "telegram", true)).toBe("channel_off");
    expect(await policyChatGate(caller(w.guardian), "email", false)).toBe("role_cannot_connect");
    expect(await policyChatGate(caller(w.guardian), "email", true)).toBeNull();
    expect(await policyChatGate(caller(w.owner), "email", false)).toBeNull();
    // Another academy (no policy saved, the switch off there): nothing narrowed.
    expect(await policyChatGate(caller(other.guardian), "telegram", false)).toBeNull();
    await save(owner, await versionOf(owner), { channels: { email: false } });
    expect(await policyChatGate(caller(w.owner), "email", false)).toBe("channel_off");
  });

  it("the brief off makes it unavailable to every role", async () => {
    await tenantFlag(w.tenantId, "ai.morningBrief", true);
    const owner = stepped(w.owner);
    await save(owner, await versionOf(owner), { brief: { enabled: false } });
    expect(await policyBriefOpen(caller(w.owner))).toBe(false);
    expect(
      await briefAvailableFor({ ...caller(w.headCoach), userID: w.headCoach.userID ?? "" }),
    ).toBe(false);
  });

  it("generated tools are only the ones picked for the caller's role", async () => {
    const owner = stepped(w.owner);
    const tool = POLICY_TOOLS.find((t) => t.kind === "read")?.name ?? "";
    await save(owner, await versionOf(owner), { tools: [{ role: "coach", tools: [tool] }] });
    expect(await policyGeneratedToolsFor(caller(w.coach))).toEqual([tool]);
    expect(await policyGeneratedToolsFor(caller(w.headCoach))).toEqual([tool]);
    expect(await policyGeneratedToolsFor(caller(w.frontDesk))).toEqual([]);
    expect(await policyGeneratedToolsFor(caller(w.guardian))).toEqual([]);
  });

  it("transcripts are purged at the policy's days, not the platform window; another academy keeps its own", async () => {
    const owner = stepped(w.owner);
    await save(owner, await versionOf(owner), { transcriptDays: 7 });
    expect(await policyTranscriptDaysFor(w.tenantId)).toBe(7);
    const ours = await seedThread(w.tenantId, w.guardian, 10);
    const fresh = await seedThread(w.tenantId, w.guardian, 3);
    const theirs = await seedThread(other.tenantId, other.guardian, 10);
    await purgeOldThreads({});
    // Ten days is inside the platform's 90-day window: only the policy's 7 days removes it.
    expect(await threadExists(w.tenantId, ours.threadId)).toBe(false);
    expect(await messageExists(w.tenantId, ours.messageId)).toBe(false);
    expect(await threadExists(w.tenantId, fresh.threadId)).toBe(true);
    expect(await messageExists(w.tenantId, fresh.messageId)).toBe(true);
    expect(await threadExists(other.tenantId, theirs.threadId)).toBe(true);
    expect(await messageExists(other.tenantId, theirs.messageId)).toBe(true);
  });
});

describe("tenant isolation", () => {
  it("another academy keeps its own policy; RLS fails closed without the tenant", async () => {
    await tenantFlag(other.tenantId, POLICY_FLAG, true);
    const theirs = await assistant.aiPolicy({ authData: other.owner });
    expect(theirs.version).toBe(0);
    expect(theirs.policy).toEqual(DEFAULT_AI_POLICY);
    expect(await stored(other.tenantId)).toHaveLength(0);
    expect((await effectivePolicyOf(other.tenantId)).channels.mcp).toBe(true);
    const rows = await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_ai_policies");
    expect(rows[0]?.n).toBe("0");
    expect((await stored(w.tenantId)).length).toBe(1);
  });
});

describe("an organization's ceiling", () => {
  let orgOwner: AuthData;
  let accountId = "";
  let tenantId = "";
  let academyOwner: AuthData;

  beforeAll(async () => {
    const email = `${testSlug("aiceiling")}@example.test`;
    const u = await identity.createUser({
      email,
      name: "Ceiling Owner",
      password: null,
      givenName: "Ceiling",
      familyName: "Owner",
      verified: true,
    });
    orgOwner = authAs({ tenantID: null, userID: u.userId, name: "Ceiling Owner" });
    const slug = `ai-ceiling-${testSlug("c")}`;
    const created = await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: `Academy ${slug}`,
        sports: ["football"],
        country: "AE",
        language: "en",
        slug,
      },
      { authData: orgOwner },
    );
    tenantId = created.tenantId;
    accountId = (await tenancy.academyOrganization({ tenantId })).accountId ?? "";
    const root = await tenancy.rootScope({ authData: authAs({ tenantID: tenantId, name: "t" }) });
    academyOwner = authAs({
      tenantID: tenantId,
      userID: u.userId,
      grants: [grant("owner", root.path)],
      name: "Ceiling Owner",
    });
    await tenantFlag(tenantId, POLICY_FLAG, true);
  });

  it("the academy knows its organization", () => {
    expect(accountId).toMatch(/^acc_/);
  });

  it("a non-member learns nothing, reading or writing", async () => {
    for (const who of [w.owner, other.owner]) {
      expect(
        refusalCode(
          await assistant.aiPolicyCeiling({ accountId }, { authData: who }).catch((e) => e),
        ),
      ).toBe("tenancy_not_found");
      expect(
        refusalCode(
          await assistant
            .setAiPolicyCeiling(
              {
                idempotencyKey: idem(),
                accountId,
                version: 0,
                ceiling: {
                  channels: {
                    mcp: false,
                    whatsapp: false,
                    telegram: false,
                    email: false,
                    apple: false,
                  },
                  connectRoles: [],
                  generatedTools: "off",
                  approvalMode: "app_only",
                  brief: false,
                  transcriptDaysMax: 7,
                },
              },
              { authData: stepped(who) },
            )
            .catch((e) => e),
        ),
      ).toBe("tenancy_not_found");
    }
    const rows = await withGlobal(await getOrm(), (em) =>
      em.find(AssistantAiPolicyCeilingRow, { accountId }),
    );
    expect(rows).toHaveLength(0);
  });

  it("the owner sets it with a fresh factor; it narrows the academy at once", async () => {
    const ceiling = {
      channels: { mcp: true, whatsapp: false, telegram: false, email: true, apple: false },
      connectRoles: ["owner", "admin"],
      generatedTools: "reads",
      approvalMode: "app_only",
      brief: false,
      transcriptDaysMax: 30,
    };
    expect(
      refusalCode(
        await assistant
          .setAiPolicyCeiling(
            { idempotencyKey: idem(), accountId, version: 0, ceiling },
            { authData: orgOwner },
          )
          .catch((e) => e),
      ),
    ).toBe("step_up_required");
    const view = await assistant.setAiPolicyCeiling(
      { idempotencyKey: idem(), accountId, version: 0, ceiling },
      { authData: stepped(orgOwner) },
    );
    expect(view.version).toBe(1);
    const e = await effectivePolicyOf(tenantId);
    // The academy's default lets every role connect; the ceiling keeps owner and admin only
    // (effectivePolicy is the intersection, pinned in @academorix/domain ai-policy.test.ts since
    // e4f5877cbb, which wrote [] here): every family and staff role below them is cut at once.
    expect(e.connectRoles).toEqual(["owner", "admin"]);
    expect(e.approvalMode).toBe("app_only");
    expect(e.brief.enabled).toBe(false);
    expect(e.transcriptDays).toBe(30);
    const page = await assistant.aiPolicy({ authData: academyOwner });
    expect(page.ceiling?.transcriptDaysMax).toBe(30);
    expect(page.locks).toEqual(expect.arrayContaining(["connectRoles.guardian", "approvalMode"]));
  });

  it("an academy save above the ceiling is refused, never trimmed", async () => {
    const owner = stepped(academyOwner);
    expect(
      refusalCode(
        await save(owner, await versionOf(owner), {
          channels: { whatsapp: true },
          connectRoles: ["owner"],
          approvalMode: "app_only",
          brief: { enabled: false },
        }).catch((e) => e),
      ),
    ).toBe("assistant_policy_above_ceiling");
    const ok = await save(owner, await versionOf(owner), {
      connectRoles: ["owner"],
      approvalMode: "app_only",
      brief: { enabled: false },
      transcriptDays: 14,
    });
    expect(ok.locks).toEqual([]);
    expect(ok.effective.transcriptDays).toBe(14);
  });

  it("an invalid ceiling is refused", async () => {
    expect(
      refusalCode(
        await assistant
          .setAiPolicyCeiling(
            {
              idempotencyKey: idem(),
              accountId,
              version: 1,
              ceiling: {
                channels: { mcp: true, whatsapp: true, telegram: true, email: true, apple: true },
                connectRoles: ["root"],
                generatedTools: "all",
                approvalMode: "anywhere",
                brief: true,
                transcriptDaysMax: 365,
              },
            },
            { authData: stepped(orgOwner) },
          )
          .catch((e) => e),
      ),
    ).toBe("assistant_ceiling_invalid");
  });
});
