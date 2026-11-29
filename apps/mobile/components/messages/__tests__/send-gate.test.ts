import { describe, expect, it } from "vitest";

import { sendBlockFor } from "../send-gate";

const ok = { isError: false, data: { ok: true } };

describe("sendBlockFor", () => {
  it("lets a confirmed preview send", () => {
    expect(sendBlockFor({ mode: "direct", pickedCount: 1, preview: ok })).toBeNull();
    expect(sendBlockFor({ mode: "group", pickedCount: 2, preview: ok })).toBeNull();
  });

  it("blocks while the preview is loading: never an unconfirmed send", () => {
    expect(sendBlockFor({ mode: "direct", pickedCount: 1, preview: { isError: false } })).toBe(
      "checking",
    );
  });

  it("blocks when the preview failed or was refused, and says which", () => {
    expect(sendBlockFor({ mode: "direct", pickedCount: 1, preview: { isError: true } })).toBe(
      "failed",
    );
    expect(
      sendBlockFor({
        mode: "direct",
        pickedCount: 1,
        preview: { isError: false, data: { ok: false } },
      }),
    ).toBe("refused");
  });

  it("needs the people picked first; a team message has no recipient preview", () => {
    expect(sendBlockFor({ mode: "direct", pickedCount: 0, preview: ok })).toBe("recipients");
    expect(sendBlockFor({ mode: "group", pickedCount: 1, preview: ok })).toBe("recipients");
    expect(sendBlockFor({ mode: "team", pickedCount: 0, preview: { isError: false } })).toBeNull();
  });
});
