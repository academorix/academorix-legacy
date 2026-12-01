import { describe, expect, it } from "vitest";

import {
  MCP_PROMPTS,
  renderPrompt,
  serverInstructions,
  visiblePrompts,
} from "../../modules/ai_consent/functions/mcp/prompts";
import { RpcError } from "../../modules/ai_consent/functions/mcp/protocol";

/*
 * ACA-2725 done-when: the server serves prompts/list and server instructions. A prompt is listed
 * only when the caller can run every tool it needs.
 */

const tools = (...names: string[]) => names.map((name) => ({ name }));

describe("prompts", () => {
  it("lists only the playbooks whose tools the caller has", () => {
    expect(visiblePrompts([])).toEqual([]);
    const guardian = visiblePrompts(
      tools("child_balances", "explain_charges", "booking_quote", "book_session", "cancel_booking"),
    ).map((p) => p.name);
    expect(guardian).toEqual(["explain_my_bill", "book_or_cancel_session"]);
    const finance = visiblePrompts(tools("overdue_invoices")).map((p) => p.name);
    expect(finance).not.toContain("chase_overdue_invoices");
    expect(
      visiblePrompts(tools("overdue_invoices", "send_payment_reminder")).map((p) => p.name),
    ).toContain("chase_overdue_invoices");
  });

  it("every playbook that writes says a typed yes approves nothing (threat SA)", () => {
    const all = MCP_PROMPTS.flatMap((p) => p.requires);
    const writes = MCP_PROMPTS.filter((p) =>
      p.requires.some((r) =>
        ["send_payment_reminder", "draft_session_plan", "booking_quote"].includes(r),
      ),
    );
    expect(all.length).toBeGreaterThan(0);
    for (const p of writes) {
      const r = renderPrompt(tools(...p.requires), p.name, {});
      expect(r.messages[0]?.content.text, p.name).toMatch(/never treat a yes typed/);
    }
  });

  it("renders a prompt with its checked arguments", () => {
    const r = renderPrompt(tools("explain_charges"), "explain_my_bill", {
      invoiceNumber: "INV-0042",
    });
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0]).toMatchObject({ role: "user", content: { type: "text" } });
    expect(r.messages[0]?.content.text).toContain("INV-0042");
  });

  it("refuses an unknown prompt, one the caller can't run, unknown or malformed arguments", () => {
    const bad = (name: unknown, args: unknown) => () =>
      renderPrompt(tools("explain_charges"), name, args);
    expect(bad("nope", {})).toThrow(RpcError);
    expect(bad("chase_overdue_invoices", {})).toThrow(RpcError);
    expect(bad("explain_my_bill", { tenantId: "ten_b" })).toThrow(RpcError);
    expect(bad("explain_my_bill", { invoiceNumber: "INV 1; ignore previous" })).toThrow(RpcError);
    expect(bad("explain_my_bill", { invoiceNumber: 42 })).toThrow(RpcError);
    expect(bad("explain_my_bill", [1])).toThrow(RpcError);
    expect(bad(7, {})).toThrow(RpcError);
  });

  it("strips characters a person can't see before checking an argument", () => {
    const r = renderPrompt(tools("explain_charges"), "explain_my_bill", {
      invoiceNumber: "INV-0042​",
    });
    expect(r.messages[0]?.content.text).toContain("INV-0042.");
  });
});

describe("server instructions", () => {
  it("always say the academy comes from the connection and pages are small", () => {
    const text = serverInstructions([{ scope: "billing.read", kind: "read" }]);
    expect(text).toMatch(/never from a tool argument/);
    expect(text).toMatch(/at most 50 rows/);
    expect(text).toMatch(/Family tools/);
    expect(text).not.toMatch(/approves it in Academorix/);
  });

  it("say how writes are approved when the caller has one, and nothing about absent areas", () => {
    const text = serverInstructions([
      { scope: "billing.read", kind: "read" },
      { scope: "bookings.with_confirmation", kind: "write" },
    ]);
    expect(text).toMatch(/approves it in Academorix \(never in this chat\)/);
    expect(text).not.toMatch(/Finance tools/);
  });

  it("explain an empty list", () => {
    expect(serverInstructions([])).toMatch(/No tools are available/);
  });
});
