import { describe, expect, it } from "vitest";

import { PERSONAS, parseInventory, parsePilot, sweepFlow, tourRoutes } from "../maestro-tours.mjs";

const inventory = `| Route | Data (read hooks) | Module flag | Writes (mutation hooks) |
| --- | --- | --- | --- |
| \`/\` | MySecurity | — | — |
| \`/academorix-id/[linkId]\` | MyAcademorixIds | globalIds | RevokePersonLink |
| \`/academorix-id\` | MyAcademorixIds | globalIds | — |
| \`/athlete/me\` | Family | — | — |
| \`/coach/roster\` | MyTeams | — | — |
| \`/family/payments\` | — | — | — |
| \`/help\` | — | — | — |
| \`/messages\` | MessageInbox | messages | — |
| \`/staff/inbox\` | — | — | — |
| \`/staff\` | NotificationCounts | — | — |
`;

const flags = `export const MODULE_FLAGS = {
  messages: { label: "Messaging threads", pilot: true },
  globalIds: {
    label: "Global ID links",
    pilot: false,
    note: "off.",
  },
};`;

const coach = PERSONAS.find((p) => p.key === "coach");

describe("parsers", () => {
  it("reads routes with their module, '—' as none", () => {
    expect(parseInventory(inventory)).toContainEqual(["/academorix-id", "globalIds"]);
    expect(parseInventory(inventory)).toContainEqual(["/help", null]);
  });

  it("reads pilot from one-line and multi-line entries", () => {
    expect(parsePilot(flags)).toEqual({ messages: true, globalIds: false });
  });
});

describe("sweepFlow", () => {
  it("deep-links only parameterless routes of production-off modules", () => {
    const yaml = sweepFlow(parseInventory(inventory), parsePilot(flags));
    expect(yaml).toContain("openLink: academorix://academorix-id\n");
    expect(yaml).toContain('id: "comingSoon.module.globalIds"');
    expect(yaml).not.toContain("[linkId]");
    expect(yaml).not.toContain("messages");
  });
});

describe("tourRoutes", () => {
  it("keeps the persona's own and shared routes, drops other personas, entry and off modules", () => {
    expect(tourRoutes(parseInventory(inventory), parsePilot(flags), coach)).toEqual([
      "/coach/roster",
      "/help",
      "/messages",
    ]);
  });
});
