import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { addLabelKey } from "../pass-model";

/*
 * M13 (HIGH RISK, a child's name on a pass; owner decision 18 Nov): the pass carries the child's FIRST
 * NAME only (the server's `passMemberName`, services/academorix/money/wallet) and the words say so; they promise
 * nothing that is not built: no reader at the gate, no gate scan, no instant removal from Wallet; and the
 * phone never offers an Apple Wallet file (M15), so no button says so.
 */
const dir = resolve(
  __dirname,
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "packages",
  "figentra",
  "i18n",
  "assets",
  "lang",
);
const load = (l: string) =>
  JSON.parse(readFileSync(resolve(dir, `${l}.json`), "utf8")) as Record<string, string>;

describe("wallet pass wording (M13)", () => {
  it("no add button says Apple Wallet", () => {
    for (const os of ["ios", "android", "web"])
      expect(addLabelKey(os)).not.toBe("mobile.walletPass.add.apple");
    expect(addLabelKey("ios")).toBe("mobile.walletPass.add.generic");
  });

  it("the pass words say the child's FIRST NAME only (owner decision 18 Nov), in en", () => {
    const en = load("en");
    expect(en["mobile.walletPass.entry.blurb"]).toContain("your child's first name");
    // Server gap 1: the issued pass shows no character or programme yet, so no language promises one.
    for (const lang of ["en", "ar", "ru"])
      expect(load(lang)["mobile.walletPass.entry.blurb"], lang).not.toMatch(
        /character|programme|شخصية|مجموعة|персонаж|программ/i,
      );
    expect(en["mobile.walletPass.carries.list"]).toBe("Your child's first name and the academy.");
  });

  it("the Apple ready body promises no Wallet sheet (the phone offers no Apple Wallet file)", () => {
    for (const lang of ["en", "ar", "ru"]) {
      const body = load(lang)["mobile.walletPass.ready.bodyApple"];
      expect(body, lang).not.toMatch(/Wallet|sheet|محفظة|Wallet/i);
    }
  });

  it("no gate-reader, gate-scan or instant-removal promise until it is built (en, ar, ru)", () => {
    const promise = /reader|gate|at once|считывател|входе|ворот|сразу|القارئ|البوابة|فورًا/i;
    for (const lang of ["en", "ar", "ru"]) {
      const cat = load(lang);
      for (const key of [
        "mobile.walletPass.checkin.hint",
        "mobile.walletPass.remove.prompt",
        "mobile.walletPass.entry.blurb",
        "mobile.walletPass.inApp.title",
        "mobile.walletPass.carries.list",
      ])
        expect(cat[key], `${lang} ${key}`).not.toMatch(promise);
    }
  });
});
