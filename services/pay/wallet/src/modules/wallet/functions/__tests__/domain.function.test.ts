import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  applePassFiles,
  applePassJson,
  googleObjectSuffix,
  googleSavePayload,
  hashToken,
  manifestOf,
  newPassToken,
  passMemberName,
  TOKEN_SHAPE,
  zipStore,
  type PassFace,
} from "../domain.function";

const face: PassFace = {
  passId: "wps_01JTEST",
  token: newPassToken(),
  memberName: "Sam",
  academyName: "North Academy",
  locale: "en",
};
const cfg = { passTypeIdentifier: "pass.test.membership", teamIdentifier: "TEAM123456" };

/** Read back every entry of a STORED zip by walking the central directory. */
function unzip(buf: Buffer): Record<string, Buffer> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out: Record<string, Buffer> = {};
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const localNameLen = buf.readUInt16LE(offset + 26);
    const start = offset + 30 + localNameLen;
    out[name] = buf.subarray(start, start + size);
    p += 46 + nameLen;
  }
  return out;
}

describe("wallet domain", () => {
  it("tokens are opaque, unique and well-formed; only the hash is comparable", () => {
    const t1 = newPassToken();
    const t2 = newPassToken();
    expect(t1).toMatch(TOKEN_SHAPE);
    expect(t1).not.toBe(t2);
    expect(hashToken(t1)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t1)).toBe(hashToken(t1));
    expect(TOKEN_SHAPE.test("ath_01J")).toBe(false);
  });

  it("the QR carries the token and nothing else", () => {
    const j = applePassJson(face, cfg) as { barcodes: { message: string }[] };
    expect(j.barcodes[0]!.message).toBe(face.token);
    const g = googleSavePayload(face, "3388000000001") as {
      genericObjects: { barcode: { value: string }; id: string; classId: string }[];
    };
    expect(g.genericObjects[0]!.barcode.value).toBe(face.token);
    expect(g.genericObjects[0]!.id).toBe("3388000000001.wps_01JTEST");
    expect(g.genericObjects[0]!.classId).toBe("3388000000001.academorix_membership");
  });

  it("labels follow the locale", () => {
    const ar = applePassJson({ ...face, locale: "ar" }, cfg) as { description: string };
    const ru = applePassJson({ ...face, locale: "ru" }, cfg) as { description: string };
    expect(ar.description).not.toBe(ru.description);
  });

  it("google ids keep only allowed characters", () => {
    expect(googleObjectSuffix("wps_01J/x y")).toBe("wps_01J_x_y");
  });

  it("the manifest is the SHA-1 of every file", () => {
    const files = applePassFiles(face, cfg);
    const m = JSON.parse(manifestOf(files).toString()) as Record<string, string>;
    expect(Object.keys(m).sort()).toEqual(["icon.png", "icon@2x.png", "pass.json"]);
    expect(m["pass.json"]).toMatch(/^[0-9a-f]{40}$/);
  });

  it("zipStore round-trips every entry byte for byte", () => {
    const files = { ...applePassFiles(face, cfg), signature: Buffer.from([1, 2, 3]) };
    const back = unzip(zipStore(files));
    expect(Object.keys(back).sort()).toEqual(Object.keys(files).sort());
    for (const [k, v] of Object.entries(files)) expect(back[k]!.equals(v)).toBe(true);
  });
});

describe("the pass names the child by first name only (M13, owner decision 18 Nov)", () => {
  it("passMemberName never carries the family name", () => {
    expect(passMemberName({ firstName: "  Sam " })).toBe("Sam");
    expect(passMemberName({ firstName: "Sam", lastName: "Rivers" } as { firstName: string })).toBe(
      "Sam",
    );
  });

  it("keeps a first name as typed, with no family name added (ACA-1877)", () => {
    expect(passMemberName({ firstName: "Layla" }, "ar")).toBe("Layla");
    expect(passMemberName({ firstName: "Мария" }, "ru")).toBe("Мария");
    expect(passMemberName({ firstName: "Anne Marie" })).toBe("Anne Marie");
  });

  it("an empty first name falls back to the neutral Member label in the pass's locale (ACA-1877)", () => {
    expect(passMemberName({ firstName: "" })).toBe("Member");
    expect(passMemberName({ firstName: "   " }, "en")).toBe("Member");
    expect(passMemberName({ firstName: "" }, "ar")).toBe("العضو");
    expect(passMemberName({ firstName: "\t" }, "ru")).toBe("Участник");
    expect(passMemberName({ firstName: null })).toBe("Member");
    expect(passMemberName({})).toBe("Member");
  });

  it("the fallback face still carries no other name field", () => {
    const fallback = { ...face, memberName: passMemberName({ firstName: " " }, "en") };
    const json = JSON.stringify(
      applePassJson(fallback, { passTypeIdentifier: "p", teamIdentifier: "t" }),
    );
    expect(json).toContain('"value":"Member"');
    expect(json).not.toContain('"value":""');
  });

  it("the issue endpoint builds the face from passMemberName, not from first + last name", () => {
    const src = readFileSync(resolve(__dirname, "../../actions/issue.action.ts"), "utf8");
    expect(src).toContain("memberName: passMemberName(athlete, locale)");
    expect(src).not.toContain("athlete.lastName");
  });
});
