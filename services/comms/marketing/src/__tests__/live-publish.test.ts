import { beforeAll, describe, expect, it, vi } from "vitest";
import { marketing, people } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { emptyAudience, type MarketingContent } from "@academorix/domain";
import { recordChanged } from "../../../../platform/live/src/infra/topics";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../academy/people/src/__tests__/testing";

/*
 * Live publish tests for marketing: each write publishes a record-changed v1 notice
 * (ids only) so console tables refresh live. Tests use vi.spyOn on recordChanged.publish
 * to verify the call.
 */

const content: MarketingContent = {
  default: {
    en: {
      subject: "Open day, {{first_name}}",
      title: "Open day",
      body: "Join us at {{academy_name}} on Saturday.",
    },
    ar: {
      subject: "يوم مفتوح",
      title: "يوم مفتوح",
      body: "انضموا إلينا في {{academy_name}} يوم السبت.",
    },
  },
};

const welcome: MarketingContent = {
  default: {
    en: { subject: "Welcome", title: "Welcome", body: "Welcome to {{academy_name}}." },
    ar: { subject: "أهلاً بكم", title: "أهلاً بكم", body: "أهلاً بكم في {{academy_name}}." },
  },
};

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("mkt-live");
  // scheduleCampaign needs at least one opted-in recipient.
  const kid = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  const guardian = kid.guardians[0]!.userId;
  await W.claim(guardian);
  const s = await marketing.marketingSettings({ authData: W.owner });
  await marketing.recordMarketingConsent(
    {
      idempotencyKey: idem(),
      userId: guardian,
      channels: ["in_app"],
      value: "opt_in",
      source: "console_staff",
      textVersion: s.consentTextVersion,
      evidence: "Paper form",
    },
    { authData: W.owner },
  );
});

describe("live publish: campaign", () => {
  it("publishes campaign create after createCampaign", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Test campaign",
        kind: "bulk",
        audience: emptyAudience(),
        channels: ["in_app"],
        content,
      },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "campaign",
        id: c.id,
        op: "create",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Mona");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Olivia");
    spy.mockRestore();
  });

  it("publishes campaign update after updateCampaign", async () => {
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Update test",
        kind: "bulk",
        audience: emptyAudience(),
        channels: ["in_app"],
        content,
      },
      { authData: W.owner },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await marketing.updateCampaign(
      {
        idempotencyKey: idem(),
        campaignId: c.id,
        version: c.version,
        name: "Updated name",
      },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "campaign",
        id: c.id,
        op: "update",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Mona");
    spy.mockRestore();
  });

  it("publishes campaign update after scheduleCampaign", async () => {
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Schedule test",
        kind: "bulk",
        audience: emptyAudience(),
        channels: ["in_app"],
        content,
      },
      { authData: W.owner },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const tomorrow = new Date(Date.now() + 86_400_000);
    tomorrow.setUTCHours(10, 0, 0, 0);
    await marketing.scheduleCampaign(
      {
        idempotencyKey: idem(),
        campaignId: c.id,
        version: c.version,
        schedule: { kind: "at", at: tomorrow.toISOString() },
      },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "campaign",
        id: c.id,
        op: "update",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    spy.mockRestore();
  });

  it("publishes campaign archive after cancelCampaign", async () => {
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Cancel test",
        kind: "bulk",
        audience: emptyAudience(),
        channels: ["in_app"],
        content,
      },
      { authData: W.owner },
    );
    const tomorrow = new Date(Date.now() + 86_400_000);
    tomorrow.setUTCHours(10, 0, 0, 0);
    const s = await marketing.scheduleCampaign(
      {
        idempotencyKey: idem(),
        campaignId: c.id,
        version: c.version,
        schedule: { kind: "at", at: tomorrow.toISOString() },
      },
      { authData: W.owner },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await marketing.cancelCampaign(
      { idempotencyKey: idem(), campaignId: c.id, version: s.version },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "campaign",
        id: c.id,
        op: "archive",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    spy.mockRestore();
  });

  it("publishes nothing when permission denied", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const before = spy.mock.calls.length;
    const result = await marketing
      .createCampaign(
        {
          idempotencyKey: idem(),
          name: "No permission",
          kind: "bulk",
          audience: emptyAudience(),
          channels: ["in_app"],
          content,
        },
        { authData: W.coach },
      )
      .catch(() => "denied");
    expect(result).toBe("denied");
    expect(spy.mock.calls.length).toBe(before);
    spy.mockRestore();
  });
});

describe("live publish: audience", () => {
  it("publishes audience create after createAudience", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const a = await marketing.createAudience(
      {
        idempotencyKey: idem(),
        name: "Test audience",
        filters: emptyAudience(),
      },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "audience",
        id: a.id,
        op: "create",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Mona");
    spy.mockRestore();
  });

  it("publishes audience update after updateAudience", async () => {
    const a = await marketing.createAudience(
      {
        idempotencyKey: idem(),
        name: "Update test",
        filters: emptyAudience(),
      },
      { authData: W.owner },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await marketing.updateAudience(
      { idempotencyKey: idem(), audienceId: a.id, name: "Updated name" },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "audience",
        id: a.id,
        op: "update",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    spy.mockRestore();
  });
});

describe("live publish: marketing_template", () => {
  it("publishes marketing_template create after createMarketingTemplate", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const t = await marketing.createMarketingTemplate(
      {
        idempotencyKey: idem(),
        name: "Test template",
        channels: ["email"],
        content,
      },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "marketing_template",
        id: t.id,
        op: "create",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Mona");
    spy.mockRestore();
  });

  it("publishes marketing_template update after updateMarketingTemplate", async () => {
    const t = await marketing.createMarketingTemplate(
      {
        idempotencyKey: idem(),
        name: "Update test",
        channels: ["email"],
        content,
      },
      { authData: W.owner },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await marketing.updateMarketingTemplate(
      {
        idempotencyKey: idem(),
        templateId: t.id,
        name: "Updated name",
        channels: ["email", "in_app"],
        content,
      },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "marketing_template",
        id: t.id,
        op: "update",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    spy.mockRestore();
  });
});

describe("live publish: automation", () => {
  it("publishes automation create after createAutomation", async () => {
    const aud = await marketing.createAudience(
      {
        idempotencyKey: idem(),
        name: "Automation audience",
        filters: emptyAudience(),
      },
      { authData: W.owner },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const auto = await marketing.createAutomation(
      {
        idempotencyKey: idem(),
        name: "Test automation",
        audienceId: aud.id,
        channels: ["in_app"],
        content: welcome,
        delayDays: 1,
      },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "automation",
        id: auto.id,
        op: "create",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Mona");
    spy.mockRestore();
  });

  it("publishes automation update after updateAutomation", async () => {
    const aud = await marketing.createAudience(
      {
        idempotencyKey: idem(),
        name: "Update audience",
        filters: emptyAudience(),
      },
      { authData: W.owner },
    );
    const auto = await marketing.createAutomation(
      {
        idempotencyKey: idem(),
        name: "Update test",
        audienceId: aud.id,
        channels: ["in_app"],
        content: welcome,
        delayDays: 1,
      },
      { authData: W.owner },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await marketing.updateAutomation(
      { idempotencyKey: idem(), automationId: auto.id, delayDays: 2 },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "automation",
        id: auto.id,
        op: "update",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    spy.mockRestore();
  });

  it("publishes automation update after setAutomationStatus", async () => {
    const aud = await marketing.createAudience(
      {
        idempotencyKey: idem(),
        name: "Status audience",
        filters: emptyAudience(),
      },
      { authData: W.owner },
    );
    const auto = await marketing.createAutomation(
      {
        idempotencyKey: idem(),
        name: "Status test",
        audienceId: aud.id,
        channels: ["in_app"],
        content: welcome,
        delayDays: 1,
      },
      { authData: W.owner },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await marketing.setAutomationStatus(
      { idempotencyKey: idem(), automationId: auto.id, status: "active" },
      { authData: W.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "automation",
        id: auto.id,
        op: "update",
      }),
    );
    expect(call.scopePath).toContain(W.rootPath);
    spy.mockRestore();
  });
});
