import { describe, expect, it } from "vitest";

import {
  FORM_CONTENT_CLASS,
  formBody,
  formContentClass,
  formGlowProps,
  formHeaderTitle,
  formIsRefreshing,
  formKeyboardBehavior,
  formKeyboardOffset,
  formShellClass,
} from "../form-screen-model";

describe("formBody", () => {
  it("is the plain scroll view unless the screen says otherwise", () => {
    expect(formBody()).toBe("scroll");
    expect(formBody("scroll")).toBe("scroll");
    expect(formBody("screen")).toBe("screen");
  });
});

describe("formKeyboardBehavior", () => {
  it("pads on iOS only", () => {
    expect(formKeyboardBehavior("ios")).toBe("padding");
    expect(formKeyboardBehavior("android")).toBeUndefined();
    expect(formKeyboardBehavior("web")).toBeUndefined();
  });
});

describe("formKeyboardOffset", () => {
  it("is left out when the screen gives none", () => {
    expect(formKeyboardOffset("ios")).toBeUndefined();
    expect(formKeyboardOffset("android")).toBeUndefined();
  });

  it("counts on iOS and is 0 elsewhere", () => {
    expect(formKeyboardOffset("ios", 100)).toBe(100);
    expect(formKeyboardOffset("android", 100)).toBe(0);
    expect(formKeyboardOffset("ios", 0)).toBe(0);
  });
});

describe("formShellClass", () => {
  it("fills the screen, with the background only when asked", () => {
    expect(formShellClass()).toBe("flex-1");
    expect(formShellClass(false)).toBe("flex-1");
    expect(formShellClass(true)).toBe("flex-1 bg-background");
  });
});

describe("formContentClass", () => {
  it("a scroll body takes the default or the screen's own classes whole", () => {
    expect(FORM_CONTENT_CLASS).toBe("gap-5 px-5 pb-10 pt-6");
    expect(formContentClass("scroll")).toBe("gap-5 px-5 pb-10 pt-6");
    expect(formContentClass("scroll", "gap-6 px-4 pb-6 pt-4")).toBe("gap-6 px-4 pb-6 pt-4");
  });

  it("a screen body leaves its base classes to Screen and returns only the extras", () => {
    expect(formContentClass("screen")).toBe("");
    expect(formContentClass("screen", "pt-4")).toBe("pt-4");
  });
});

describe("formGlowProps", () => {
  it("is nothing when off or not given", () => {
    expect(formGlowProps(undefined)).toBeNull();
    expect(formGlowProps(false)).toBeNull();
  });

  it("true is the glow with its own defaults", () => {
    expect(formGlowProps(true)).toEqual({});
  });

  it("passes only the fields it has", () => {
    expect(formGlowProps({ height: 220, testID: "pay.glow" })).toEqual({
      height: 220,
      testID: "pay.glow",
    });
    expect(formGlowProps({ programme: "football", height: 220 })).toEqual({
      programme: "football",
      height: 220,
    });
    expect(formGlowProps({ programme: undefined, height: 220 })).toEqual({ height: 220 });
    expect(formGlowProps({})).toEqual({});
  });
});

describe("formHeaderTitle", () => {
  it("returns the title when it has words and nothing for a blank one", () => {
    expect(formHeaderTitle("Verify pickup")).toBe("Verify pickup");
    expect(formHeaderTitle("")).toBeUndefined();
    expect(formHeaderTitle()).toBeUndefined();
  });
});

describe("formIsRefreshing", () => {
  it("the screen's own state wins, else the pull decides", () => {
    expect(formIsRefreshing(true, false)).toBe(true);
    expect(formIsRefreshing(false, true)).toBe(false);
    expect(formIsRefreshing(undefined, true)).toBe(true);
    expect(formIsRefreshing(undefined, false)).toBe(false);
  });
});
