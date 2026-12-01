/**
 * The AI activity view's pure rules (ACA-2745): the classification of every AI audit action, the
 * row allow-list (ids, words and counts; never text), special-category redaction, the filter
 * checks, the SQL built from the same tables, and the CSV export.
 */
import {
  AUDIT_ACTIONS,
  type AuditEvent,
  type AuditValue,
  type FieldChange,
} from "@academorix/audit";
import { describe, expect, it } from "vitest";

import {
  AI_ACTION_PREFIXES,
  AI_ACTIVITY_ACTIONS,
  AI_ACTIVITY_CSV_COLUMNS,
  AI_ACTIVITY_EXCLUDED,
  AI_ACTIVITY_KINDS,
  aiActionsByChannelSource,
  aiActionsOf,
  aiActivityCsv,
  aiActivityItem,
  aiActivitySql,
  csvCell,
  identifierWords,
  isSpecialIdentifier,
  parseAiActivityFilter,
  type AiActivityFilter,
} from "../../../../ai-activity-rules";

const USER = "usr_01JABCDEFGHJKMNPQRSTVWXYZ0";
const OTHER = "usr_01JZZZZZZZZZZZZZZZZZZZZZZ0";
const NONE = { pii: false, special: false };
const SPECIAL = { pii: false, special: true };

function event(over: Partial<AuditEvent> & Pick<AuditEvent, "action">): AuditEvent {
  return {
    id: "aud_01JAAAAAAAAAAAAAAAAAAAAAAA",
    seq: 7,
    tenantId: "ten_01JAAAAAAAAAAAAAAAAAAAAAAA",
    scopePath: "alpha",
    actor: { userId: USER, personId: null, name: "Reem Owner", role: "owner", onBehalfOf: null },
    target: { type: "oauth_grant", id: "ogr_1", label: "Claude" },
    changes: [],
    reason: null,
    requestId: "req_1",
    idempotencyKey: null,
    ipHash: "iphash",
    uaHash: "uahash",
    occurredAt: "2026-11-30T08:00:00.000Z",
    retention: "standard",
    retainUntil: "2027-11-30T08:00:00.000Z",
    contentDigest: "digest",
    prevHash: "prev",
    hash: "hash",
    ...over,
  };
}

const ch = (field: string, after: AuditValue): FieldChange => ({
  field,
  before: undefined,
  after,
  class: "internal",
});

const filter = (over: Partial<AiActivityFilter> = {}): AiActivityFilter => ({
  person: null,
  client: null,
  channel: null,
  kind: null,
  ...over,
});

describe("classification", () => {
  it("places every AI action of the catalogue: shown with a kind, or left out with a reason", () => {
    const ai = Object.keys(AUDIT_ACTIONS).filter((a) =>
      AI_ACTION_PREFIXES.some((p) => a.startsWith(p)),
    );
    const placed = new Set([
      ...Object.keys(AI_ACTIVITY_ACTIONS),
      ...Object.keys(AI_ACTIVITY_EXCLUDED),
    ]);
    expect(ai.filter((a) => !placed.has(a))).toEqual([]);
  });

  it("never both shows and leaves out the same action", () => {
    const shown = new Set(Object.keys(AI_ACTIVITY_ACTIONS));
    expect(Object.keys(AI_ACTIVITY_EXCLUDED).filter((a) => shown.has(a))).toEqual([]);
  });

  it("covers the six kinds the issue names plus the AI controls", () => {
    for (const kind of AI_ACTIVITY_KINDS) expect(aiActionsOf(kind).length, kind).toBeGreaterThan(0);
    expect(aiActionsOf("grant")).toContain("oauth.grant_issued");
    expect(aiActionsOf("revoke")).toEqual(
      expect.arrayContaining([
        "oauth.grant_revoked",
        "assistant.connector_revoked",
        "assistant.channel_unlinked",
      ]),
    );
    expect(aiActionsOf("tool_call")).toContain("assistant.mcp_tool_called");
    expect(aiActionsOf("refusal")).toContain("assistant.mcp_tool_refused");
    expect(aiActionsOf("approval")).toContain("assistant.outside_approval_approved");
    expect(aiActionsOf("channel_link")).toContain("assistant.channel_consent_changed");
    expect(aiActionsOf("channel_link")).toEqual(
      expect.arrayContaining([
        "assistant.channel_linked",
        "assistant.channel_link_moved",
        "assistant.channel_stepped_up",
      ]),
    );
  });

  it("shows a chat link made from the chat as the member's, on that channel, ids only", () => {
    const item = aiActivityItem(
      event({
        action: "assistant.channel_linked",
        actor: {
          userId: null,
          personId: null,
          name: "Assistant chat channel",
          role: "system",
          onBehalfOf: null,
        },
        target: { type: "ai_channel", id: "telegram", label: null },
        changes: [ch("link", "chl_1"), ch("member", OTHER), ch("replaced", false)],
        reason: "Linked after the member signed in and confirmed it from the chat",
      }),
      NONE,
    );
    expect(item).toMatchObject({
      kind: "channel_link",
      channel: "telegram",
      person: { userId: OTHER, name: null },
      by: { kind: "system" },
      subject: { type: "ai_channel", id: "telegram" },
      client: null,
      counts: [],
      redacted: false,
    });
    expect(JSON.stringify(item)).not.toContain("signed in");
  });

  it("leaves the hourly token lines and the export itself out", () => {
    expect(aiActionsOf()).not.toContain("oauth.token_issued");
    expect(aiActionsOf()).not.toContain("oauth.token_refreshed");
    expect(aiActionsOf()).not.toContain("ai_activity.exported");
  });

  it("is not AI activity for an ordinary audit event", () => {
    expect(aiActivityItem(event({ action: "athlete.updated" }), NONE)).toBeNull();
  });
});

describe("one row: ids, words and counts only", () => {
  it("keeps an outside app's tool call to the tool, the kind, the client and the grant", () => {
    const item = aiActivityItem(
      event({
        action: "assistant.mcp_tool_called",
        changes: [ch("tool", "book_session"), ch("kind", "write")],
      }),
      NONE,
    );
    expect(item).toMatchObject({
      kind: "tool_call",
      channel: "mcp",
      tool: "book_session",
      code: "write",
      client: { id: "Claude", name: "Claude" },
      subject: { type: "oauth_grant", id: "ogr_1" },
      person: { userId: USER, name: "Reem Owner" },
      by: { kind: "person", name: "Reem Owner" },
      label: AUDIT_ACTIONS["assistant.mcp_tool_called"].label,
      redacted: false,
    });
  });

  it("never carries a reason, hashes, a request id, a child or a free-text value", () => {
    const e = event({
      action: "assistant.tool_executed",
      target: {
        type: "session_booking",
        id: "bkg_1",
        label: "Book Adam in Saturday",
        athleteId: "ath_1",
      },
      changes: [
        ch("tool", "book_session"),
        ch("channel", "whatsapp"),
        ch("note", "Please book Adam Haddad, he has asthma"),
        ch("outcome", "Booked Adam for Saturday at 10"),
        ch("athletes", 2),
      ],
      reason: "The parent asked for Saturday",
    });
    const item = aiActivityItem(e, NONE);
    const text = JSON.stringify(item);
    for (const leak of [
      "Adam",
      "asthma",
      "Saturday",
      "iphash",
      "uahash",
      "req_1",
      "ath_1",
      "Please",
    ])
      expect(text, leak).not.toContain(leak);
    expect(item).toMatchObject({
      channel: "whatsapp",
      tool: "book_session",
      code: null,
      counts: [{ field: "athletes", value: 2 }],
    });
  });

  it("drops a tool value that is not shaped like a tool name and marks the row redacted", () => {
    const item = aiActivityItem(
      event({
        action: "assistant.mcp_tool_refused",
        changes: [ch("tool", "read notes for John Smith"), ch("reason", "scope_missing")],
      }),
      NONE,
    );
    expect(item).toMatchObject({
      tool: null,
      code: "scope_missing",
      kind: "refusal",
      redacted: true,
    });
  });

  it("hides special-category tools, codes and records without audit.reveal_special", () => {
    const e = event({
      action: "assistant.mcp_tool_refused",
      target: { type: "oauth_grant", id: "ogr_1", label: "Claude" },
      changes: [ch("tool", "getMedicalCard"), ch("reason", "safeguarding_case")],
    });
    expect(aiActivityItem(e, NONE)).toMatchObject({ tool: null, code: null, redacted: true });
    expect(aiActivityItem(e, SPECIAL)).toMatchObject({
      tool: "getMedicalCard",
      code: "safeguarding_case",
      redacted: false,
    });
    const onInjury = event({
      action: "assistant.tool_executed",
      target: { type: "injury", id: "inj_1", label: null },
      changes: [ch("tool", "log_note"), ch("channel", "chat")],
    });
    expect(aiActivityItem(onInjury, NONE)).toMatchObject({ subject: null, redacted: true });
    expect(aiActivityItem(onInjury, SPECIAL)).toMatchObject({
      subject: { type: "injury", id: "inj_1" },
    });
  });

  it("reads the channel from the target for a chat-app channel and from changes for an approval", () => {
    expect(
      aiActivityItem(
        event({
          action: "assistant.channel_consent_changed",
          target: { type: "ai_channel", id: "telegram", label: null },
          changes: [{ field: "consent", before: "off", after: "on", class: "internal" }],
        }),
        NONE,
      ),
    ).toMatchObject({ kind: "channel_link", channel: "telegram", code: "on", client: null });
    expect(
      aiActivityItem(
        event({
          action: "assistant.approval_approved",
          target: { type: "ai_approval", id: "aps_1", label: "cancel_booking" },
          changes: [
            ch("channel", "apple"),
            ch("tool", "cancel_booking"),
            ch("outcome", "approved"),
          ],
        }),
        NONE,
      ),
    ).toMatchObject({ kind: "approval", channel: "apple", code: "approved" });
  });

  it("ignores a channel word it does not know", () => {
    const item = aiActivityItem(
      event({ action: "assistant.tool_executed", changes: [ch("channel", "carrier_pigeon")] }),
      NONE,
    );
    expect(item?.channel).toBeNull();
  });

  it("names the member of a system fact (STOP in a chat app) as the person, by the system", () => {
    const item = aiActivityItem(
      event({
        action: "assistant.channel_stopped",
        actor: {
          userId: null,
          personId: null,
          name: "Assistant chat channel",
          role: "system",
          onBehalfOf: null,
        },
        target: { type: "ai_channel", id: "whatsapp", label: null },
        changes: [ch("member", OTHER), ch("links", 1)],
      }),
      NONE,
    );
    expect(item).toMatchObject({
      kind: "revoke",
      channel: "whatsapp",
      person: { userId: OTHER, name: null },
      by: { kind: "system", name: "Assistant chat channel" },
      counts: [{ field: "links", value: 1 }],
    });
  });

  it("puts an operator's action on the member it was done for", () => {
    const item = aiActivityItem(
      event({
        action: "oauth.grant_revoked",
        actor: {
          userId: "usr_01JOPERATORAAAAAAAAAAAAAA0",
          personId: null,
          name: "Ops Omar",
          role: "support_operator",
          onBehalfOf: { userId: USER, name: "Reem Owner" },
        },
        changes: [
          ch("clientId", "https://claude.ai/oauth/client.json"),
          ch("reason", "revoked_by_person"),
        ],
      }),
      NONE,
    );
    expect(item).toMatchObject({
      kind: "revoke",
      person: { userId: USER, name: "Reem Owner" },
      by: { kind: "operator", name: "Ops Omar" },
      client: { id: "https://claude.ai/oauth/client.json", name: "Claude" },
      code: "revoked_by_person",
    });
  });

  it("keeps a connection's scopes as ids and the person of a leaver's erasure from the target", () => {
    const granted = aiActivityItem(
      event({
        action: "assistant.connector_granted",
        target: { type: "ai_connector_grant", id: "acg_1", label: "Cursor\n\u0007" },
        changes: [
          ch("scopes", ["academy.read", "Bad Scope!", "schedule.read"]),
          ch("kind", "staff"),
        ],
      }),
      NONE,
    );
    expect(granted).toMatchObject({
      kind: "grant",
      scopes: ["academy.read", "schedule.read"],
      client: { id: "Cursor", name: "Cursor" },
    });
    const erased = aiActivityItem(
      event({
        action: "assistant.channels_erased",
        actor: {
          userId: null,
          personId: null,
          name: "Assistant leavers",
          role: "system",
          onBehalfOf: null,
        },
        target: { type: "user", id: OTHER, label: null },
        changes: [ch("links", 2), ch("consents", 3), ch("grants", 1)],
      }),
      NONE,
    );
    expect(erased).toMatchObject({ person: { userId: OTHER }, subject: null, channel: null });
  });

  it("lists the fields a settings change touched, never their values", () => {
    const item = aiActivityItem(
      event({
        action: "assistant.ai_policy_changed",
        target: { type: "ai_settings", id: "policy", label: null },
        changes: [
          { field: "channels.whatsapp", before: false, after: true, class: "internal" },
          { field: "transcriptDays", before: 90, after: 30, class: "internal" },
        ],
      }),
      NONE,
    );
    expect(item).toMatchObject({
      kind: "control",
      fields: ["channels.whatsapp", "transcriptDays"],
    });
  });
});

describe("special words", () => {
  it("splits identifiers into words, so a word that only holds the letters is not special", () => {
    expect(identifierWords("getMedicalCard")).toEqual(["get", "medical", "card"]);
    expect(isSpecialIdentifier("safeguarding.cases.read")).toBe(true);
    expect(isSpecialIdentifier("pickup_people")).toBe(true);
    expect(isSpecialIdentifier("showcase_cards")).toBe(false);
    expect(isSpecialIdentifier("book_session")).toBe(false);
  });
});

describe("filters", () => {
  it("accepts the known words and a member id", () => {
    expect(
      parseAiActivityFilter({ kind: "refusal", channel: "mcp", person: USER, client: "Claude" }),
    ).toEqual({
      ok: true,
      filter: { kind: "refusal", channel: "mcp", person: USER, client: "Claude" },
    });
    expect(parseAiActivityFilter({})).toEqual({ ok: true, filter: filter() });
  });

  it("refuses an unknown kind or channel, a person that is not a member id and a bad client", () => {
    expect(parseAiActivityFilter({ kind: "everything" })).toEqual({
      ok: false,
      problem: "audit_ai_kind_unknown",
    });
    expect(parseAiActivityFilter({ channel: "sms" })).toEqual({
      ok: false,
      problem: "audit_ai_channel_unknown",
    });
    expect(parseAiActivityFilter({ person: "ath_01JAAAAAAAAAAAAAAAAAAAAAAA" })).toEqual({
      ok: false,
      problem: "audit_ai_person_invalid",
    });
    expect(parseAiActivityFilter({ person: "' OR 1=1 --" })).toEqual({
      ok: false,
      problem: "audit_ai_person_invalid",
    });
    expect(parseAiActivityFilter({ client: "x".repeat(201) })).toEqual({
      ok: false,
      problem: "audit_ai_client_invalid",
    });
    expect(parseAiActivityFilter({ client: "a\nb" })).toEqual({
      ok: false,
      problem: "audit_ai_client_invalid",
    });
  });
});

describe("sql", () => {
  const placeholders = (sql: string) => (sql.match(/\?/g) ?? []).length;

  it("keeps every query to AI actions, one placeholder per parameter", () => {
    const q = aiActivitySql("e", filter());
    expect(q.sql).toBe(
      `e.action IN (${aiActionsOf()
        .map(() => "?")
        .join(", ")})`,
    );
    expect(q.params).toEqual(aiActionsOf());
  });

  it("narrows to one kind's actions", () => {
    const q = aiActivitySql("e", filter({ kind: "grant" }));
    expect(q.params).toEqual(aiActionsOf("grant"));
  });

  it("passes every filter value as a parameter, never in the SQL text", () => {
    const f = filter({ person: USER, client: "Claude", channel: "whatsapp", kind: "approval" });
    const q = aiActivitySql("e", f);
    expect(placeholders(q.sql)).toBe(q.params.length);
    expect(q.sql).not.toContain(USER);
    expect(q.sql).not.toContain("Claude");
    expect(q.sql).not.toContain("whatsapp");
    expect(q.params).toContain(JSON.stringify([{ field: "member", after: USER }]));
    expect(q.params).toContain(JSON.stringify([{ field: "channel", after: "whatsapp" }]));
    expect(q.params).toContain(JSON.stringify([{ field: "clientId", after: "Claude" }]));
  });

  it("includes the outside-assistant actions only for the mcp channel", () => {
    const mcp = aiActionsByChannelSource("mcp");
    const forMcp = aiActivitySql("e", filter({ channel: "mcp" }));
    const forEmail = aiActivitySql("e", filter({ channel: "email" }));
    const tail = (q: { params: unknown[] }) => q.params.slice(aiActionsOf().length);
    expect(tail(forMcp)).toEqual(expect.arrayContaining(mcp));
    expect(tail(forEmail).filter((p) => mcp.some((a) => a === p))).toEqual([]);
    expect(placeholders(forMcp.sql)).toBe(forMcp.params.length);
    expect(placeholders(forEmail.sql)).toBe(forEmail.params.length);
  });
});

describe("csv", () => {
  it("writes a header and one quoted line per row", () => {
    const item = aiActivityItem(
      event({
        action: "assistant.mcp_tool_called",
        changes: [ch("tool", "list_sessions"), ch("kind", "read")],
      }),
      NONE,
    );
    const csv = aiActivityCsv(item ? [item] : []);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(AI_ACTIVITY_CSV_COLUMNS.map((c) => `"${c}"`).join(","));
    expect(lines[1]).toContain('"list_sessions"');
    expect(lines[1]).toContain('"mcp"');
  });

  it("neutralises a cell a spreadsheet would run as a formula and doubles quotes", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe(`"'+1"`);
    expect(csvCell("@cmd")).toBe(`"'@cmd"`);
    expect(csvCell(null)).toBe('""');
    expect(csvCell(3)).toBe('"3"');
  });
});
