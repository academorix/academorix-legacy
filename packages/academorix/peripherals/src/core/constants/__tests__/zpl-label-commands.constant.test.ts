import { describe, expect, it } from "vitest";

import { ZPL_LABEL_COMMANDS } from "../zpl-label-commands.constant";

describe("ZPL_LABEL_COMMANDS", () => {
  it("holds the label commands zplRaster and the label templates use", () => {
    expect(ZPL_LABEL_COMMANDS).toEqual(
      expect.arrayContaining(["XA", "XZ", "FO", "FD", "FS", "GF", "PQ", "A", "BC", "BQ", "CI"]),
    );
    expect(Object.isFrozen(ZPL_LABEL_COMMANDS)).toBe(true);
    expect(new Set(ZPL_LABEL_COMMANDS).size).toBe(ZPL_LABEL_COMMANDS.length);
  });

  it("holds no prefix change, setup, save, storage, network, serial or clock command", () => {
    for (const code of ["CC", "CD", "CT", "CW", "DF", "DG", "DY", "HG", "ID", "IL", "IM", "IS"])
      expect(ZPL_LABEL_COMMANDS).not.toContain(code);
    for (const code of ZPL_LABEL_COMMANDS) expect(code).not.toMatch(/^[HJKMNSWZ~]/);
    expect(ZPL_LABEL_COMMANDS).not.toContain("XF");
    expect(ZPL_LABEL_COMMANDS).not.toContain("XG");
  });
});
