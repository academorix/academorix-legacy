import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => void store.set(k, v),
  },
}));

import {
  hasSeenOpening,
  hasSeenWelcome,
  markOpeningSeen,
  markWelcomeSeen,
  OPENING_SEEN_KEY,
  readAcademyHint,
  rememberAcademyHint,
  WELCOME_ACADEMY_KEY,
  WELCOME_SEEN_KEY,
} from "../welcome-store.function";

describe("welcome store", () => {
  beforeEach(() => store.clear());
  it("is unseen until marked, then stays seen", async () => {
    expect(await hasSeenWelcome()).toBe(false);
    await markWelcomeSeen();
    expect(store.get(WELCOME_SEEN_KEY)).toBe("1");
    expect(await hasSeenWelcome()).toBe(true);
  });
  it("plays the opening once per install, apart from the welcome flag", async () => {
    expect(await hasSeenOpening()).toBe(false);
    await markWelcomeSeen();
    expect(await hasSeenOpening()).toBe(false);
    await markOpeningSeen();
    expect(store.get(OPENING_SEEN_KEY)).toBe("1");
    expect(await hasSeenOpening()).toBe(true);
    // A fresh install (empty storage) plays it again.
    store.clear();
    expect(await hasSeenOpening()).toBe(false);
  });
  it("keeps the academy hint a link opened the welcome with", async () => {
    expect(await readAcademyHint()).toBeNull();
    await rememberAcademyHint("kouta");
    expect(store.get(WELCOME_ACADEMY_KEY)).toBe("kouta");
    expect(await readAcademyHint()).toBe("kouta");
  });
});
