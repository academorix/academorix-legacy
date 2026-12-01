import {
  APPLE_LIMITS,
  CHANNEL_LOCALES,
  TELEGRAM_LIMITS,
  WHATSAPP_LIMITS,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  approvalLinkSignatureValid,
  signApprovalLink,
} from "../../modules/ai_consent/functions/approvals/link-signature";
import {
  CONTROL_ACTIONS,
  newControlIds,
} from "../../modules/ai_consent/functions/approvals/control-rule";
import {
  approvalControlsForm,
  approvalLinkUrl,
  previewText,
  type ControlPreview,
} from "../../modules/ai_consent/functions/approvals/render";
import { APPROVAL_WORDS, approvalWords } from "../../modules/ai_consent/functions/approvals/words";

/*
 * ACA-2724: the controls as each channel allows, inside the providers' limits, in all fifteen
 * languages; the email link's signature.
 */

const ids = newControlIds();
const preview: ControlPreview = {
  title: "Book U12 training",
  lines: ["Saturday 10:00", "Maya"],
  amount: { amountMinor: 5000, currency: "AED" },
};

describe("approvalControlsForm", () => {
  it("WhatsApp: one interactive message with three reply buttons carrying the ids", () => {
    const f = approvalControlsForm("whatsapp", preview, ids);
    expect(f?.channel).toBe("whatsapp");
    if (f?.channel !== "whatsapp") return;
    expect(f.messages).toHaveLength(1);
    const m = f.messages[0];
    if (m?.type !== "interactive" || m.interactive.type !== "button") throw new Error("no buttons");
    expect(m.interactive.action.buttons).toEqual([
      { type: "reply", reply: { id: ids.approve, title: "Approve" } },
      { type: "reply", reply: { id: ids.change, title: "Change" } },
      { type: "reply", reply: { id: ids.cancel, title: "Cancel" } },
    ]);
    expect(m.interactive.body.text).toContain("Book U12 training");
    expect(m.interactive.body.text).toContain("Amount: AED");
    expect(m.interactive.body.text.endsWith(APPROVAL_WORDS.en.ask)).toBe(true);
  });

  it("WhatsApp: a long preview goes first as text, the buttons under its last part", () => {
    const long = {
      ...preview,
      lines: Array.from({ length: 8 }, (_, i) => `${i} ${"word ".repeat(39)}`),
    };
    const f = approvalControlsForm("whatsapp", long, ids);
    if (f?.channel !== "whatsapp") throw new Error("whatsapp");
    expect(f.messages.length).toBeGreaterThan(1);
    expect(f.messages.at(-1)?.type).toBe("interactive");
    const bodies = f.messages.flatMap((m) =>
      m.type === "interactive" ? [m.interactive.body.text.length] : [],
    );
    expect(bodies).toHaveLength(1);
    expect(Math.max(...bodies)).toBeLessThanOrEqual(WHATSAPP_LIMITS.body);
  });

  it("Telegram: Approve alone on the first row, Change and Cancel under it", () => {
    const f = approvalControlsForm("telegram", preview, ids, { locale: "fr" });
    if (f?.channel !== "telegram") throw new Error("telegram");
    expect(f.messages.at(-1)?.reply_markup?.inline_keyboard).toEqual([
      [{ text: "Approuver", callback_data: ids.approve }],
      [
        { text: "Modifier", callback_data: ids.change },
        { text: "Annuler", callback_data: ids.cancel },
      ],
    ]);
    for (const id of Object.values(ids))
      expect(Buffer.byteLength(id)).toBeLessThanOrEqual(TELEGRAM_LIMITS.callbackData);
  });

  it("Apple: the preview as text, then a list picker of three items", () => {
    const f = approvalControlsForm("apple", preview, ids, { locale: "ar" });
    if (f?.channel !== "apple") throw new Error("apple");
    expect(f.messages[0]).toMatchObject({ type: "text" });
    const picker = f.messages.at(-1);
    if (picker?.type !== "listPicker") throw new Error("no picker");
    expect(picker.listPicker.sections[0]?.items.map((i) => [i.identifier, i.title])).toEqual([
      [ids.approve, "موافقة"],
      [ids.change, "تعديل"],
      [ids.cancel, "إلغاء"],
    ]);
    expect(picker.listPicker.sections[0]?.multipleSelection).toBe(false);
  });

  it("email: three signed links, the preview and the intro", () => {
    const f = approvalControlsForm("email", preview, ids, {
      email: {
        base: "https://falcons.academorix.com",
        signatures: { approve: "a".repeat(43), change: "b".repeat(43), cancel: "c".repeat(43) },
      },
    });
    if (f?.channel !== "email") throw new Error("email");
    expect(f.email.links.map((l) => l.action)).toEqual(["approve", "change", "cancel"]);
    expect(f.email.links[0]?.url).toBe(
      `https://falcons.academorix.com/ai/approve?c=${encodeURIComponent(ids.approve)}#s=${"a".repeat(43)}`,
    );
    expect(f.email.intro).toBe(APPROVAL_WORDS.en.emailIntro);
    expect(f.email.amount).toContain("AED");
  });

  it("email without links is not built", () => {
    expect(approvalControlsForm("email", preview, ids)).toBeNull();
    expect(
      approvalControlsForm("email", preview, ids, {
        email: { base: "ftp://x", signatures: { approve: "a", change: "b", cancel: "c" } },
      }),
    ).toBeNull();
  });

  it.each(CHANNEL_LOCALES)("%s: every label fits every channel", (locale) => {
    const w = approvalWords(locale);
    for (const a of CONTROL_ACTIONS) {
      expect(w[a].length, `${locale} ${a}`).toBeLessThanOrEqual(WHATSAPP_LIMITS.buttonTitle);
      expect(w[a].length).toBeLessThanOrEqual(APPLE_LIMITS.itemTitle);
    }
    expect(w.pickerTitle.length).toBeLessThanOrEqual(APPLE_LIMITS.title);
    expect(w.ask.length).toBeLessThanOrEqual(APPLE_LIMITS.subtitle);
    expect(new Set([w.approve, w.change, w.cancel]).size).toBe(3);
    // The fixed answers carry nothing from a preview.
    expect(w.expired).not.toMatch(/\d/);
    expect(w.typed).not.toMatch(/\d/);
  });

  it("numbers are Latin in every language", () => {
    const text = previewText(preview, approvalWords("ar"), "ar");
    expect(text).toMatch(/50\.00/);
  });
});

describe("approvalLinkUrl", () => {
  it("accepts https and local http only, never credentials in the origin", () => {
    expect(approvalLinkUrl("https://a.academorix.com/x?y=1", ids.approve, "s")).toBe(
      `https://a.academorix.com/ai/approve?c=${encodeURIComponent(ids.approve)}#s=s`,
    );
    expect(approvalLinkUrl("http://localhost:5173", ids.approve, "s")).toContain(
      "http://localhost:5173/ai/approve",
    );
    expect(approvalLinkUrl("http://a.academorix.com", ids.approve, "s")).toBeNull();
    expect(approvalLinkUrl("https://u:p@a.academorix.com", ids.approve, "s")).toBeNull();
    expect(approvalLinkUrl("javascript:alert(1)", ids.approve, "s")).toBeNull();
    expect(approvalLinkUrl("not a url", ids.approve, "s")).toBeNull();
  });
});

describe("approval link signatures", () => {
  const exp = 1_800_000_000_000;
  it("hold only for the same id, control, expiry and key", () => {
    const s = signApprovalLink("k", ids.approve, "approve", exp);
    expect(s).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(approvalLinkSignatureValid("k", ids.approve, "approve", exp, s)).toBe(true);
    expect(approvalLinkSignatureValid("k", ids.approve, "cancel", exp, s)).toBe(false);
    expect(approvalLinkSignatureValid("k", ids.change, "approve", exp, s)).toBe(false);
    expect(approvalLinkSignatureValid("k", ids.approve, "approve", exp + 1, s)).toBe(false);
    expect(approvalLinkSignatureValid("other", ids.approve, "approve", exp, s)).toBe(false);
    expect(approvalLinkSignatureValid("", ids.approve, "approve", exp, s)).toBe(false);
    expect(approvalLinkSignatureValid("k", ids.approve, "approve", exp, `${s}x`)).toBe(false);
    expect(approvalLinkSignatureValid("k", "ap.x", "approve", exp, s)).toBe(false);
    expect(approvalLinkSignatureValid("k", ids.approve, "approve", exp, undefined)).toBe(false);
  });

  it("an empty key never signs", () => {
    expect(() => signApprovalLink("", ids.approve, "approve", exp)).toThrow();
  });
});
