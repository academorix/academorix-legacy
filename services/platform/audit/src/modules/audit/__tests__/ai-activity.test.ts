/**
 * The AI activity view end to end (ACA-2745): who may read it, the flag, the kinds and filters,
 * ids and counts only, special-category redaction, the member's own activity, the audited CSV
 * export, scopes and tenant isolation. Encore suite (ci-box runs it; not on box 1).
 */
import type { AuditFieldChangeV1, AuditRecordedV1 } from "../../../infra/topics";
import { newPublicId } from "@academorix/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../service-kit/testing";
import { aiActivityDeps } from "../../../../ai-activity";
import { appendAuditEvent } from "../services/chain.service";
import { auditRecorded } from "../../../infra/topics";

const A = { tenantId: newPublicId("tenant"), root: "alpha" };
const B = { tenantId: newPublicId("tenant"), root: "beta" };
const coachId = newPublicId("user");
const otherId = newPublicId("user");
const ownerA = authAs({
  tenantID: A.tenantId,
  grants: [grant("owner", A.root)],
  name: "Reem Owner",
});
const ownerB = authAs({ tenantID: B.tenantId, grants: [grant("owner", B.root)] });
const coachA = authAs({
  tenantID: A.tenantId,
  userID: coachId,
  grants: [grant("coach", `${A.root}.north`)],
  name: "Coach Karim",
});
const dslA = authAs({
  tenantID: A.tenantId,
  grants: [grant("owner", A.root), grant("dsl", A.root)],
});
const southAdmin = authAs({ tenantID: A.tenantId, grants: [grant("admin", `${A.root}.south`)] });

const ch = (field: string, after: AuditFieldChangeV1["after"]): AuditFieldChangeV1 => ({
  field,
  after,
  class: "internal",
});

function msg(
  tenantId: string,
  scopePath: string,
  over: Partial<AuditRecordedV1> & Pick<AuditRecordedV1, "action">,
): AuditRecordedV1 {
  return {
    version: 1,
    dedupeKey: newPublicId("event"),
    tenantId,
    scopePath,
    actor: {
      userId: coachId,
      personId: null,
      name: "Coach Karim",
      role: "coach",
      onBehalfOf: null,
    },
    target: {
      type: "oauth_grant",
      id: "ogr_1",
      label: "Claude",
      athleteId: null,
      eventId: null,
      parent: null,
    },
    changes: [],
    reason: null,
    requestId: newPublicId("event"),
    idempotencyKey: null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
    ...over,
  };
}

const flagOn = aiActivityDeps.flagOn;

describe("AI activity view", () => {
  beforeAll(async () => {
    aiActivityDeps.flagOn = async () => true;
    const north = `${A.root}.north`;
    // The coach connects Claude, uses a tool, is refused a special one, and approves in WhatsApp.
    await appendAuditEvent(
      msg(A.tenantId, north, {
        action: "oauth.grant_issued",
        changes: [
          ch("clientId", "https://claude.ai/oauth/client.json"),
          ch("scopes", ["academy.read"]),
        ],
      }),
    );
    await appendAuditEvent(
      msg(A.tenantId, north, {
        action: "assistant.mcp_tool_called",
        changes: [ch("tool", "list_sessions"), ch("kind", "read")],
      }),
    );
    await appendAuditEvent(
      msg(A.tenantId, north, {
        action: "assistant.mcp_tool_refused",
        changes: [ch("tool", "medical_card_read"), ch("reason", "scope_missing")],
      }),
    );
    await appendAuditEvent(
      msg(A.tenantId, north, {
        action: "assistant.tool_executed",
        target: {
          type: "session_booking",
          id: "bkg_1",
          label: "Book Adam Haddad on Saturday",
          athleteId: "ath_child",
          eventId: null,
          parent: null,
        },
        changes: [
          ch("tool", "book_session"),
          ch("channel", "whatsapp"),
          ch("note", "Adam has asthma"),
        ],
        reason: "The parent asked for Saturday",
      }),
    );
    // A STOP typed in Telegram, recorded by the system, names another member.
    await appendAuditEvent(
      msg(A.tenantId, A.root, {
        action: "assistant.channel_stopped",
        actor: {
          userId: null,
          personId: null,
          name: "Assistant chat channel",
          role: "system",
          onBehalfOf: null,
        },
        target: {
          type: "ai_channel",
          id: "telegram",
          label: null,
          athleteId: null,
          eventId: null,
          parent: null,
        },
        changes: [ch("member", otherId), ch("links", 1)],
      }),
    );
    // An admin in the south branch changes nothing AI; an AI fact sits in south too.
    await appendAuditEvent(
      msg(A.tenantId, `${A.root}.south`, {
        action: "assistant.connector_revoked",
        actor: {
          userId: otherId,
          personId: null,
          name: "Sara Admin",
          role: "admin",
          onBehalfOf: null,
        },
        target: {
          type: "ai_connector_grant",
          id: "acg_9",
          label: "Cursor",
          athleteId: null,
          eventId: null,
          parent: null,
        },
        changes: [ch("revokedAt", new Date().toISOString())],
      }),
    );
    // Not AI activity.
    await appendAuditEvent(msg(A.tenantId, north, { action: "athlete.updated" }));
    // Tenant B's own AI fact.
    await appendAuditEvent(
      msg(B.tenantId, `${B.root}.x`, {
        action: "assistant.mcp_tool_called",
        changes: [ch("tool", "list_sessions")],
      }),
    );
  });
  afterAll(() => {
    aiActivityDeps.flagOn = flagOn;
  });

  it("needs audit.view: a coach is refused the view and the export", async () => {
    await expect(audit.aiActivity({}, { authData: coachA })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(
      audit.exportAiActivity({ idempotencyKey: idem() }, { authData: coachA }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("shows nothing while ai.policies is off, and refuses the export", async () => {
    aiActivityDeps.flagOn = async () => false;
    try {
      expect(await audit.aiActivity({}, { authData: ownerA })).toMatchObject({
        enabled: false,
        items: [],
      });
      expect(await audit.myAiActivity({}, { authData: coachA })).toMatchObject({
        enabled: false,
        items: [],
      });
      await expect(
        audit.exportAiActivity({ idempotencyKey: idem() }, { authData: ownerA }),
      ).rejects.toMatchObject({ code: "failed_precondition" });
    } finally {
      aiActivityDeps.flagOn = async () => true;
    }
  });

  it("lists every AI kind by person, client and channel, and nothing that isn't AI", async () => {
    const page = await audit.aiActivity({}, { authData: ownerA });
    expect(page.enabled).toBe(true);
    expect(page.items.map((i) => i.action).sort()).toEqual(
      [
        "assistant.channel_stopped",
        "assistant.connector_revoked",
        "assistant.mcp_tool_called",
        "assistant.mcp_tool_refused",
        "assistant.tool_executed",
        "oauth.grant_issued",
      ].sort(),
    );
    const grantRow = page.items.find((i) => i.action === "oauth.grant_issued");
    expect(grantRow).toMatchObject({
      kind: "grant",
      channel: "mcp",
      client: { id: "https://claude.ai/oauth/client.json", name: "Claude" },
      person: { userId: coachId, name: "Coach Karim" },
      scopes: ["academy.read"],
    });
    // The system's STOP names the member it was about, with their name from their own events.
    expect(page.items.find((i) => i.action === "assistant.channel_stopped")).toMatchObject({
      kind: "revoke",
      channel: "telegram",
      person: { userId: otherId, name: "Sara Admin" },
      by: { kind: "system" },
    });
    expect(page.people.map((p) => p.userId).sort()).toEqual([coachId, otherId].sort());
    expect(page.clients.map((c) => c.name).sort()).toEqual(["Claude", "Cursor"]);
  });

  it("filters by kind, channel, person and client", async () => {
    const refusals = await audit.aiActivity({ kind: "refusal" }, { authData: ownerA });
    expect(refusals.items.map((i) => i.action)).toEqual(["assistant.mcp_tool_refused"]);
    const whatsapp = await audit.aiActivity({ channel: "whatsapp" }, { authData: ownerA });
    expect(whatsapp.items.map((i) => i.action)).toEqual(["assistant.tool_executed"]);
    const telegram = await audit.aiActivity({ channel: "telegram" }, { authData: ownerA });
    expect(telegram.items.map((i) => i.action)).toEqual(["assistant.channel_stopped"]);
    const other = await audit.aiActivity({ person: otherId }, { authData: ownerA });
    expect(other.items.map((i) => i.action).sort()).toEqual(
      ["assistant.channel_stopped", "assistant.connector_revoked"].sort(),
    );
    const cursor = await audit.aiActivity({ client: "Cursor" }, { authData: ownerA });
    expect(cursor.items.map((i) => i.action)).toEqual(["assistant.connector_revoked"]);
    const byClientId = await audit.aiActivity(
      { client: "https://claude.ai/oauth/client.json" },
      { authData: ownerA },
    );
    expect(byClientId.items.map((i) => i.action)).toEqual(["oauth.grant_issued"]);
  });

  it("refuses a filter it doesn't know", async () => {
    await expect(audit.aiActivity({ kind: "all" }, { authData: ownerA })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(audit.aiActivity({ channel: "sms" }, { authData: ownerA })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(
      audit.aiActivity({ person: "' OR 1=1 --" }, { authData: ownerA }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(audit.aiActivity({ cursor: "nope" }, { authData: ownerA })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("carries ids and counts only: no message text, reason, child or label", async () => {
    const page = await audit.aiActivity({}, { authData: ownerA });
    const text = JSON.stringify(page);
    for (const leak of ["Adam", "asthma", "Saturday", "ath_child", "The parent"])
      expect(text, leak).not.toContain(leak);
  });

  it("hides a special-category tool without audit.reveal_special, and shows it with it", async () => {
    const owner = await audit.aiActivity({ kind: "refusal" }, { authData: ownerA });
    expect(owner.canRevealSpecial).toBe(false);
    expect(owner.items[0]).toMatchObject({ tool: null, code: "scope_missing", redacted: true });
    const dsl = await audit.aiActivity({ kind: "refusal" }, { authData: dslA });
    expect(dsl.canRevealSpecial).toBe(true);
    expect(dsl.items[0]).toMatchObject({ tool: "medical_card_read", redacted: false });
  });

  it("keeps pages to at most 50 rows and pages with the cursor", async () => {
    const first = await audit.aiActivity({ limit: 2 }, { authData: ownerA });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await audit.aiActivity(
      { limit: 2, cursor: first.nextCursor ?? undefined },
      { authData: ownerA },
    );
    expect(second.items.map((i) => i.id)).not.toContain(first.items[0]?.id);
    const big = await audit.aiActivity({ limit: 500 }, { authData: ownerA });
    expect(big.items.length).toBeLessThanOrEqual(50);
  });

  it("a branch admin sees only the AI activity under their branch", async () => {
    const page = await audit.aiActivity({}, { authData: southAdmin });
    expect(page.items.map((i) => i.action)).toEqual(["assistant.connector_revoked"]);
  });

  it("tenant B sees only its own AI activity", async () => {
    const page = await audit.aiActivity({}, { authData: ownerB });
    expect(page.items).toHaveLength(1);
    expect(page.people.map((p) => p.userId)).not.toContain(otherId);
    expect(JSON.stringify(page)).not.toContain("Cursor");
  });

  describe("the member's own activity (Connected apps)", () => {
    it("shows the caller's own rows only, with their own name", async () => {
      const mine = await audit.myAiActivity({}, { authData: coachA });
      expect(mine.enabled).toBe(true);
      expect(mine.items.map((i) => i.action).sort()).toEqual(
        [
          "assistant.mcp_tool_called",
          "assistant.mcp_tool_refused",
          "assistant.tool_executed",
          "oauth.grant_issued",
        ].sort(),
      );
      expect(mine.items.every((i) => i.person.userId === coachId)).toBe(true);
      expect(JSON.stringify(mine)).not.toContain("Sara Admin");
    });

    it("includes a system fact about the member (STOP in a chat app)", async () => {
      const other = authAs({
        tenantID: A.tenantId,
        userID: otherId,
        grants: [grant("coach", A.root)],
      });
      const mine = await audit.myAiActivity({ kind: "revoke" }, { authData: other });
      expect(mine.items.map((i) => i.action).sort()).toEqual(
        ["assistant.channel_stopped", "assistant.connector_revoked"].sort(),
      );
    });

    it("never reads another academy's rows for the same person", async () => {
      const inB = authAs({
        tenantID: B.tenantId,
        userID: coachId,
        grants: [grant("coach", B.root)],
      });
      const mine = await audit.myAiActivity({}, { authData: inB });
      expect(mine.items.every((i) => i.person.userId === coachId)).toBe(true);
      expect(mine.items.map((i) => i.action)).toEqual(["assistant.mcp_tool_called"]);
    });
  });

  describe("export", () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    beforeEach(() => {
      spy.mockResolvedValue("msg");
    });
    afterEach(() => spy.mockReset());
    afterAll(() => spy.mockRestore());

    it("returns the rows as CSV and audits the export with counts and filter words only", async () => {
      const key = idem();
      const out = await audit.exportAiActivity(
        { idempotencyKey: key, channel: "mcp", person: coachId },
        { authData: ownerA },
      );
      expect(out).toMatchObject({ contentType: "text/csv", rows: 3, truncated: false });
      expect(out.filename).toMatch(/^ai-activity-\d{4}-\d{2}-\d{2}\.csv$/);
      expect(out.csv.split("\r\n")[0]).toContain('"occurredAt"');
      expect(out.csv).not.toContain("asthma");
      const exported = spy.mock.calls
        .map((c) => c[0])
        .filter((m) => m.action === "ai_activity.exported");
      expect(exported).toHaveLength(1);
      expect(exported[0]).toMatchObject({
        tenantId: A.tenantId,
        dedupeKey: `ai-activity-export:${ownerA.userID}:${key}`,
        target: { type: "report", id: "ai_activity" },
      });
      const changes = Object.fromEntries(
        (exported[0]?.changes ?? []).map((c) => [c.field, c.after]),
      );
      expect(changes).toEqual({ rows: 3, truncated: false, channel: "mcp", person: coachId });
      expect(JSON.stringify(exported[0])).not.toContain("Claude");
    });

    it("records one fact per Idempotency-Key (the audit chain dedupes the replay)", async () => {
      const key = idem();
      await audit.exportAiActivity({ idempotencyKey: key }, { authData: ownerA });
      await audit.exportAiActivity({ idempotencyKey: key }, { authData: ownerA });
      const keys = spy.mock.calls
        .map((c) => c[0])
        .filter((m) => m.action === "ai_activity.exported")
        .map((m) => m.dedupeKey);
      expect(new Set(keys).size).toBe(1);
    });

    it("redacts the export like the view", async () => {
      const out = await audit.exportAiActivity(
        { idempotencyKey: idem(), kind: "refusal" },
        { authData: ownerA },
      );
      expect(out.csv).not.toContain("medical_card_read");
    });
  });
});
