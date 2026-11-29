import { describe, expect, it } from "vitest";

import {
  choiceA11yState,
  choiceGroupRole,
  choiceHapticOnPress,
  choiceHint,
  choiceRole,
  choiceSpokenLabel,
  choiceTestID,
  isChoiceSelected,
  nextChoice,
} from "../choice-chip-model";

describe("choiceRole", () => {
  it("defaults to radio and becomes checkbox for multiple", () => {
    expect(choiceRole()).toBe("radio");
    expect(choiceRole(false)).toBe("radio");
    expect(choiceRole(true)).toBe("checkbox");
  });

  it("an explicit role wins over multiple", () => {
    expect(choiceRole(true, "tab")).toBe("tab");
    expect(choiceRole(false, "button")).toBe("button");
  });
});

describe("choiceGroupRole", () => {
  it("radios sit in a radiogroup, tabs in a tablist, the rest in none", () => {
    expect(choiceGroupRole("radio")).toBe("radiogroup");
    expect(choiceGroupRole("tab")).toBe("tablist");
    expect(choiceGroupRole("checkbox")).toBeUndefined();
    expect(choiceGroupRole("button")).toBeUndefined();
  });
});

describe("choiceA11yState", () => {
  it("radio and checkbox carry selected and checked", () => {
    expect(choiceA11yState({ role: "radio", selected: true })).toEqual({
      selected: true,
      checked: true,
    });
    expect(choiceA11yState({ role: "checkbox", selected: false })).toEqual({
      selected: false,
      checked: false,
    });
  });

  it("tab and button carry selected only", () => {
    expect(choiceA11yState({ role: "tab", selected: true })).toEqual({ selected: true });
    expect(choiceA11yState({ role: "button", selected: false })).toEqual({ selected: false });
  });

  it("leaves out disabled and busy unless given", () => {
    expect("disabled" in choiceA11yState({ role: "radio", selected: true })).toBe(false);
    expect("busy" in choiceA11yState({ role: "radio", selected: true })).toBe(false);
    expect(choiceA11yState({ role: "radio", selected: true, disabled: false, busy: true })).toEqual(
      { selected: true, checked: true, disabled: false, busy: true },
    );
  });
});

describe("choiceSpokenLabel", () => {
  it("is the visible label", () => {
    expect(choiceSpokenLabel({ label: "Cash" })).toBe("Cash");
  });

  it("adds the count, 0 included", () => {
    expect(choiceSpokenLabel({ label: "Late", count: 3 })).toBe("Late, 3");
    expect(choiceSpokenLabel({ label: "Late", count: 0 })).toBe("Late, 0");
  });

  it("the caller's own label wins, count or not", () => {
    expect(choiceSpokenLabel({ label: "Late", count: 3, accessibilityLabel: "Filter: Late" })).toBe(
      "Filter: Late",
    );
  });
});

describe("choiceHint", () => {
  it("reads the reason only while disabled", () => {
    expect(choiceHint(true, "Full")).toBe("Full");
    expect(choiceHint(false, "Full")).toBeUndefined();
    expect(choiceHint(undefined, "Full")).toBeUndefined();
    expect(choiceHint(true)).toBeUndefined();
  });
});

describe("isChoiceSelected", () => {
  it("compares a single value", () => {
    expect(isChoiceSelected("a", "a")).toBe(true);
    expect(isChoiceSelected("a", "b")).toBe(false);
    expect(isChoiceSelected(null, "a")).toBe(false);
  });

  it("looks a value up in a list", () => {
    expect(isChoiceSelected(["a", "c"], "c")).toBe(true);
    expect(isChoiceSelected([], "a")).toBe(false);
  });
});

describe("nextChoice", () => {
  it("a single choice becomes the pressed value, and pressing it again keeps it", () => {
    expect(nextChoice("a", "b", false)).toBe("b");
    expect(nextChoice("b", "b", false)).toBe("b");
    expect(nextChoice(null, "a", false)).toBe("a");
  });

  it("a multiple choice adds and removes", () => {
    expect(nextChoice([], "a", true)).toEqual(["a"]);
    expect(nextChoice(["a"], "b", true)).toEqual(["a", "b"]);
    expect(nextChoice(["a", "b"], "a", true)).toEqual(["b"]);
  });

  it("a multiple choice keeps display order when it is given", () => {
    expect(nextChoice(["c"], "a", true, ["a", "b", "c"])).toEqual(["a", "c"]);
  });

  it("does not change the list it was given", () => {
    const current = ["a"] as const;
    nextChoice(current, "b", true);
    expect(current).toEqual(["a"]);
  });

  it("a multiple choice from a single value starts from nothing", () => {
    expect(nextChoice("a", "b", true)).toEqual(["b"]);
  });
});

describe("choiceTestID", () => {
  it("own id wins, then prefix.value, else none", () => {
    expect(choiceTestID("pick", "a", "custom")).toBe("custom");
    expect(choiceTestID("pick", "a")).toBe("pick.a");
    expect(choiceTestID(undefined, "a")).toBeUndefined();
  });
});

describe("choiceHapticOnPress", () => {
  it("is silent when the already chosen chip of a single choice is pressed again", () => {
    expect(choiceHapticOnPress("radio", true)).toBe(false);
    expect(choiceHapticOnPress("tab", true)).toBe(false);
  });

  it("is given when the press changes something", () => {
    expect(choiceHapticOnPress("radio", false)).toBe(true);
    expect(choiceHapticOnPress("tab", false)).toBe(true);
    expect(choiceHapticOnPress("checkbox", true)).toBe(true);
    expect(choiceHapticOnPress("checkbox", false)).toBe(true);
    expect(choiceHapticOnPress("button", true)).toBe(true);
  });
});
