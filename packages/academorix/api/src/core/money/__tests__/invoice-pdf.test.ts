import { describe, expect, it } from "vitest";

import { invoicePdfBytes, invoicePdfLang } from "../commerce";

describe("invoice PDF helpers", () => {
  it("picks Arabic only for an Arabic locale", () => {
    expect(invoicePdfLang("ar")).toBe("ar");
    expect(invoicePdfLang("ar-SA")).toBe("ar");
    expect(invoicePdfLang("en")).toBe("en");
    expect(invoicePdfLang("ru")).toBe("en");
  });

  it("decodes the base64 content to the PDF bytes", () => {
    const bytes = invoicePdfBytes({
      filename: "INV-1-en.pdf",
      contentType: "application/pdf",
      content: btoa("%PDF-1.7\nÿ"),
    });
    expect(Array.from(bytes.slice(0, 5))).toEqual([0x25, 0x50, 0x44, 0x46, 0x2d]);
    expect(bytes[bytes.length - 1]).toBe(0xff);
  });
});
