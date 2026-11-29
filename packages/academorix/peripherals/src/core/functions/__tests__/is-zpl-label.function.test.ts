import { describe, expect, it } from "vitest";

import { isZplLabel } from "../is-zpl-label.function";
import { zplRaster } from "../zpl-raster.function";

describe("isZplLabel", () => {
  it("takes one label of label commands, in any case, across line breaks", () => {
    for (const zpl of [
      "^XA^XZ",
      "^XA^FO20,20^FDKit 12^FS^XZ",
      "^XA^CI28^FO20,20^A0N,30,30^FDKit 12^FS^XZ",
      "^XA^FO20,20^BY2^BCN,80,Y,N,N^FD4006381333931^FS^PQ3^XZ",
      "^XA\r\n^FO20,20^A@N,30,30,E:ARIAL.TTF^FDName^FS\r\n^PQ1,0,1,Y\r\n^XZ\n",
      "^xa^fo20,20^fdlower^fs^xz",
      "  ^XA^FX a comment^FO0,0^GB100,50,2^FS^XZ  ",
      zplRaster({ width: 8, height: 1, data: Uint8Array.of(0xff) }, 999),
    ])
      expect(isZplLabel(zpl), zpl).toBe(true);
  });

  it("refuses a command or delimiter prefix change (^CC, ^CD, ^CT, ~CC, ~CT)", () => {
    for (const zpl of [
      "^XA^CC+^FO50,50+FDhi+FS+XZ+XA+JUF+XZ^XZ",
      "^XA^CT+^FDx^FS+JR^XZ",
      "^XA^CD;^FO1;1^FS^XZ",
      "^XA~CC+^FS^XZ",
      "^XA~CT+^FS^XZ",
      "^XA^cc+^FS^XZ",
    ])
      expect(isZplLabel(zpl), zpl).toBe(false);
  });

  it("refuses setup, save, storage, network, serial and clock commands, in any case", () => {
    for (const zpl of [
      "^XA^JUS^XZ",
      "^XA^jus^XZ",
      "^XA^Jus^XZ",
      "^XA^JUF^XZ",
      "^XA^IDE:*.*^FS^XZ",
      "^XA^idE:*.*^XZ",
      "^XA^NS,a,1.2.3.4,255.0.0.0,1.2.3.1^XZ",
      "^XA^NC1^XZ",
      "^XA^DFE:FORM.ZPL^FS^XZ",
      "^XA^XFE:FORM.ZPL^FS^XZ",
      "^XA^XGE:LOGO.GRF,1,1^FS^XZ",
      "^XA^DGE:LOGO.GRF,1,1,FF^XZ",
      "^XA^IME:LOGO.PNG^FS^XZ",
      "^XA^MD30^XZ",
      "^XA^MUD^XZ",
      "^XA^KN printer^XZ",
      "^XA^ST11,29,2026,10,00,00,A^XZ",
      "^XA^SZ1^XZ",
      "^XA^HH^XZ",
      "^XA^J\r\nUS^XZ",
    ])
      expect(isZplLabel(zpl), zpl).toBe(false);
  });

  it("refuses a second label, an early ^XZ, a missing start or end, and ~ anywhere", () => {
    for (const zpl of [
      "^XA^XZ^XA^XZ",
      "^XA^FDa^FS^XZ hello ^XZ",
      "^XA^FDa^FS^XZ^xa^idE:*.*^xz^XZ",
      "^XA^XA^XZ",
      "^XA^FDhi",
      "^FDhi^FS^XZ",
      "x^XA^XZ",
      "^XA^XZ x",
      "^XA x^XZ",
      "~JR^XA^XZ",
      "^XA^FDprice ~5^FS^XZ",
      "^XA^^XZ",
      "^XA^A^XZ",
      "plain text",
      "",
    ])
      expect(isZplLabel(zpl), zpl).toBe(false);
  });

  it("refuses a character remap on ^CI and copies beyond 999 on ^PQ", () => {
    for (const zpl of [
      "^XA^CI0,94,126^XZ",
      "^XA^CI^XZ",
      "^XA^PQ1000^XZ",
      "^XA^PQ0^XZ",
      "^XA^PQ99999999^XZ",
    ])
      expect(isZplLabel(zpl), zpl).toBe(false);
  });
});
