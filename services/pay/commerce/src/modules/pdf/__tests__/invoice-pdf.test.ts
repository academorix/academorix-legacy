import { writeFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  letterheadLogo,
  letterheadOf,
  logoFormat,
  zatcaQrOf,
  zatcaQrPath,
} from "../functions/invoice-document.function";
import { renderInvoicePdf, type InvoicePdfData } from "../functions/invoice-pdf.function";

const data: InvoicePdfData = {
  number: "INV-0002",
  status: "issued",
  issuedOn: "2026-10-01",
  dueOn: "2026-10-15",
  currency: "SAR",
  lines: [
    {
      description: "Swimming · Level 2 · Tuesdays",
      quantity: 1,
      unitMinor: 100000,
      totalMinor: 115000,
    },
    { description: "كرة القدم · تحت 12", quantity: 2, unitMinor: 20000, totalMinor: 46000 },
  ],
  subtotalMinor: 140000,
  discountMinor: 0,
  taxMinor: 21000,
  totalMinor: 161000,
  amountDueMinor: 161000,
  rateBps: 1500,
  notes: "Pay in the family app under Payments.",
  payerName: "Layla Al Mansoori",
  athleteName: "Adam Al Mansoori",
  issuer: {
    legalName: "Al Noor Sports Academy LLC",
    address: "Riyadh, Saudi Arabia",
    vatNumber: "300012345600003",
    crNumber: "1010123456",
  },
  zatcaQr: null,
};

// ZATCA Phase 1 TLV (seller, VAT no., time, total, VAT) — a fake but well-formed payload.
const tlv = (tag: number, v: string) => {
  const b = Buffer.from(v, "utf8");
  return Buffer.concat([Buffer.from([tag, b.length]), b]);
};
const qrPayload = Buffer.concat([
  tlv(1, "Al Noor Sports Academy LLC"),
  tlv(2, "300012345600003"),
  tlv(3, "2026-10-01T09:00:00Z"),
  tlv(4, "1610.00"),
  tlv(5, "210.00"),
]).toString("base64");

describe("zatcaQrPath", () => {
  it("draws the payload as square modules inside a quiet zone", () => {
    const qr = zatcaQrPath(qrPayload);
    // Version ≥ 1 is 21 modules + 2 × 4 quiet; every module is a 1×1 square path.
    expect(qr.size).toBeGreaterThanOrEqual(29);
    expect(qr.d).toMatch(/^(M\d+ \d+h1v1h-1z)+$/);
    expect(qr.d).not.toContain("M0 0");
  });
});

describe("zatcaQrOf", () => {
  it("reads the stored QR of an invoice or credit note, null when there is none", () => {
    expect(zatcaQrOf({ qr: qrPayload, invoiceHash: "h" })).toBe(qrPayload);
    expect(zatcaQrOf(null)).toBeNull();
    expect(zatcaQrOf(undefined)).toBeNull();
    expect(zatcaQrOf({ invoiceHash: "h" })).toBeNull();
    expect(zatcaQrOf({ qr: "" })).toBeNull();
    expect(zatcaQrOf({ qr: 42 })).toBeNull();
  });
});

describe("letterheadOf (plan gate, V.21)", () => {
  const b = (source: "academy" | "fallback") => ({
    source,
    academy: { name: "Harbour Lions" },
    palette: null,
  });
  it("only an entitled academy gets a letterhead", () => {
    expect(letterheadOf(b("fallback"))).toBeNull();
    expect(letterheadOf(null)).toBeNull();
    expect(letterheadOf(b("academy"))).toEqual({ name: "Harbour Lions", palette: null });
  });
});

// A 1×1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe("letterheadLogo (V.19)", () => {
  const branding = (over: Record<string, unknown> = {}) => ({
    source: "academy",
    logoUrl: "https://brand.example/t/logo.png",
    logoHosted: true,
    logoOn: "light",
    ...over,
  });
  const serve = (type: string, body: Buffer = PNG, ok = true) =>
    (async () =>
      new Response(ok ? new Uint8Array(body) : null, {
        status: ok ? 200 : 404,
        headers: { "content-type": type },
      })) as never;

  it("reads only our own copy of an uploaded PNG / JPEG", async () => {
    expect(logoFormat("image/png")).toBe("png");
    expect(logoFormat("image/jpeg; charset=binary")).toBe("jpg");
    expect(logoFormat("image/svg+xml")).toBeNull();
    const logo = await letterheadLogo(branding(), serve("image/png"));
    expect(logo).toMatchObject({ format: "png", on: "light" });
    expect(logo!.data.equals(PNG)).toBe(true);
  });

  it("prints the name only for a typed address, a fallback academy, SVG, too big or a failure", async () => {
    const get = serve("image/png");
    expect(await letterheadLogo(branding({ logoHosted: false }), get)).toBeNull();
    expect(await letterheadLogo(branding({ source: "fallback" }), get)).toBeNull();
    expect(await letterheadLogo(branding({ logoUrl: "http://x/logo.png" }), get)).toBeNull();
    expect(await letterheadLogo(branding(), serve("image/svg+xml"))).toBeNull();
    expect(await letterheadLogo(branding(), serve("image/png", PNG, false))).toBeNull();
    expect(
      await letterheadLogo(branding(), serve("image/png", Buffer.alloc(600 * 1024))),
    ).toBeNull();
    const boom = (async () => {
      throw new Error("timeout");
    }) as never;
    expect(await letterheadLogo(branding(), boom)).toBeNull();
  });

  it("draws the logo on the letterhead", async () => {
    const plain = await renderInvoicePdf(
      { ...data, academy: { name: "Harbour Lions", palette: null } },
      "en",
    );
    const withLogo = await renderInvoicePdf(
      {
        ...data,
        academy: {
          name: "Harbour Lions",
          palette: null,
          logo: { data: PNG, format: "png", on: "dark" },
        },
      },
      "en",
    );
    expect(withLogo.length).toBeGreaterThan(plain.length);
  });
});

describe("renderInvoicePdf", () => {
  it("prints the academy footer and refund policy", async () => {
    const plain = await renderInvoicePdf(data, "en");
    const withText = await renderInvoicePdf(
      { ...data, footerText: "Reg. 123", refundPolicy: "Refunds within 14 days." },
      "en",
    );
    expect(withText.length).toBeGreaterThan(plain.length);
  });

  it("renders a PDF in English and Arabic", async () => {
    for (const lang of ["en", "ar"] as const) {
      const bytes = await renderInvoicePdf(data, lang);
      expect(Buffer.from(bytes).subarray(0, 5).toString("latin1")).toBe("%PDF-");
      expect(bytes.byteLength).toBeGreaterThan(5000);
      // PREVIEW_DIR=/some/dir to look at the pages (the visual check for RTL / shaping).
      if (process.env.PREVIEW_DIR)
        writeFileSync(`${process.env.PREVIEW_DIR}/invoice-${lang}.pdf`, bytes);
    }
  }, 30_000);

  it("renders the ZATCA QR block in both languages", async () => {
    for (const lang of ["en", "ar"] as const) {
      const without = await renderInvoicePdf(data, lang);
      const withQr = await renderInvoicePdf({ ...data, zatcaQr: qrPayload }, lang);
      expect(Buffer.from(withQr).subarray(0, 5).toString("latin1")).toBe("%PDF-");
      expect(withQr.byteLength).toBeGreaterThan(without.byteLength);
      if (process.env.PREVIEW_DIR)
        writeFileSync(`${process.env.PREVIEW_DIR}/invoice-${lang}-zatca.pdf`, withQr);
    }
  }, 30_000);

  it("prints a KSA credit note's own ZATCA QR in both languages", async () => {
    const credit: InvoicePdfData = {
      ...data,
      number: "CN-0001",
      lines: [
        {
          description: "Refund · INV-0002",
          quantity: 1,
          unitMinor: 10000,
          discountMinor: 0,
          netMinor: 10000,
          taxMinor: 1500,
          totalMinor: 11500,
        },
      ],
      subtotalMinor: 10000,
      taxMinor: 1500,
      totalMinor: 11500,
      amountDueMinor: 11500,
      notes: null,
      creditNote: { originalNumber: "INV-0002", originalDate: "2026-10-01", reason: "Refund" },
    };
    for (const lang of ["en", "ar"] as const) {
      const without = await renderInvoicePdf(credit, lang);
      const withQr = await renderInvoicePdf({ ...credit, zatcaQr: qrPayload }, lang);
      expect(Buffer.from(withQr).subarray(0, 5).toString("latin1")).toBe("%PDF-");
      expect(withQr.byteLength).toBeGreaterThan(without.byteLength);
      if (process.env.PREVIEW_DIR)
        writeFileSync(`${process.env.PREVIEW_DIR}/credit-note-${lang}-zatca.pdf`, withQr);
    }
  }, 30_000);

  it("prints the academy letterhead in both languages (spec 057 V.19)", async () => {
    const academy = {
      name: "Harbour Lions",
      palette: { band: "#123456", bandForeground: "#FFFFFF", keyline: "#FFAA00" },
    };
    for (const lang of ["en", "ar"] as const) {
      const plain = await renderInvoicePdf(data, lang);
      const branded = await renderInvoicePdf({ ...data, academy }, lang);
      expect(Buffer.from(branded).subarray(0, 5).toString("latin1")).toBe("%PDF-");
      expect(branded.byteLength).toBeGreaterThan(plain.byteLength);
      const nameOnly = await renderInvoicePdf(
        { ...data, academy: { ...academy, palette: null } },
        lang,
      );
      expect(nameOnly.byteLength).toBeGreaterThan(plain.byteLength);
    }
  }, 30_000);

  it("wraps a 40-line invoice onto a second page", async () => {
    const lines = Array.from({ length: 40 }, (_, i) => ({
      description: `Session pack ${i + 1} · Swimming · Level 2`,
      quantity: 1,
      unitMinor: 10000,
      totalMinor: 10000,
    }));
    const bytes = await renderInvoicePdf({ ...data, lines }, "en");
    const pages =
      Buffer.from(bytes)
        .toString("latin1")
        .match(/\/Type\s*\/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThanOrEqual(2);
  }, 30_000);
});
