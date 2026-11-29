import { describe, expect, it } from "vitest";

import {
  insertAtSelection,
  templateBlocks,
  templateInline,
  toggleBold,
  toggleLinePrefix,
} from "../index";

describe("template body format", () => {
  it("reads headings, paragraphs, bullet lists and bold spans", () => {
    const body = [
      "# Photo consent",
      "",
      "I allow **{academy}** to photograph {athlete}.",
      "Second line, same paragraph.",
      "- Team photos",
      "- **Match** footage",
      "",
      "Signed below.",
    ].join("\n");
    expect(templateBlocks(body)).toEqual([
      { kind: "heading", inline: [{ text: "Photo consent", bold: false }] },
      {
        kind: "paragraph",
        inline: [
          { text: "I allow ", bold: false },
          { text: "{academy}", bold: true },
          { text: " to photograph {athlete}.\nSecond line, same paragraph.", bold: false },
        ],
      },
      {
        kind: "list",
        items: [
          [{ text: "Team photos", bold: false }],
          [
            { text: "Match", bold: true },
            { text: " footage", bold: false },
          ],
        ],
      },
      { kind: "paragraph", inline: [{ text: "Signed below.", bold: false }] },
    ]);
  });

  it("keeps plain old bodies as paragraphs and unmatched markers literal", () => {
    expect(templateBlocks("One.\r\n\r\nTwo ** three")).toEqual([
      { kind: "paragraph", inline: [{ text: "One.", bold: false }] },
      { kind: "paragraph", inline: [{ text: "Two ** three", bold: false }] },
    ]);
    expect(templateInline("")).toEqual([]);
    expect(templateBlocks("#NoSpace")).toEqual([
      { kind: "paragraph", inline: [{ text: "#NoSpace", bold: false }] },
    ]);
  });

  it("inserts a field at the cursor, replacing a selection", () => {
    expect(insertAtSelection("Hello  there", 6, 6, "{athlete}")).toEqual({
      body: "Hello {athlete} there",
      start: 15,
      end: 15,
    });
    expect(insertAtSelection("Hi NAME!", 3, 7, "{athlete}").body).toBe("Hi {athlete}!");
  });

  it("toggles bold around the selection", () => {
    const on = toggleBold("a word here", 2, 6);
    expect(on).toEqual({ body: "a **word** here", start: 4, end: 8 });
    expect(toggleBold(on.body, on.start, on.end)).toEqual({
      body: "a word here",
      start: 2,
      end: 6,
    });
    expect(toggleBold("ab", 1, 1)).toEqual({ body: "a****b", start: 3, end: 3 });
  });

  it("toggles a heading or bullet prefix on the touched lines", () => {
    const body = "intro\none\ntwo\nend";
    const on = toggleLinePrefix(body, 7, 12, "- ");
    expect(on.body).toBe("intro\n- one\n- two\nend");
    expect(toggleLinePrefix(on.body, on.start, on.end, "- ").body).toBe(body);
    expect(toggleLinePrefix("Title", 0, 0, "# ")).toEqual({ body: "# Title", start: 2, end: 2 });
    expect(toggleLinePrefix("\nTitle", 0, 0, "# ").body).toBe("# \nTitle");
  });
});
