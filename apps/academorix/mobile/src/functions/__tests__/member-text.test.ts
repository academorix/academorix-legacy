import { stripBidiControls } from "@academorix/i18n";
import { describe, expect, it } from "vitest";

import { memberText } from "../member-text.function";

const FSI = "⁨";
const PDI = "⁩";

describe("memberText", () => {
  it("isolates a line so it keeps its own direction in either layout", () => {
    expect(memberText("Come on girls!")).toBe(`${FSI}Come on girls!${PDI}`);
    expect(memberText("أحسنتم يا شباب!")).toBe(`${FSI}أحسنتم يا شباب!${PDI}`);
  });

  it("isolates each line on its own and leaves blank lines alone", () => {
    expect(memberText("Pitch 2.\n\nالملعب 2.")).toBe(
      `${FSI}Pitch 2.${PDI}\n\n${FSI}الملعب 2.${PDI}`,
    );
  });

  it("adds nothing a reader can see", () => {
    const body = "Training moves to pitch 2 on Tuesday.\nSame time, bring water.";
    expect(stripBidiControls(memberText(body))).toBe(body);
    expect(memberText("")).toBe("");
  });
});
