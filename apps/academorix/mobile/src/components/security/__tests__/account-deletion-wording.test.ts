import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { RETENTION_WINDOWS } from "@academorix/domain";

/*
 * X8 (lead wave 2 verdict, HIGH RISK deletion): the account deletion screen shows the approved consent
 * words and the 30-day statement WORD FOR WORD in all three languages (the launch-base strings, no
 * paraphrase), and a failure goes through the shared toast path (rule 4: the server's own message, `aborted`
 * means it changed meanwhile), not a hand-written line. The days come from the registry
 * (`retention.account.deletionGraceDays`, ACA-1547): the stored text holds `{period}` and renders to
 * the approved words with the registry's default. ACA-2557 (Legal v2.2 T10, approved 27 Nov): the
 * data is erased "within" the period, the promise the legal text makes, no longer "after" it.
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
/** `retention.period.days` for `count`, rendered like the app does (ICU plural, `#` = the count). */
function period(lang: string, count: number): string {
  const icu = load(lang)["retention.period.days"]!;
  const category = new Intl.PluralRules(lang).select(count);
  const pick = (c: string) => icu.match(new RegExp(`\\b${c} \\{([^}]*)\\}`))?.[1];
  return (pick(category) ?? pick("other")!).replace("#", String(count));
}
const rendered = (lang: string, key: string) =>
  load(lang)[key]!.replace(
    "{period}",
    period(lang, RETENTION_WINDOWS["retention.account.deletionGraceDays"].default),
  );
const screen = readFileSync(
  resolve(__dirname, "..", "..", "..", "app", "account-deletion.tsx"),
  "utf8",
);

const APPROVED: Record<string, Record<string, string>> = {
  en: {
    "accountDeletion.explanation":
      "Your account will be deleted. You won't be able to sign in again. Your data is erased within 30 days.",
    "accountDeletion.retention":
      "The academy keeps attendance and payment records it must keep by law.",
    "accountDeletion.error": "We couldn't delete the account. Try again.",
  },
  ar: {
    "accountDeletion.explanation":
      "سيتم حذف حسابك. لن تتمكن من تسجيل الدخول مرة أخرى. يتم محو بياناتك خلال 30 يومًا.",
    "accountDeletion.retention":
      "تحتفظ الأكاديمية بسجلات الحضور والمدفوعات التي يجب عليها الاحتفاظ بها بموجب القانون.",
    "accountDeletion.error": "تعذّر حذف الحساب. حاول مرة أخرى.",
  },
  ru: {
    "accountDeletion.explanation":
      "Ваш аккаунт будет удалён. Вы не сможете войти снова. Ваши данные стираются в течение 30 дней.",
    "accountDeletion.retention":
      "Академия хранит записи о посещаемости и платежах, которые она обязана хранить по закону.",
    "accountDeletion.error": "Не удалось удалить аккаунт. Попробуйте ещё раз.",
  },
};

describe("account deletion words are the approved ones", () => {
  for (const lang of ["en", "ar", "ru"])
    for (const [key, text] of Object.entries(APPROVED[lang]!))
      it(`${lang}: ${key} is word for word`, () => {
        expect(rendered(lang, key)).toBe(text);
      });

  it("the screen prints the approved explanation and retention lines, nothing paraphrased", () => {
    expect(screen).toContain('t("accountDeletion.explanation", { period: graceDays })');
    expect(screen).toContain('t("accountDeletion.retention")');
    for (const lang of ["en", "ar", "ru"])
      expect(
        Object.keys(load(lang)).filter((k) => k.startsWith("mobile.accountDeletion.")),
      ).toEqual([]);
  });

  it("a failure goes through toastFailure with the approved failure line, not a hand-written notice", () => {
    expect(screen).toContain('toastFailure(toast, t("accountDeletion.error"), e)');
    expect(screen).not.toContain("setError(");
  });

  it("the confirm field accepts DELETE and the placeholder word it shows (ar, ru), any case", () => {
    expect(screen).toContain('typed === "DELETE"');
    expect(screen).toContain('t("accountDeletion.placeholder").trim().toUpperCase()');
  });
});
