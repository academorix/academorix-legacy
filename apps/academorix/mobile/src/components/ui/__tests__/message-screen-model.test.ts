import { describe, expect, it } from "vitest";

import {
  MESSAGE_NOTE_CLASS,
  MESSAGE_SECONDARY_CLASS,
  messageHasAction,
  messageHeaderTitle,
  messageShell,
  messageShellClass,
  messageSecondaryTestID,
  messageVisual,
} from "../message-screen-model";

describe("messageShell", () => {
  it("is the scrolling Screen unless the screen says otherwise", () => {
    expect(messageShell()).toBe("scroll");
    expect(messageShell("plain")).toBe("plain");
    expect(messageShell("note")).toBe("note");
  });
});

describe("messageVisual", () => {
  it("prefers the illustration, then the pictogram, then the icon, like Empty", () => {
    expect(messageVisual({ illustration: "error", pictogram: "report", icon: {} })).toBe(
      "illustration",
    );
    expect(messageVisual({ pictogram: "report", icon: {} })).toBe("pictogram");
    expect(messageVisual({ icon: {} })).toBe("icon");
  });

  it("draws nothing when none is given", () => {
    expect(messageVisual({})).toBe("none");
    expect(messageVisual({ illustration: undefined, pictogram: "", icon: null })).toBe("none");
  });
});

describe("messageHasAction", () => {
  it("needs both the words and the handler", () => {
    expect(messageHasAction({ label: "Back", onPress: () => undefined })).toBe(true);
    expect(messageHasAction({ label: "Back" })).toBe(false);
    expect(messageHasAction({ onPress: () => undefined })).toBe(false);
    expect(messageHasAction({ label: "", onPress: () => undefined })).toBe(false);
    expect(messageHasAction(undefined)).toBe(false);
  });
});

describe("messageHeaderTitle", () => {
  it("returns the title when it has words and nothing for a blank one", () => {
    expect(messageHeaderTitle("Skills")).toBe("Skills");
    expect(messageHeaderTitle("")).toBeUndefined();
    expect(messageHeaderTitle()).toBeUndefined();
  });
});

describe("messageShellClass", () => {
  it("plain is the background-filled screen, with the screen's extras last", () => {
    expect(messageShellClass("plain")).toBe("flex-1 bg-background");
    expect(messageShellClass("plain", "px-4 pt-4")).toBe("flex-1 bg-background px-4 pt-4");
  });

  it("note centres its sentence and button with a 16 gap and 24 sides", () => {
    expect(messageShellClass("note")).toBe(
      "flex-1 items-center justify-center gap-4 bg-background px-6",
    );
  });

  it("scroll leaves the classes to Screen and returns only the extras", () => {
    expect(messageShellClass("scroll")).toBe("");
    expect(messageShellClass("scroll", "gap-2")).toBe("gap-2");
  });
});

describe("classes and selectors", () => {
  it("the note is centred muted base text", () => {
    expect(MESSAGE_NOTE_CLASS).toBe("text-center font-body text-base text-muted");
  });

  it("the second action is centred and padded like the locked-screen note", () => {
    expect(MESSAGE_SECONDARY_CLASS).toBe("items-center px-8 pb-10");
  });

  it("the second action has its own selector or one derived from the screen's", () => {
    expect(messageSecondaryTestID("desk.noAccess")).toBe("desk.noAccess.secondary");
    expect(messageSecondaryTestID("desk.noAccess", "desk.help")).toBe("desk.help");
  });
});
