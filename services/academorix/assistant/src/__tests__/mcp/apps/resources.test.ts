import { createHash } from "node:crypto";

import {
  MCP_APP_MIME_TYPE,
  MCP_CARD_KINDS,
  MCP_CARD_RESULT_META,
  MCP_CARD_URI,
  recordIdsIn,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { McpToolListing } from "../../../modules/ai_consent/functions/mcp/catalogue";
import { toolText, type ToolResult } from "../../../modules/ai_consent/functions/mcp/protocol";
import { MCP_APP_BUNDLES } from "../../../modules/ai_consent/functions/mcp/apps/generated/bundles";
import {
  CARD_RESOURCE_META,
  cardHtml,
  cardResources,
  readCardResource,
  RESOURCE_NOT_FOUND,
  withCard,
  withCardModel,
} from "../../../modules/ai_consent/functions/mcp/apps/resources";

/*
 * ACA-2727 done-when: single-file bundles built from the Stackra parts (KPIs, table, chart,
 * approval preview); a strict content-security policy; no record ids beyond handles and no data
 * the tool itself doesn't return. Pure: no Encore needed.
 */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const listingOf = (name: string): McpToolListing => ({
  name,
  title: name,
  description: "",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
});

const cspOf = (html: string): string =>
  /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? "";

const hashOf = (s: string) => `'sha256-${createHash("sha256").update(s, "utf8").digest("base64")}'`;

describe("the four cards as resources", () => {
  it("lists one ui:// resource per card with the MCP Apps type and a frame policy naming no domain", () => {
    const list = cardResources();
    expect(list.map((r) => r.uri)).toEqual(MCP_CARD_KINDS.map((k) => MCP_CARD_URI[k]));
    for (const r of list) {
      expect(r.mimeType).toBe(MCP_APP_MIME_TYPE);
      expect(r._meta).toEqual(CARD_RESOURCE_META);
    }
    expect(CARD_RESOURCE_META.ui.csp).toEqual({
      connectDomains: [],
      resourceDomains: [],
      frameDomains: [],
      baseUriDomains: [],
    });
    expect(CARD_RESOURCE_META.ui.permissions).toEqual({});
  });

  it("reads each card as one HTML file whose digest matches the generated bundle", () => {
    for (const k of MCP_CARD_KINDS) {
      const read = readCardResource(MCP_CARD_URI[k]);
      expect(read.contents).toHaveLength(1);
      const c = read.contents[0];
      expect(c?.mimeType).toBe(MCP_APP_MIME_TYPE);
      expect(c?.uri).toBe(MCP_CARD_URI[k]);
      const html = c?.text ?? "";
      expect(html.startsWith("<!doctype html>")).toBe(true);
      expect(createHash("sha256").update(html, "utf8").digest("hex")).toBe(
        MCP_APP_BUNDLES[k].sha256,
      );
      expect(Buffer.byteLength(html, "utf8")).toBe(MCP_APP_BUNDLES[k].bytes);
    }
  });

  it("a URI that isn't one of the four is 'Resource not found'", () => {
    for (const uri of ["ui://academorix/other", "https://evil.example/card.html", 42, undefined]) {
      expect(() => readCardResource(uri)).toThrow(
        expect.objectContaining({ code: RESOURCE_NOT_FOUND }),
      );
    }
  });

  it("never serves a damaged bundle", () => {
    const damaged = {
      ...MCP_APP_BUNDLES,
      kpis: { ...MCP_APP_BUNDLES.kpis, sha256: "0".repeat(64) },
    };
    expect(() => cardHtml("kpis", damaged)).toThrow(
      expect.objectContaining({ code: RESOURCE_NOT_FOUND }),
    );
  });
});

describe("the strict content-security policy of every bundle", () => {
  it.each(MCP_CARD_KINDS)(
    "%s: only its own inline script and style, by hash; nothing from outside",
    (k) => {
      const html = cardHtml(k);
      const csp = cspOf(html);
      const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
      const style = /<style>([\s\S]*)<\/style>/.exec(html)?.[1] ?? "";
      expect(csp).toBe(
        [
          "default-src 'none'",
          `script-src ${hashOf(script)}`,
          `style-src ${hashOf(style)}`,
          "img-src data:",
          "font-src data:",
          "connect-src 'none'",
          "form-action 'none'",
          "base-uri 'none'",
          "object-src 'none'",
        ].join("; "),
      );
      expect(csp).not.toMatch(/unsafe-|https?:|\*/);
      // The markup around the two inline blocks: one script, one style, nothing that loads.
      const markup = html
        .replace(/<script>[\s\S]*<\/script>/, "<script></script>")
        .replace(/<style>[\s\S]*<\/style>/, "<style></style>");
      expect(markup.match(/<script\b/g)).toHaveLength(1);
      expect(markup.match(/<style\b/g)).toHaveLength(1);
      expect(markup).not.toMatch(/\b(?:src|href)=/i);
      expect(style).not.toMatch(/url\((?!["']?data:)/);
      expect(style).not.toMatch(/@import/);
    },
  );

  it.each(MCP_CARD_KINDS)("%s: holds no data and no approve control", (k) => {
    const markup = cardHtml(k).replace(/<script>[\s\S]*<\/script>/, "");
    expect(recordIdsIn(markup)).toEqual([]);
    expect(markup).not.toMatch(/\bh_[A-Za-z0-9_-]{16}\b/);
    expect(markup).toContain('<div id="root"></div>');
    expect(cardHtml(k)).not.toMatch(/confirmationToken/);
  });
});

describe("tools name their card", () => {
  it("an opted-in read names its card, visible to the model only (the card calls no tool)", () => {
    expect(withCard(listingOf("academy_trends"), "read")._meta).toEqual({
      ui: { resourceUri: "ui://academorix/kpis", visibility: ["model"] },
      "ui/resourceUri": "ui://academorix/kpis",
    });
    expect(withCard(listingOf("overdue_invoices"), "read")._meta?.ui.resourceUri).toBe(
      "ui://academorix/table",
    );
    expect(withCard(listingOf("venue_occupancy"), "read")._meta?.ui.resourceUri).toBe(
      "ui://academorix/chart",
    );
  });

  it("every write names the approval preview", () => {
    for (const name of ["book_session", "cancel_booking", "send_payment_reminder"])
      expect(withCard(listingOf(name), "write")._meta?.ui.resourceUri).toBe(
        "ui://academorix/approval",
      );
  });

  it("a tool that didn't opt in is listed as it was", () => {
    const l = listingOf("session_details");
    expect(withCard(l, "read")).toEqual(l);
  });
});

describe("a result carries its card model, and only what the tool returned", () => {
  const OVERDUE = {
    count: 1,
    totalDue: "AED 700.00",
    invoices: [
      {
        handle: "h_AbCdEfGhIjKlMnOp",
        number: "INV-0042",
        payer: "Huda",
        athlete: "Maya",
        team: "U10 Falcons",
        amountDue: "AED 700.00",
        daysOverdue: 40,
        remindedOn: null,
      },
    ],
  };

  it("puts the card model in _meta and leaves the content and structured content alone", () => {
    const r = toolText(JSON.stringify(OVERDUE), OVERDUE);
    const out = withCardModel("overdue_invoices", "read", r);
    expect(out.content).toEqual(r.content);
    expect(out.structuredContent).toEqual(OVERDUE);
    const card = out._meta?.[MCP_CARD_RESULT_META];
    expect(isRecord(card) && card.kind).toBe("table");
    expect(JSON.stringify(card)).not.toContain("h_AbCdEfGhIjKlMnOp");
  });

  it("a waiting write's card is the server's preview, never the token", () => {
    const r: ToolResult = toolText(
      'Send 1 payment reminder\nINV-0042 · Huda\n\nApprove it in Academorix. confirmationToken "tok" works once, for 15 minutes.',
      {
        preview: { title: "Send 1 payment reminder" },
        confirmationToken: "tok",
        needsConfirmation: true,
      },
    );
    const card = withCardModel("send_payment_reminder", "write", r)._meta?.[MCP_CARD_RESULT_META];
    expect(card).toEqual({
      kind: "approval",
      state: "waiting",
      title: "Send 1 payment reminder",
      lines: ["INV-0042 · Huda"],
    });
  });

  it("a finished write's card names no record (the booking id stays out)", () => {
    const r = toolText("Booked (sbk_7Hq2LmZ).", {
      id: "sbk_7Hq2LmZ",
      status: "booked",
      cancelledAt: null,
    });
    const card = withCardModel("book_session", "write", r)._meta?.[MCP_CARD_RESULT_META];
    expect(card).toEqual({ kind: "approval", state: "done", title: null, lines: [] });
  });

  it("an error, or a tool without a card, gets no card model", () => {
    const err: ToolResult = { content: [{ type: "text", text: "No." }], isError: true };
    expect(withCardModel("overdue_invoices", "read", err)).toEqual(err);
    const plain = toolText("{}", { title: "x" });
    expect(withCardModel("session_details", "read", plain)).toEqual(plain);
  });
});
