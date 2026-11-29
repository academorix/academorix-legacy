import { describe, expect, it } from "vitest";

import { loadNoteState } from "../load-note-state";

describe("loadNoteState", () => {
  it("says checking while the first read is in flight", () => {
    expect(loadNoteState({ isPending: true, isError: false, data: undefined })).toBe("checking");
  });
  it("says failed when the read failed with nothing to show, never none", () => {
    expect(loadNoteState({ isPending: false, isError: true, data: undefined })).toBe("failed");
  });
  it("adds no line once the server answered, even with an empty answer", () => {
    expect(loadNoteState({ isPending: false, isError: false, data: [] })).toBeNull();
  });
  it("keeps the last answer when a refresh fails", () => {
    expect(loadNoteState({ isPending: false, isError: true, data: [{}] })).toBeNull();
  });
  it("an offline read that never loaded says it could not check, not checking for ever", () => {
    expect(
      loadNoteState({ isPending: true, isError: false, data: undefined, fetchStatus: "paused" }),
    ).toBe("failed");
    expect(
      loadNoteState({ isPending: true, isError: false, data: undefined, fetchStatus: "fetching" }),
    ).toBe("checking");
  });
  it("a switched-off module owes no note", () => {
    expect(
      loadNoteState({ isPending: false, isError: true, data: undefined, notAvailable: true }),
    ).toBeNull();
  });
});
