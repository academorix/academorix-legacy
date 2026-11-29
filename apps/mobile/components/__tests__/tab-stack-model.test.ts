import { describe, expect, it } from "vitest";

import {
  HOME_SCREEN_OPTIONS,
  hasProfileToolbar,
  screenOptions,
  type TabStackScreen,
} from "../tab-stack-model";

const tabTitle = (key: string) => `[${key.toUpperCase()}]`;

describe("screenOptions", () => {
  it("hides the native header on a home screen", () => {
    const home: TabStackScreen = { name: "index", home: true };
    expect(screenOptions(home, tabTitle)).toEqual({ headerShown: false });
    expect(screenOptions(home, tabTitle)).toBe(HOME_SCREEN_OPTIONS);
  });

  it("sets the tab title from its key on a titled screen", () => {
    const screen: TabStackScreen = { name: "me", title: "mobile.tab.me", toolbar: "profile" };
    expect(screenOptions(screen, tabTitle)).toEqual({ title: "[MOBILE.TAB.ME]" });
  });

  it("adds the extra options after the title", () => {
    const screen: TabStackScreen = {
      name: "goal/[id]",
      title: "mobile.tab.goals",
      options: { headerLargeTitle: false },
    };
    expect(screenOptions(screen, tabTitle)).toEqual({
      title: "[MOBILE.TAB.GOALS]",
      headerLargeTitle: false,
    });
  });

  it("takes extra options alone when there is no title", () => {
    const screen: TabStackScreen = { name: "goal/[id]", options: { title: "" } };
    expect(screenOptions(screen, tabTitle)).toEqual({ title: "" });
  });

  it("reads extra options from a function at call time", () => {
    let font = "A";
    const screen: TabStackScreen = {
      name: "goal/[id]",
      options: () => ({ headerTitleStyle: { fontFamily: font } }),
    };
    expect(screenOptions(screen, tabTitle)).toEqual({ headerTitleStyle: { fontFamily: "A" } });
    font = "B";
    expect(screenOptions(screen, tabTitle)).toEqual({ headerTitleStyle: { fontFamily: "B" } });
  });

  it("has no options at all for a bare screen", () => {
    expect(screenOptions({ name: "x" }, tabTitle)).toBeUndefined();
  });
});

describe("hasProfileToolbar", () => {
  it("is true when any screen asks for the profile toolbar", () => {
    expect(
      hasProfileToolbar({
        screens: [
          { name: "index", home: true },
          { name: "me", title: "t", toolbar: "profile" },
        ],
      }),
    ).toBe(true);
  });

  it("is false when none does", () => {
    expect(hasProfileToolbar({ screens: [{ name: "index", home: true }] })).toBe(false);
  });
});
