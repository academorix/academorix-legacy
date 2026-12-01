import { describe, expect, it } from "vitest";

import {
  accountRecoveryNotice,
  type AccountRecoveryNoticeStage,
} from "../core/account-recovery-notice";
import { EMAIL_LOCALES } from "../core/i18n";

/*
 * ACA-2768 fix round 1 (D1): the member's devices and number are told how to stop a recovery
 * without the email, in all fifteen languages, and the completion carries an "if this wasn't you".
 */
const STAGES: readonly AccountRecoveryNoticeStage[] = ["requested", "completed"];

describe("account recovery notice words (devices and text)", () => {
  it("are written in all fifteen languages, each its own", () => {
    for (const locale of EMAIL_LOCALES)
      for (const stage of STAGES) {
        const w = accountRecoveryNotice(stage, locale);
        expect(w.title.length, `${locale} ${stage}`).toBeGreaterThan(0);
        expect(w.body.length, `${locale} ${stage}`).toBeGreaterThan(w.title.length);
        expect(w.text.length, `${locale} ${stage}`).toBeGreaterThan(0);
      }
    for (const locale of EMAIL_LOCALES.filter((l) => l !== "en"))
      for (const stage of STAGES) {
        const w = accountRecoveryNotice(stage, locale);
        expect(w.body, `${locale} ${stage}`).not.toBe(accountRecoveryNotice(stage, "en").body);
        expect(w.text, `${locale} ${stage}`).not.toBe(accountRecoveryNotice(stage, "en").text);
      }
  });

  it("never sends the member back to the email, and says a factor sign-in stops a request", () => {
    const r = accountRecoveryNotice("requested", "en");
    expect(r.body).toMatch(/This wasn't you/i);
    expect(r.body).toMatch(/passkey or authenticator app/);
    expect(r.body).toMatch(/don't need the email/);
    expect(r.body).not.toMatch(/link in the email/i);
    expect(r.text).toMatch(/passkey or authenticator app/);
  });

  it("the completion says what to do if it wasn't them", () => {
    const c = accountRecoveryNotice("completed", "en");
    expect(c.body).toMatch(/If this wasn't you/);
    expect(c.text).toMatch(/If this wasn't you/);
  });

  it("the text line ends where the link goes and carries no address or link itself", () => {
    for (const locale of EMAIL_LOCALES)
      for (const stage of STAGES) {
        const { text, body } = accountRecoveryNotice(stage, locale);
        expect(text.trimEnd(), `${locale} ${stage}`).toMatch(/[:：]$/);
        expect(`${text} ${body}`, `${locale} ${stage}`).not.toMatch(/https?:|@|#t=/);
      }
  });

  it("reads English for a locale it doesn't know", () => {
    expect(accountRecoveryNotice("requested")).toEqual(accountRecoveryNotice("requested", "en"));
  });
});
