/*
 * The inbox summary's number is the TOTAL of unread messages (the server sums each conversation's
 * unread messages), so its label must say "messages", not "conversations" (MV5).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..", "..", "..", "..", "..", "..");
const locale = (l: string): Record<string, string> =>
  JSON.parse(readFileSync(join(root, "packages/figentra/i18n/assets/lang", `${l}.json`), "utf8"));

const KEY = "mobile.messages.summary.unread";

describe("unread count label", () => {
  it("the number is a sum of each thread's unread messages", () => {
    const server = readFileSync(
      join(root, "services/academorix/comms/messaging/src/modules/messaging/actions/api.action.ts"),
      "utf8",
    );
    expect(server).toContain("unread: out.reduce((n, t) => n + t.unread, 0)");
    const row = readFileSync(join(import.meta.dirname, "..", "inbox-summary.tsx"), "utf8");
    expect(row).toContain(`tr("${KEY}", { count: unread })`);
  });

  it("English says messages, never conversations", () => {
    const en = locale("en")[KEY]!;
    expect(en).toBe("{count, plural, one {Unread message} other {Unread messages}}");
    expect(en).not.toMatch(/conversation/i);
  });

  it("Arabic says messages (رسالة / رسائل) in every plural form, never conversations", () => {
    const ar = locale("ar")[KEY]!;
    expect(ar).not.toContain("محادث");
    for (const form of ["one", "two", "few", "many", "other"]) {
      expect(ar).toMatch(new RegExp(`${form} \\{رس[^}]*\\}`));
    }
  });

  it("Russian says messages (сообщение) in every plural form, never dialogues", () => {
    const ru = locale("ru")[KEY]!;
    expect(ru).not.toContain("диалог");
    for (const form of ["one", "few", "many", "other"]) {
      expect(ru).toMatch(new RegExp(`${form} \\{Непрочитанн[^}]*сообщени[^}]*\\}`));
    }
  });

  it("every language keeps a valid plural with an other form", () => {
    for (const l of ["en", "ar", "ru"]) {
      const text = locale(l)[KEY]!;
      expect(text).toMatch(/^\{count, plural, /);
      expect(text).toContain("other {");
    }
  });
});
