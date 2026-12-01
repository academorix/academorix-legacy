import { withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assistant, config } from "~encore/clients";

import { opsWorld, type OpsWorld } from "../../../../scheduling/src/__tests__/test-world";
import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../../platform/audit/src/infra/topics";
import { AssistantChannelProviderRow } from "../../database/entities/entities";
import { getOrm } from "../../database/orm";
import { RESIDENCY_MESSAGE } from "../../modules/ai_consent/functions/residency";
import {
  AI_POLICIES_FLAG,
  academyRegion,
  assertAiResidency,
  residencyFor,
  residencyRefusal,
  resetResidencyCache,
} from "../../modules/ai_consent/functions/policy/residency-api";

/*
 * ACA-2747, the I/O side of AI data residency (Encore test: written, run by the suite, not by the
 * builder). The academy's region comes from tenancy for the session's tenant; an unreadable or
 * unknown region refuses every surface; the admin's data-flow view and the channel provider
 * records are behind `ai.policies` (off = not_found), need settings.tenant.view / .edit, are
 * audited, and are isolated per academy (RLS, tenant from the session).
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let A: OpsWorld;
let B: OpsWorld;

const policies = (w: OpsWorld, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: AI_POLICIES_FLAG,
      value,
      reason: "test",
    },
    { authData: operator },
  );

const record = (who: AuthData, channel: string) =>
  assistant.recordAiChannelProvider({ idempotencyKey: idem(), channel }, { authData: who });

beforeAll(async () => {
  A = await opsWorld("residency-a");
  B = await opsWorld("residency-b");
  await policies(A, true);
});

afterEach(() => {
  vi.restoreAllMocks();
  resetResidencyCache();
});

describe("the academy's region comes from tenancy, for the session's tenant", () => {
  it("a test academy lives in uae; every surface is allowed there today", async () => {
    expect(await academyRegion({ ...A.owner, tenantID: A.tenantId })).toBe("uae");
    for (const surface of ["chat", "capability", "mcp", "brief", "workflow"] as const) {
      const v = await residencyFor(A.owner, surface);
      expect(v.allowed, surface).toBe(true);
    }
  });

  it("an unknown region is refused on every surface, with the stable code", async () => {
    const deps = { region: async () => "unknown" };
    for (const surface of ["chat", "capability", "mcp", "channel", "brief", "workflow"] as const) {
      const v = await residencyFor(A.owner, surface, { deps });
      expect(v.allowed ? null : v.reason, surface).toBe("region_unknown");
    }
    await expect(assertAiResidency(A.owner, "chat", { deps })).rejects.toMatchObject({
      code: "failed_precondition",
      message: RESIDENCY_MESSAGE.region_unknown,
    });
    expect(await residencyRefusal(A.guardian, "mcp", { deps })).toBe(
      RESIDENCY_MESSAGE.region_unknown,
    );
  });

  it("a region read that fails is unknown and refused, and is never cached", async () => {
    const deps = { region: () => Promise.reject(new Error("tenancy down")) };
    expect(await residencyRefusal(A.owner, "chat", { deps })).toBe(
      RESIDENCY_MESSAGE.region_unknown,
    );
    // The live read afterwards answers the real region.
    expect(await residencyRefusal(A.owner, "chat")).toBeNull();
  });

  it("a caller with no academy in the session is refused (no tenant, no region)", async () => {
    const nobody = authAs({ tenantID: null, name: "No Academy" });
    expect(await residencyRefusal(nobody, "chat")).toBe(RESIDENCY_MESSAGE.region_unknown);
  });

  it("a cell serving another region refuses: AI data is stored only in the academy's region", async () => {
    expect(await residencyRefusal(A.owner, "chat", { deps: { servedRegion: () => "ksa" } })).toBe(
      RESIDENCY_MESSAGE.storage_elsewhere,
    );
  });

  it("each academy reads its own region; B's session never answers for A", async () => {
    const seen: string[] = [];
    const deps = {
      region: async (a: AuthData) => {
        seen.push(a.tenantID ?? "");
        return "uae";
      },
    };
    await residencyFor(A.owner, "chat", { deps });
    await residencyFor(B.owner, "chat", { deps });
    expect(seen).toEqual([A.tenantId, B.tenantId]);
  });
});

describe("channels: a provider on the register, confirmed, recorded by the academy", () => {
  it("today every channel is refused: WhatsApp's place is unconfirmed, the rest are not listed", async () => {
    expect(await residencyRefusal(A.owner, "channel", { channel: "whatsapp" })).toBe(
      RESIDENCY_MESSAGE.channel_location_unconfirmed,
    );
    for (const channel of ["telegram", "email", "apple"])
      expect(await residencyRefusal(A.owner, "channel", { channel })).toBe(
        RESIDENCY_MESSAGE.channel_provider_not_in_register,
      );
    expect(await residencyRefusal(A.owner, "channel")).toBe(
      RESIDENCY_MESSAGE.channel_provider_not_recorded,
    );
  });
});

describe("where AI data goes (ai.policies)", () => {
  it("ai.policies off: every endpoint answers not_found", async () => {
    await expect(assistant.aiDataFlowView({ authData: B.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(record(B.owner, "whatsapp")).rejects.toMatchObject({ code: "not_found" });
    await expect(
      assistant.removeAiChannelProvider({ channel: "whatsapp" }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("the owner sees storage, the approved routes, the four channels and the children rule", async () => {
    const v = await assistant.aiDataFlowView({ authData: A.owner });
    expect(v.region).toMatchObject({ id: "uae", known: true, open: true, servedHere: true });
    expect(v.storage?.country).toBeTruthy();
    expect(v.inference.map((r) => r.provider)).toEqual(["anthropic", "bedrock"]);
    expect(v.channels.map((c) => c.channel)).toEqual(["whatsapp", "telegram", "email", "apple"]);
    expect(v.channels.every((c) => !c.allowed)).toBe(true);
    expect(v.children.guardianConsentRequired).toBe(true);
    expect(v.chat).toEqual({ allowed: true, refusal: null });
    expect(v.canEdit).toBe(true);
  });

  it("a guardian or a coach can neither read it nor record a provider", async () => {
    for (const who of [A.guardian, A.coach]) {
      await expect(assistant.aiDataFlowView({ authData: who })).rejects.toMatchObject({
        code: "permission_denied",
      });
      await expect(record(who, "whatsapp")).rejects.toMatchObject({ code: "permission_denied" });
      await expect(
        assistant.removeAiChannelProvider({ channel: "whatsapp" }, { authData: who }),
      ).rejects.toMatchObject({ code: "permission_denied" });
    }
  });

  it("recording WhatsApp keeps the register's place and is audited with ids only", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const v = await record(A.owner, "whatsapp");
    const wa = v.channels.find((c) => c.channel === "whatsapp");
    expect(wa?.recordedAt).toBeTruthy();
    // Still refused: the place is not confirmed yet (ACA-1088).
    expect(wa).toMatchObject({ allowed: false, refusal: "channel_location_unconfirmed" });
    const ev = audits.mock.calls
      .map((c) => c[0])
      .find((e) => e.action === "assistant.channel_provider_recorded");
    expect(ev).toMatchObject({
      tenantId: A.tenantId,
      target: { type: "ai_settings", id: "whatsapp" },
    });
    expect(JSON.stringify(ev?.changes ?? [])).toContain("unconfirmed");
  });

  it("a provider not on the register can't be recorded; an unknown channel is invalid", async () => {
    for (const channel of ["telegram", "email", "apple"])
      await expect(record(A.owner, channel)).rejects.toMatchObject({
        code: "failed_precondition",
      });
    await expect(record(A.owner, "sms")).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("the same idempotency key replays: one record, one audit", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const key = idem();
    await assistant.recordAiChannelProvider(
      { idempotencyKey: key, channel: "whatsapp" },
      { authData: A.owner },
    );
    await assistant.recordAiChannelProvider(
      { idempotencyKey: key, channel: "whatsapp" },
      { authData: A.owner },
    );
    const recorded = audits.mock.calls.filter(
      (c) => c[0].action === "assistant.channel_provider_recorded",
    );
    expect(recorded).toHaveLength(1);
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(AssistantChannelProviderRow, { channel: "whatsapp" }),
    );
    expect(rows).toHaveLength(1);
  });
});

describe("tenant isolation (security-tenancy-isolation-test)", () => {
  it("B never sees, changes or removes A's record; RLS returns nothing across academies", async () => {
    await record(A.owner, "whatsapp");
    await policies(B, true);
    try {
      const seenByB = await assistant.aiDataFlowView({ authData: B.owner });
      expect(seenByB.channels.find((c) => c.channel === "whatsapp")?.recordedAt).toBeNull();
      // B removing "whatsapp" removes only B's own (none); A's record stays.
      await assistant.removeAiChannelProvider({ channel: "whatsapp" }, { authData: B.owner });
      const seenByA = await assistant.aiDataFlowView({ authData: A.owner });
      expect(seenByA.channels.find((c) => c.channel === "whatsapp")?.recordedAt).toBeTruthy();
      // Under B's tenant, A's rows are invisible (RLS ENABLE + FORCE).
      const rowsAsB = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
        em.find(AssistantChannelProviderRow, {}),
      );
      expect(rowsAsB).toEqual([]);
    } finally {
      await policies(B, null);
    }
  });

  it("an unwrapped query (no tenant set) returns zero rows: RLS fails closed", async () => {
    await record(A.owner, "whatsapp");
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_channel_providers");
    expect(rows[0]?.n).toBe("0");
    const fromB = await withTenant(orm, { tenantID: B.tenantId }, async (em) => ({
      seen: await em.count(AssistantChannelProviderRow, { channel: "whatsapp" }),
      deleted: await em.nativeDelete(AssistantChannelProviderRow, { channel: "whatsapp" }),
    }));
    expect(fromB).toEqual({ seen: 0, deleted: 0 });
  });

  it("the owner's removal stops the channel record and is audited", async () => {
    await record(A.owner, "whatsapp");
    const audits = vi.spyOn(auditRecorded, "publish");
    const v = await assistant.removeAiChannelProvider(
      { channel: "whatsapp" },
      { authData: A.owner },
    );
    expect(v.channels.find((c) => c.channel === "whatsapp")?.recordedAt).toBeNull();
    expect(
      audits.mock.calls.some((c) => c[0].action === "assistant.channel_provider_removed"),
    ).toBe(true);
    // A second removal is a no-op: nothing to audit.
    audits.mockClear();
    await assistant.removeAiChannelProvider({ channel: "whatsapp" }, { authData: A.owner });
    expect(
      audits.mock.calls.some((c) => c[0].action === "assistant.channel_provider_removed"),
    ).toBe(false);
  });
});
