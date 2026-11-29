import { describe, expect, it } from "vitest";

import { validateStaffImport, type StaffImportContext } from "../staff-import";

const ctx: StaffImportContext = {
  roles: ["coach", "head_coach", "front_desk"],
  openInvites: ["taken@example.com"],
};

describe("validateStaffImport", () => {
  it("creates typed rows; role words and header spelling are forgiving", () => {
    const r = validateStaffImport("Email,Name,Role\nSam@Example.com,Sam Coach,Head Coach", ctx);
    expect(r.valid).toBe(1);
    expect(r.rows[0]!.row).toEqual({
      email: "sam@example.com",
      name: "Sam Coach",
      role: "head_coach",
    });
  });

  it("keeps the name optional", () => {
    expect(validateStaffImport("email,role\na@example.com,coach", ctx).rows[0]!.row?.name).toBe("");
  });

  it("flags missing columns as a file error", () => {
    expect(validateStaffImport("email\na@example.com", ctx).fileErrors[0]).toMatch(/role/);
  });

  it("rejects a bad address, an open invite and a duplicate in the file", () => {
    const r = validateStaffImport(
      "email,role\nnope,coach\ntaken@example.com,coach\nb@example.com,coach\nB@example.com,coach",
      ctx,
    );
    expect(r.rows.map((x) => x.errors[0]?.field ?? null)).toEqual([
      "email",
      "email",
      null,
      "email",
    ]);
    expect(r.valid).toBe(1);
  });

  it("only offers the academy's roles (a gym has no head coach)", () => {
    const r = validateStaffImport("email,role\na@example.com,head_coach", {
      ...ctx,
      roles: ["coach", "front_desk"],
    });
    expect(r.rows[0]!.errors[0]).toMatchObject({ field: "role" });
  });

  it("caps the file size", () => {
    const body = Array.from({ length: 101 }, (_, i) => `p${i}@example.com,coach`).join("\n");
    expect(validateStaffImport(`email,role\n${body}`, ctx).fileErrors[0]).toMatch(/At most 100/);
  });
});
