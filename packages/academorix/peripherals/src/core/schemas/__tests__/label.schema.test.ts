import { describe, expect, it } from "vitest";

import { labelSchema } from "../label.schema";

describe("labelSchema", () => {
  it("takes one ZPL label and a raster label", () => {
    const zpl = { jobId: "job_1", copies: 2, format: "zpl", zpl: "^XA^FO20,20^FDKit 12^FS^XZ" };
    expect(labelSchema.parse(zpl)).toEqual(zpl);
    const raster = {
      jobId: "job_2",
      copies: 1,
      format: "raster",
      raster: { width: 8, height: 1, data: Uint8Array.of(0xff) },
    };
    expect(labelSchema.parse(raster)).toEqual(raster);
  });

  it("refuses host-control, prefix change, setup, storage and network commands, two labels and control characters", () => {
    for (const zpl of [
      "~JR^XA^XZ",
      "^XA~HS^XZ",
      "^XA^JUF^XZ",
      "^XA^XZ^XA^XZ",
      "^XA^FDhi",
      "^XA^FD\u001b^FS^XZ",
      "plain text",
      "^XA^CC+^FO50,50+FDhi+FS+XZ+XA+JUF+XZ^XZ",
      "^XA^CT+^FDx^FS+JR^XZ",
      "^XA^jus^XZ",
      "^XA^FDa^FS^XZ hello ^XZ",
      "^XA^IDE:*.*^FS^XZ",
      "^XA^NS,a,1.2.3.4,255.0.0.0,1.2.3.1^XZ",
    ])
      expect(labelSchema.safeParse({ jobId: "j", copies: 1, format: "zpl", zpl }).success).toBe(
        false,
      );
  });

  it("keeps Stackra's limits: 64-character job ids, 1 to 999 copies, 64 KiB of ZPL", () => {
    const base = { jobId: "j", copies: 1, format: "zpl", zpl: "^XA^XZ" };
    expect(labelSchema.safeParse({ ...base, jobId: "x".repeat(65) }).success).toBe(false);
    expect(labelSchema.safeParse({ ...base, copies: 0 }).success).toBe(false);
    expect(labelSchema.safeParse({ ...base, copies: 1000 }).success).toBe(false);
    expect(labelSchema.safeParse({ ...base, copies: 1.5 }).success).toBe(false);
    expect(
      labelSchema.safeParse({ ...base, zpl: `^XA^FD${"x".repeat(65_536)}^FS^XZ` }).success,
    ).toBe(false);
    expect(labelSchema.safeParse({ ...base, format: "pdf" }).success).toBe(false);
  });
});
