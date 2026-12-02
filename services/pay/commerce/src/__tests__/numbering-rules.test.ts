import { describe, expect, it } from "vitest";

import {
  registryRows,
  resolveNumbering,
  seriesFor,
  type EntryLike,
} from "../modules/commerce/services/numbering.service";
import { DEFAULT_SETTINGS, type Settings } from "../modules/settings/functions/settings.function";

const legacy: Settings = {
  ...DEFAULT_SETTINGS,
  invoiceDueDays: 10,
  numbering: { invoicePrefix: "ACA", creditNotePrefix: "ACN", orderPrefix: "AOR" },
};
const e = (key: string, value: unknown, source = "tenant", sourceRef: string | null = null) =>
  ({ key, value, source, sourceRef }) satisfies EntryLike;
const def = (key: string, value: unknown) => e(key, value, "default");

describe("resolveNumbering", () => {
  it("keeps the former commerce_settings values while the Registry holds only defaults", () => {
    const n = resolveNumbering(
      [
        def("invoicing.numbering.sequence", "tenant"),
        def("invoicing.numbering.invoicePrefix", "INV"),
        def("invoicing.dueDays", 7),
      ],
      null,
      legacy,
    );
    expect(n.sequence).toBe("tenant");
    expect(n.prefixes.invoice).toEqual({ prefix: "ACA", owner: null });
    expect(n.prefixes.order).toEqual({ prefix: "AOR", owner: null });
    expect(n.dueDays).toBe(10);
  });

  it("takes stored Registry values, a branch's due days and its own prefix", () => {
    const at = [
      e("invoicing.numbering.sequence", "node"),
      e("invoicing.numbering.invoicePrefix", "DXB", "node", "scp_dubai"),
      e("invoicing.numbering.creditNotePrefix", "CN"),
      e("invoicing.dueDays", 14, "node", "scp_dubai"),
    ];
    const n = resolveNumbering(at, null, legacy);
    expect(n.prefixes.invoice).toEqual({ prefix: "DXB", owner: "scp_dubai" });
    expect(n.prefixes.credit_note).toEqual({ prefix: "CN", owner: null });
    expect(n.dueDays).toBe(14);
  });

  it("reads prefixes at the academy for the tenant sequence", () => {
    const at = [
      e("invoicing.numbering.sequence", "tenant"),
      e("invoicing.numbering.invoicePrefix", "DXB", "node", "scp_dubai"),
    ];
    const academy = [e("invoicing.numbering.invoicePrefix", "INV")];
    expect(resolveNumbering(at, academy, legacy).prefixes.invoice).toEqual({
      prefix: "INV",
      owner: null,
    });
  });
});

describe("seriesFor", () => {
  const base = resolveNumbering(
    [e("invoicing.numbering.invoicePrefix", "DXB", "node", "scp_dubai")],
    null,
    legacy,
  );
  it("keeps every academy-prefixed number on the academy counter", () => {
    expect(seriesFor(base, "invoice", "ent_1")).toBe("");
    expect(seriesFor({ ...base, sequence: "node" }, "order", "ent_1")).toBe("");
    expect(seriesFor({ ...base, sequence: "entity" }, "order", "ent_1")).toBe("");
  });
  it("opens a series per branch prefix or per entity", () => {
    expect(seriesFor({ ...base, sequence: "node" }, "invoice", "ent_1")).toBe("node:scp_dubai");
    expect(seriesFor({ ...base, sequence: "entity" }, "invoice", "ent_1")).toBe("entity:ent_1");
    expect(seriesFor({ ...base, sequence: "entity" }, "invoice", null)).toBe("");
  });
});

describe("registryRows", () => {
  it("maps only the fields present", () => {
    expect(registryRows("ten_1", { invoiceDueDays: 30 })).toEqual([
      { layer: "tenant", tenantId: "ten_1", key: "invoicing.dueDays", value: 30 },
    ]);
    expect(registryRows("ten_1", { numbering: legacy.numbering }).map((r) => r.value)).toEqual([
      "ACA",
      "ACN",
      "AOR",
    ]);
    expect(registryRows("ten_1", {})).toEqual([]);
  });
});
