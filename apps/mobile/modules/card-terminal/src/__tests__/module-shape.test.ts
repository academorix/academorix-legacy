/**
 * Purpose: proves the `DeskCardTerminal` module's halves agree: one name in TypeScript, both Swift halves, both Kotlin
 *          halves and the autolinking config; the same calls in every half and in the TypeScript type; the off halves
 *          (every build but the card terminal's dev profile) answer `module_unavailable` to every call and link no
 *          Stripe SDK; the Stripe halves never create an intent, never run offline and pass no card field to
 *          JavaScript; the pod and the Gradle file link Stripe Terminal 4.7.1 only when the config plugin turns it on.
 * Boundary: test only; reads this folder's files as text (nothing native runs in node).
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h5 (port to Expo 58; card data only inside Stripe Terminal; production links no
 *                     Stripe Terminal SDK).
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { CARD_TERMINAL_MODULE } from "../constants/card-terminal-module.constant";

const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const KOTLIN_DIR = "android/src/{half}/java/app/academorix/cardterminal";
const SWIFT_OFF = read("ios/Off/DeskCardTerminalModule.swift");
const SWIFT_ON = read("ios/Stripe/DeskCardTerminalModule.swift");
const KOTLIN_OFF = read(`${KOTLIN_DIR.replace("{half}", "off")}/DeskCardTerminalModule.kt`);
const KOTLIN_ON = read(`${KOTLIN_DIR.replace("{half}", "stripe")}/DeskCardTerminalModule.kt`);
const TYPE = read("src/types/card-terminal-native-module.type.ts");

/** The calls of one half, in order of definition. */
const calls = (half: string): string[] =>
  [...half.matchAll(/(?:Async)?Function\("([A-Za-z]+)"\)/g)].map((match) => match[1] ?? "").sort();

/** The calls of the TypeScript type (minus the event helpers Expo's EventEmitter provides). */
const typed = [...TYPE.matchAll(/^ {2}([a-zA-Z]+): \(/gm)]
  .map((match) => match[1] ?? "")
  .filter((name) => name !== "addListener" && name !== "listenerCount")
  .sort();

describe("the DeskCardTerminal module", () => {
  it("has one name in TypeScript, every Swift and Kotlin half and the autolinking config", () => {
    expect(CARD_TERMINAL_MODULE).toBe("DeskCardTerminal");
    for (const half of [SWIFT_OFF, SWIFT_ON, KOTLIN_OFF, KOTLIN_ON])
      expect(half).toContain(`Name("${CARD_TERMINAL_MODULE}")`);
    expect(JSON.parse(read("expo-module.config.json"))).toEqual({
      platforms: ["apple", "android"],
      apple: { modules: ["DeskCardTerminalModule"] },
      android: { modules: ["app.academorix.cardterminal.DeskCardTerminalModule"] },
    });
  });

  it("offers the same calls in every half and in the TypeScript type", () => {
    expect(typed).toHaveLength(12);
    for (const half of [SWIFT_OFF, SWIFT_ON, KOTLIN_OFF, KOTLIN_ON])
      expect(calls(half)).toEqual(typed);
  });

  it("answers module_unavailable to every SDK call in the off halves, which link no Stripe SDK", () => {
    for (const half of [SWIFT_OFF, KOTLIN_OFF]) {
      expect(half).not.toMatch(/StripeTerminal|stripeterminal/);
      expect(half).toContain("module_unavailable");
    }
  });

  it("never creates an intent, never runs offline and passes no card field in the Stripe halves", () => {
    const stripeSources = [
      SWIFT_ON,
      read("ios/Stripe/SdkNames.swift"),
      read("ios/Stripe/ConnectionTokenRelay.swift"),
      KOTLIN_ON,
      read(`${KOTLIN_DIR.replace("{half}", "stripe")}/SdkNames.kt`),
    ].join("\n");
    expect(stripeSources).not.toMatch(/createPaymentIntent|offlineMode|OfflineMode|setOffline/);
    expect(stripeSources).not.toMatch(
      /last4|expMonth|expYear|cardDetails|paymentMethodDetails|cardholder/i,
    );
  });

  it("links Stripe Terminal 4.7.1 only when the config plugin turns the card terminal on", () => {
    const pod = read("ios/DeskCardTerminal.podspec");
    expect(pod).toContain("properties['academorix.cardTerminal.stripeTerminal'] == 'true'");
    expect(pod).toContain("s.dependency 'StripeTerminal', '4.7.1'");
    expect(pod).toMatch(/if stripe[\s\S]*Stripe\/\*\.swift[\s\S]*else[\s\S]*Off\/\*\.swift/);
    const gradle = read("android/build.gradle");
    expect(gradle).toContain("findProperty('academorix.cardTerminal.stripeTerminal')");
    expect(gradle).toContain("com.stripe:stripeterminal:4.7.1");
    expect(gradle).toContain("com.stripe:stripeterminal-taptopay:4.7.1");
    expect(gradle).toMatch(/stripe \? 'src\/stripe\/java' : 'src\/off\/java'/);
  });
});
