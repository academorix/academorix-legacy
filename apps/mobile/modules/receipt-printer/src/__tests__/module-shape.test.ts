/**
 * Purpose: proves the `DeskReceiptPrinter` module's names agree everywhere: the constant the home looks up, the Swift and
 *          Kotlin `Name`, the classes `expo-module.config.json` registers, and the four calls the TypeScript type names in
 *          both halves; that the config plugin's property keys are the ones the Gradle file and podspec read; and that
 *          no native half offers a raw-command call.
 * Boundary: test only; reads this folder's files as text (nothing native runs in node).
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (port to Expo 58; no raw printer commands from a caller).
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { RECEIPT_PRINTER_MODULE } from "../constants/receipt-printer-module.constant";

const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const SWIFT = read("ios/DeskReceiptPrinterModule.swift");
const KOTLIN = read(
  "android/src/main/java/app/academorix/receiptprinter/DeskReceiptPrinterModule.kt",
);

describe("the DeskReceiptPrinter module", () => {
  it("has one name in TypeScript, Swift, Kotlin and the autolinking config", () => {
    expect(RECEIPT_PRINTER_MODULE).toBe("DeskReceiptPrinter");
    expect(SWIFT).toContain(`Name("${RECEIPT_PRINTER_MODULE}")`);
    expect(KOTLIN).toContain(`Name("${RECEIPT_PRINTER_MODULE}")`);
    expect(JSON.parse(read("expo-module.config.json"))).toEqual({
      platforms: ["apple", "android"],
      apple: { modules: ["DeskReceiptPrinterModule"] },
      android: { modules: ["app.academorix.receiptprinter.DeskReceiptPrinterModule"] },
    });
  });

  it("offers status, printLines, printRaster and kickDrawer on both platforms, and nothing that sends raw bytes", () => {
    for (const half of [SWIFT, KOTLIN]) {
      const calls = [...half.matchAll(/AsyncFunction\("([A-Za-z]+)"\)/g)].map((match) => match[1]);
      expect(calls).toEqual(["status", "printLines", "printRaster", "kickDrawer"]);
    }
    for (const file of [
      "ios/Epson/EpsonPrinter.swift",
      "ios/Star/StarPrinter.swift",
      "android/src/epson/java/app/academorix/receiptprinter/EpsonPrinter.kt",
      "android/src/star/java/app/academorix/receiptprinter/StarPrinter.kt",
      "android/src/sunmi/java/app/academorix/receiptprinter/SunmiPrinter.kt",
      "android/src/pax/java/app/academorix/receiptprinter/PaxPrinter.kt",
    ])
      expect(read(file), file).not.toMatch(/addCommand|sendRAWData|printRawData|sendRawData/);
  });

  it("reads the property keys the config plugin writes, and pins its Maven Central SDKs", () => {
    const gradle = read("android/build.gradle");
    const podspec = read("ios/DeskReceiptPrinter.podspec");
    expect(gradle).toContain("findProperty('academorix.receiptPrinter.vendors')");
    expect(gradle).toContain('findProperty("academorix.receiptPrinter.${vendor}Artifact")');
    expect(gradle).toContain("star: 'com.starmicronics:stario10:1.8.0'");
    expect(gradle).toContain("sunmi: 'com.sunmi:printerlibrary:1.0.23'");
    expect(podspec).toContain("properties['academorix.receiptPrinter.vendors']");
    expect(podspec).toContain("'academorix.receiptPrinter.epsonFramework'");
    expect(podspec).toContain("'academorix.receiptPrinter.starFramework'");
  });
});
