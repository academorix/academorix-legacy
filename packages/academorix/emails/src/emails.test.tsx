import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  EMAIL_LOCALES,
  EVENT_NOTICE_KINDS,
  SAFEGUARDING_NOTICE_KINDS,
  EMAIL_TEMPLATES,
  emailLocale,
  isRtl,
  otpSmsBody,
  renderEmail,
  type AnnouncementEmailProps,
  type EmailTemplateName,
  type EmailTemplates,
} from "./index";
import { oklchToHex, parseOklch } from "./oklch";
import { color, dark, DARK_TOKEN_SOURCE, TOKEN_SOURCE } from "./tokens";
import { ACADEMORIX_ICON } from "./components/layout";
import { shortLink } from "./components/parts";

describe("brand tokens", () => {
  it("match @academorix/brand/tokens.css (light)", () => {
    const css = readFileSync(
      fileURLToPath(new URL("../../brand/tokens.css", import.meta.url)),
      "utf8",
    );
    const light = css.split("}")[0]!;
    for (const [key, name] of Object.entries(TOKEN_SOURCE)) {
      const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(light);
      const parsed = m ? parseOklch(m[1]!) : null;
      expect(parsed, `--${name} missing from tokens.css`).not.toBeNull();
      expect(color[key as keyof typeof color], `--${name}`).toBe(oklchToHex(...parsed!));
    }
  });

  it("match @academorix/brand/tokens.css (dark)", () => {
    const css = readFileSync(
      fileURLToPath(new URL("../../brand/tokens.css", import.meta.url)),
      "utf8",
    );
    const block = css.split('[data-theme="dark"] {')[1]!.split("}")[0]!;
    for (const [key, name] of Object.entries(DARK_TOKEN_SOURCE)) {
      const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(block);
      const parsed = m ? parseOklch(m[1]!) : null;
      expect(parsed, `--${name} missing from the dark theme`).not.toBeNull();
      expect(dark[key as keyof typeof dark], `--${name}`).toBe(oklchToHex(...parsed!));
    }
  });
});

const names = Object.keys(EMAIL_TEMPLATES) as EmailTemplateName[];
const preview = <K extends EmailTemplateName>(name: K) =>
  EMAIL_TEMPLATES[name].PreviewProps as EmailTemplates[K];

/** Academorix's own mail: no academy frame, no "Sent for" signature. */
const PLATFORM: EmailTemplateName[] = [
  "verify-email",
  "magic-link",
  "one-time-code",
  "operator-sign-in",
  "academy-invite",
  "account-exists",
  "reset-password",
  "new-sign-in",
  "sign-in-attempts",
  "factor-changed",
  "password-breached",
  "password-changed",
  "domain-status",
  "trial-reminder",
  "academy-welcome",
  "data-export-ready",
  "lead-received",
  "lead-acknowledged",
];

describe("templates", () => {
  it("every template has preview props", () => {
    expect(names.filter((name) => !preview(name))).toEqual([]);
  });

  for (const name of names) {
    for (const locale of EMAIL_LOCALES) {
      it(`renders ${name} in ${locale}`, async () => {
        const out = await renderEmail(name, { ...preview(name), locale } as never);
        expect(out.subject.length).toBeGreaterThan(3);
        expect(out.html).toContain("<!DOCTYPE html");
        expect(out.html).not.toMatch(/oklch\(/);
        expect(out.text.length).toBeGreaterThan(20);
        expect(out.html).toContain(`lang="${locale}"`);
        expect(out.html).toContain(`dir="${isRtl(locale) ? "rtl" : "ltr"}"`);
      });
    }

    it(`${name} in Arabic carries no English frame copy`, async () => {
      const out = await renderEmail(name, { ...preview(name), locale: "ar" } as never);
      expect(out.html).toMatch(/[\u0600-\u06FF]/);
      expect(out.html).not.toContain("Manage notifications");
      expect(out.html).not.toContain("Sent for");
    });

    it(`${name} uses the ${PLATFORM.includes(name) ? "Academorix" : "academy"} frame`, async () => {
      const out = await renderEmail(name, preview(name));
      const platform = PLATFORM.includes(name);
      // Academorix's header carries the app icon; an academy's its crest and name. No band.
      expect(out.html.includes(ACADEMORIX_ICON)).toBe(platform);
      expect(out.html).not.toContain("wordmark-");
      expect(out.html).not.toContain("ax-header");
      // An academy's mail signs off in words.
      expect(out.text.includes("by ACADEMORIX")).toBe(!platform);
    });
  }

  it("every language has its own subject (ACA-2072: no table falls back to English)", async () => {
    const untranslated: string[] = [];
    for (const name of names) {
      if (name === "announcement" || name === "report-digest" || name === "marketing-campaign")
        continue;
      const en = await renderEmail(name, { ...preview(name), locale: "en" } as never);
      for (const locale of EMAIL_LOCALES) {
        if (locale === "en") continue;
        const out = await renderEmail(name, { ...preview(name), locale } as never);
        if (out.subject === en.subject) untranslated.push(`${name}:${locale}`);
      }
    }
    expect(untranslated).toEqual([]);
  });

  it("the frame speaks every language (no English footer outside en)", async () => {
    for (const locale of EMAIL_LOCALES) {
      if (locale === "en") continue;
      const out = await renderEmail("pickup-notice", { ...preview("pickup-notice"), locale });
      expect(out.html, locale).not.toContain("Sent for");
      expect(out.html, locale).not.toContain("Button not working?");
    }
  });

  it("Arabic subjects are translated (where the subject isn't the sender's own words)", async () => {
    const untranslated: string[] = [];
    for (const name of names) {
      if (name === "announcement" || name === "report-digest" || name === "marketing-campaign")
        continue;
      const en = await renderEmail(name, { ...preview(name), locale: "en" } as never);
      const ar = await renderEmail(name, { ...preview(name), locale: "ar" } as never);
      if (ar.subject === en.subject || !/[\u0600-\u06FF]/.test(ar.subject)) untranslated.push(name);
    }
    expect(untranslated).toEqual([]);
  });

  it("mandatory templates explain instead of offering to unsubscribe", async () => {
    const pickup = await renderEmail("pickup-notice", preview("pickup-notice"));
    expect(pickup.html).toContain("can&#x27;t be turned off");
    expect(pickup.html).not.toContain("Manage notifications");
    const ann = await renderEmail("announcement", preview("announcement"));
    expect(ann.html).toContain("Manage notifications");
    const reset = await renderEmail("reset-password", preview("reset-password"));
    expect(reset.html).not.toContain("Manage notifications");
  });

  it("escapes user input", async () => {
    const evil = '<script>alert("x")</script><img src=x onerror=alert(1)>';
    const base = preview("announcement");
    const out = await renderEmail("announcement", {
      ...base,
      title: evil,
      body: evil,
      author: evil,
      academy: { name: evil },
    } satisfies AnnouncementEmailProps);
    expect(out.html).not.toContain("<script>");
    expect(out.html).not.toContain("<img src=x");
    expect(out.html).toContain("&lt;script&gt;");
    const lead = await renderEmail("lead-message", {
      ...preview("lead-message"),
      body: evil,
      recipientName: evil,
    });
    expect(lead.html).not.toContain("<script>");
    const received = await renderEmail("lead-received", {
      ...preview("lead-received"),
      form: evil,
      fields: [{ name: evil, value: evil }],
      replyTo: evil,
    });
    expect(received.html).not.toContain("<script>");
    expect(received.html).not.toContain("<img src=x");
  });

  it("lead-received lists every field and the reference", async () => {
    const p = preview("lead-received");
    const out = await renderEmail("lead-received", p);
    expect(out.subject).toBe(`Website lead: ${p.form} · ${p.reference}`);
    for (const f of p.fields) expect(out.text).toContain(f.value);
    expect(out.text).toContain(p.reference);
    expect(out.html).not.toContain("Manage notifications");
  });

  it("lead-acknowledged: a subject per kind in every language, the reference, no link or pixel (NL2)", async () => {
    const kinds = ["demo", "dpa", "beta", "waitlist"] as const;
    for (const locale of EMAIL_LOCALES) {
      const subjects = new Set<string>();
      for (const kind of kinds) {
        const out = await renderEmail("lead-acknowledged", { kind, reference: "a1b2c3d4", locale });
        subjects.add(out.subject);
        expect(out.text).toContain("a1b2c3d4");
        expect(out.subject).not.toContain("a1b2c3d4");
        // No button or tracked link in the body: the only links are the frame's privacy link.
        expect(out.html).not.toMatch(
          /<a [^>]*href="(?!https:\/\/academorix\.com\/(ar\/)?legal\/privacy)/,
        );
        // No image but the app icon in the header (nothing that could act as a tracking pixel).
        const imgs = [...out.html.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]);
        expect(imgs).toEqual([ACADEMORIX_ICON]);
      }
      expect(subjects.size).toBe(kinds.length);
    }
    const en = await renderEmail("lead-acknowledged", {
      kind: "demo",
      reference: "r",
      locale: "en",
    });
    const ar = await renderEmail("lead-acknowledged", {
      kind: "demo",
      reference: "r",
      locale: "ar",
    });
    const ru = await renderEmail("lead-acknowledged", {
      kind: "demo",
      reference: "r",
      locale: "ru",
    });
    expect(en.subject).toBe("We've got your demo request");
    expect(ar.subject).toMatch(/[\u0600-\u06FF]/);
    expect(ru.subject).toMatch(/[\u0400-\u04FF]/);
    expect(ar.html).toContain('dir="rtl"');
  });

  it("account links appear in the HTML and the plain-text part", async () => {
    for (const name of ["verify-email", "magic-link", "reset-password"] as const) {
      const p = preview(name);
      const out = await renderEmail(name, p);
      expect(out.html).toContain(p.url);
      expect(out.text).toContain(p.url);
    }
  });

  it("account links take the academy frame only when one is passed (spec 057 V.14)", async () => {
    for (const name of ["verify-email", "magic-link", "reset-password"] as const) {
      const plain = await renderEmail(name, preview(name));
      expect(plain.html).not.toContain("Harbour Lions");
      const framed = await renderEmail(name, {
        ...preview(name),
        academy: { name: "Harbour Lions", logoUrl: null },
      });
      expect(framed.html).toContain("Harbour Lions");
      expect(framed.html).toContain(preview(name).url);
    }
  });

  it("emailLocale resolves ru-RU to ru", () => {
    expect(emailLocale("ru-RU")).toBe("ru");
    expect(emailLocale("ru")).toBe("ru");
    expect(emailLocale("RU")).toBe("ru");
  });

  it("emailLocale resolves the fifteen languages and their regional tags, English otherwise", () => {
    for (const l of EMAIL_LOCALES) expect(emailLocale(l), l).toBe(l);
    expect(emailLocale("ZH-cn")).toBe("zh-Hans");
    expect(emailLocale("zh_TW")).toBe("zh-Hans");
    expect(emailLocale("pt-PT")).toBe("pt-BR");
    expect(emailLocale("tl")).toBe("fil");
    expect(emailLocale("ur-PK")).toBe("ur");
    expect(emailLocale("fa-IR")).toBe("fa");
    expect(emailLocale("fi")).toBe("en");
    expect(emailLocale("")).toBe("en");
    expect(emailLocale(null)).toBe("en");
  });

  it("Arabic, Urdu and Persian read right to left; the other twelve left to right", () => {
    expect(EMAIL_LOCALES.filter((l) => isRtl(l))).toEqual(["ar", "ur", "fa"]);
    expect(isRtl(undefined)).toBe(false);
  });

  it("the one-time-code mail in each of the fifteen languages: its direction, its language tag and the code, English words until wave 9 fills words-15.ts", async () => {
    const en = await renderEmail("one-time-code", {
      ...preview("one-time-code"),
      locale: "en",
    } as never);
    for (const locale of EMAIL_LOCALES) {
      const out = await renderEmail("one-time-code", {
        ...preview("one-time-code"),
        locale,
      } as never);
      expect(out.html, locale).toContain(`lang="${locale}"`);
      expect(out.html, locale).toContain(`dir="${isRtl(locale) ? "rtl" : "ltr"}"`);
      expect(out.subject, locale).toContain("123456");
      expect(out.text, locale).toContain("123456");
      // The twelve new languages read English until their words are written (a word at a time):
      // for the three written by hand the subject differs from English, for the rest it is the same.
      const written = ["en", "ar", "ru"].includes(locale);
      expect(out.subject === en.subject, locale).toBe(locale === "en" || !written);
      expect(out.html.includes("the operating system for sports academies"), locale).toBe(
        locale === "en" || !written,
      );
    }
  });

  it("a word written in the table of the twelve languages wins over English, one word at a time", async () => {
    const { withBeta } = await import("./i18n");
    const t = withBeta(
      { en: { a: "A", b: "B" }, ar: { a: "ا", b: "ب" }, ru: { a: "А", b: "Б" } },
      { de: { a: "Ä" } },
    );
    expect(t("de")).toEqual({ a: "Ä", b: "B" });
    expect(t("hi")).toEqual({ a: "A", b: "B" });
    expect(t("ar")).toEqual({ a: "ا", b: "ب" });
    expect(t()).toEqual({ a: "A", b: "B" });
  });

  it("reset-password email in Russian contains Cyrillic and is LTR", async () => {
    const out = await renderEmail("reset-password", {
      ...preview("reset-password"),
      locale: "ru",
    });
    expect(out.html).toMatch(/[\u0400-\u04FF]/);
    expect(out.html).toContain('lang="ru"');
    expect(out.html).toContain('dir="ltr"');
    expect(out.html).not.toContain('dir="rtl"');
  });

  it("every marketing email carries its unsubscribe link, in English and Arabic (048 6.2)", async () => {
    const p = preview("marketing-campaign");
    for (const locale of EMAIL_LOCALES) {
      const out = await renderEmail("marketing-campaign", { ...p, locale });
      expect(out.html).toContain(p.unsubscribeUrl);
      expect(out.text).toContain(p.unsubscribeUrl);
      expect(out.subject).toBe(p.subject);
    }
  });

  it("marketing email with blocks renders heading, button href and image alt", async () => {
    const p = preview("marketing-campaign");
    const blockProps = {
      ...p,
      body: "",
      blocks: [
        { t: "heading" as const, text: "Welcome to our open day" },
        { t: "text" as const, text: "Join us this Saturday" },
        { t: "button" as const, label: "Book now", url: "https://example.com/book" },
        { t: "image" as const, url: "https://example.com/img.png", alt: "Taster session" },
      ],
    };
    const out = await renderEmail("marketing-campaign", blockProps);
    expect(out.html).toContain("Welcome to our open day");
    expect(out.html).toContain('href="https://example.com/book"');
    expect(out.html).toContain('alt="Taster session"');
    expect(out.html).toContain("Book now");
  });

  it("script tags in text blocks are escaped (no XSS)", async () => {
    const p = preview("marketing-campaign");
    const evil = '<script>alert("x")</script>';
    const blockProps = {
      ...p,
      body: "",
      blocks: [{ t: "text" as const, text: evil }],
    };
    const out = await renderEmail("marketing-campaign", blockProps);
    expect(out.html).not.toContain("<script>");
    expect(out.html).toContain("&lt;script&gt;");
  });

  it("blocks and plain body both carry the unsubscribe link", async () => {
    const p = preview("marketing-campaign");
    // Plain body
    const plain = await renderEmail("marketing-campaign", { ...p, blocks: null });
    expect(plain.html).toContain(p.unsubscribeUrl);
    // Blocks
    const withBlocks = await renderEmail("marketing-campaign", {
      ...p,
      body: "",
      blocks: [{ t: "text" as const, text: "Hello" }],
    });
    expect(withBlocks.html).toContain(p.unsubscribeUrl);
  });

  it("rendering the same props twice yields identical HTML (preview equals send)", async () => {
    const p = preview("marketing-campaign");
    const blockProps = {
      ...p,
      body: "",
      blocks: [
        { t: "heading" as const, text: "Test" },
        { t: "divider" as const },
        { t: "text" as const, text: "Content" },
      ],
    };
    const first = await renderEmail("marketing-campaign", blockProps);
    const second = await renderEmail("marketing-campaign", blockProps);
    expect(first.html).toBe(second.html);
    expect(first.text).toBe(second.text);
  });

  it("the incident report never names the child", async () => {
    const out = await renderEmail("incident-report", preview("incident-report"));
    expect(Object.keys(preview("incident-report"))).not.toContain("athleteName");
    expect(out.text).toContain("details are only in the app");
  });

  it("the staff incident notice says only that an incident was reported, in every language", async () => {
    const base = preview("staff-notice");
    for (const locale of EMAIL_LOCALES) {
      const out = await renderEmail("staff-notice", {
        ...base,
        kind: "incident_reported_staff",
        locale,
      });
      // No child, athlete, session title, venue or detail: the props have nowhere to carry one.
      expect(out.html + out.text + out.subject).not.toMatch(
        /athlete|child|ath_|first aid|concussion/i,
      );
      expect(out.text).toContain(base.url);
      // Mandatory: no "manage notifications" link on a notice that can't be turned off.
      expect(out.html).not.toContain("/notifications/preferences");
    }
    const en = await renderEmail("staff-notice", { ...base, kind: "incident_reported_staff" });
    expect(en.subject).toBe("An incident was reported for a session");
  });

  it("the new-message email carries no sender, subject, text or attachment name", async () => {
    const base = preview("new-message");
    expect(Object.keys(base).sort()).toEqual(
      ["academy", "preferencesUrl", "recipientFirstName", "url"].sort(),
    );
    for (const locale of EMAIL_LOCALES) {
      const out = await renderEmail("new-message", { ...base, locale });
      expect(out.subject).toContain(base.academy.name);
      expect(out.text).toContain(base.url);
    }
  });

  it("the registration notice names no child, gives no reason and links nowhere (the guardian may have no account)", async () => {
    const base = preview("registration-notice");
    expect(Object.keys(base).sort()).toEqual(["academy", "kind", "recipientFirstName"]);
    for (const kind of ["received", "declined"] as const)
      for (const locale of EMAIL_LOCALES) {
        const out = await renderEmail("registration-notice", { ...base, kind, locale });
        expect(out.html).not.toContain("console.academorix.com");
        expect(out.subject).toContain(base.academy.name);
        expect(out.text).toContain(base.recipientFirstName);
        // Without a name (an unverified address) the greeting is generic and nothing is blank.
        const plain = await renderEmail("registration-notice", {
          ...base,
          kind,
          locale,
          recipientFirstName: null,
        });
        expect(plain.text).not.toContain(base.recipientFirstName);
        expect(plain.text).not.toMatch(/undefined|null|, ,/);
      }
  });

  it("the suspension notice shows the cancelled count only when there is one", async () => {
    const base = preview("membership-suspended");
    const some = await renderEmail("membership-suspended", { ...base, bookingsCancelled: 3 });
    expect(some.text).toMatch(/Booked sessions cancelled/);
    const none = await renderEmail("membership-suspended", { ...base, bookingsCancelled: 0 });
    expect(none.text).not.toMatch(/Booked sessions cancelled/);
    expect(some.html).not.toContain("/notifications/preferences");
  });

  it("the academy welcome links the three next steps and the console", async () => {
    const base = preview("academy-welcome");
    for (const locale of EMAIL_LOCALES) {
      const out = await renderEmail("academy-welcome", { ...base, locale });
      for (const url of [base.consoleUrl, base.setupUrl, base.importUrl, base.inviteStaffUrl])
        expect(out.html).toContain(url);
      expect(out.subject).toContain(base.academyName);
    }
  });

  it("academy-welcome (ACA-2135): a founding academy is told its free months and their end, never the 15-day trial", async () => {
    const base = preview("academy-welcome");
    const founding = {
      en: { on: "20 November 2027", says: /founding academy: free until 20 November 2027/ },
      ar: { on: "٢٠ نوفمبر ٢٠٢٧", says: /أكاديمية مؤسِّسة: مجاناً حتى ٢٠ نوفمبر ٢٠٢٧/ },
      ru: { on: "20 ноября 2027 г.", says: /академия-основатель: бесплатно до 20 ноября 2027 г\./ },
    } as const;
    // The three locales with their own welcome copy (the others read the English copy).
    for (const locale of ["en", "ar", "ru"] as const) {
      const f = await renderEmail("academy-welcome", {
        ...base,
        locale,
        foundingEndsOn: founding[locale].on,
      });
      const flat = (v: string) => v.replace(/\s+/g, " ");
      expect(flat(f.text)).toMatch(founding[locale].says);
      expect(flat(f.text)).not.toMatch(/15-day|15-дневный|١٥ يوماً/);
      const standard = await renderEmail("academy-welcome", { ...base, locale });
      expect(flat(standard.text)).toMatch(/15-day|15-дневный|١٥ يوماً/);
      expect(flat(standard.text)).not.toMatch(/founding|مؤسِّسة|основатель/);
    }
  });

  it("the event notice renders every kind in every language, with no blanks and no child", async () => {
    const base = preview("event-notice");
    expect(Object.keys(base).sort()).toEqual(
      ["academy", "detail", "kind", "recipientFirstName", "url"].sort(),
    );
    for (const kind of EVENT_NOTICE_KINDS)
      for (const locale of EMAIL_LOCALES) {
        const out = await renderEmail("event-notice", { ...base, kind, locale });
        expect(out.subject.length).toBeGreaterThan(3);
        expect(out.text).not.toMatch(/undefined|null|\[object/);
        expect(out.html + out.text).not.toMatch(/ath_|athlete|child/i);
        // No detail and no name: nothing is left blank.
        const bare = await renderEmail("event-notice", {
          academy: null,
          kind,
          locale,
          recipientFirstName: null,
        });
        expect(bare.text).not.toMatch(/undefined|null|, ,/);
      }
  });

  it("a safeguarding notice says only its kind: no child, no detail, no way to turn it off", async () => {
    const base = preview("staff-notice");
    expect(Object.keys(base).sort()).toEqual(["academy", "kind", "recipientFirstName", "url"]);
    expect([...SAFEGUARDING_NOTICE_KINDS].sort()).toEqual([
      "concern_raised",
      "concern_update",
      "emergency_alert",
      "late_pickup",
      "pickup_blocked",
      "welfare_check",
    ]);
    const subjects = new Set<string>();
    for (const kind of SAFEGUARDING_NOTICE_KINDS)
      for (const locale of EMAIL_LOCALES) {
        const out = await renderEmail("staff-notice", {
          ...base,
          kind,
          locale,
          preferencesUrl: "https://console.academorix.com/notifications/preferences",
        });
        subjects.add(`${locale}:${out.subject}`);
        // The props have nowhere to carry a name, a time, a count or the alert's text.
        expect(out.html + out.text + out.subject).not.toMatch(
          /athlete|child|ath_|undefined|\[object/i,
        );
        expect(out.text).toContain(base.url);
        expect(out.text).toContain(base.academy.name);
        // Mandatory: never a "manage notifications" link, even when one is passed.
        expect(out.html).not.toContain("/notifications/preferences");
      }
    expect(subjects.size).toBe(SAFEGUARDING_NOTICE_KINDS.length * EMAIL_LOCALES.length);
    const en = await renderEmail("staff-notice", { ...base, kind: "pickup_blocked" });
    expect(en.subject).toBe("A pickup was stopped");
    expect(en.text).toContain("can't be turned off");
  });

  it("the staff notice covers approvals and expenses without detail", async () => {
    const base = preview("staff-notice");
    for (const kind of ["approval_requested", "expense_submitted"] as const)
      for (const locale of EMAIL_LOCALES) {
        const out = await renderEmail("staff-notice", { ...base, kind, locale });
        expect(out.text).toContain(base.url);
        expect(out.html + out.text).not.toMatch(/athlete|child|ath_/i);
      }
  });
});

describe("links and names", () => {
  it("the fallback link is the host and path, never the raw token URL (#14) or the button again", async () => {
    const p = preview("staff-invite");
    const { html, text } = await renderEmail("staff-invite", p);
    expect(html).toContain("Button not working? Open");
    expect(html).toMatch(/dir="ltr"[^>]*>console\.academorix\.com\/invite\/accept<\/a>/);
    expect(html).not.toContain(`>${p.acceptUrl}<`);
    expect(html).not.toMatch(/<a [^>]*>[^<]*token=/);
    // The button's words appear once: on the button.
    expect(html.match(/>Accept the invite</g)).toHaveLength(1);
    expect(html).not.toMatch(/utm_/);
    // The plain-text part still spells the address out.
    expect(text).toContain(p.acceptUrl);
  });

  it("the fallback link shows only words of the path: no token, query or fragment", () => {
    expect(shortLink("https://ops.academorix.com/sign-in/link#t=abc")).toBe(
      "ops.academorix.com/sign-in/link",
    );
    expect(shortLink("https://api.academorix.com/api/auth/magic-link/verify?token=x")).toBe(
      "api.academorix.com/api/auth/magic-link/verify",
    );
    expect(shortLink("https://www.academorix.com/join/Xk29fQ7aLm")).toBe("academorix.com/join/…");
    expect(shortLink("https://academorix.com/join/0f3e9a1b2c4d")).toBe("academorix.com/join/…");
    expect(shortLink("https://console.academorix.com/")).toBe("console.academorix.com");
    expect(shortLink("mailto:a@b.c")).toBeNull();
    expect(shortLink("not a url")).toBeNull();
  });

  it("an inviter without a name is someone at the academy, never part of their address", async () => {
    const p = preview("staff-invite");
    for (const inviterName of [null, "", "akouta66+oryxtest", "reem.aziz", "reem@example.com"]) {
      const out = await renderEmail("staff-invite", { ...p, inviterName });
      expect(out.subject).toBe(
        `Someone at ${p.academy.name} invited you to join ${p.academy.name} on Academorix`,
      );
      for (const part of [out.html, out.text]) {
        expect(part).toContain(`Someone at ${p.academy.name} invited you`);
        expect(part.includes(inviterName || "no name given")).toBe(false);
      }
    }
    const ar = await renderEmail("staff-invite", { ...p, inviterName: null, locale: "ar" });
    expect(ar.html).not.toContain("Someone at");
    expect(ar.subject).toContain(`أحد أعضاء ${p.academy.name}`);
    const named = await renderEmail("staff-invite", p);
    expect(named.subject).toContain("Reem Aziz invited you");
  });

  it("a greeting never uses an address as a first name", async () => {
    const invite = await renderEmail("staff-invite", {
      ...preview("staff-invite"),
      inviteeFirstName: "omar77",
    });
    expect(invite.html).toContain("Hi,");
    expect(invite.html).not.toContain("omar77");
    const alert = await renderEmail("new-sign-in", {
      ...preview("new-sign-in"),
      firstName: "akouta66+oryxtest",
    });
    expect(alert.html).not.toContain("akouta66");
    const lead = await renderEmail("lead-message", {
      ...preview("lead-message"),
      senderName: "front.desk",
    });
    expect(lead.html).not.toContain("front.desk");
  });
});

describe("academy-invite", () => {
  it("carries the code in the body only, never in the subject, preview or markup", async () => {
    const p = { ...preview("academy-invite"), code: "sentinel-invite-ab12cd-never-printed" };
    for (const locale of EMAIL_LOCALES) {
      const mail = await renderEmail("academy-invite", { ...p, locale });
      expect(mail.subject).not.toContain(p.code);
      expect(mail.html).toContain(p.code);
      expect(mail.text).toContain(p.code);
      expect(mail.text).toContain(p.signUpUrl);
      expect(mail.text).toContain(p.expiresOn);
      const ld = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(mail.html)![1]!;
      expect(ld).not.toContain(p.code);
    }
    expect((await renderEmail("academy-invite", p)).subject).toBe(
      "You're invited to set up your academy on Academorix",
    );
  });
});

describe("one-time-code", () => {
  it("puts the code in the subject and on the first line of the plain text", async () => {
    const mail = await renderEmail("one-time-code", { code: "482913" });
    expect(mail.subject).toContain("482913");
    expect(mail.text.trim().startsWith("482913")).toBe(true);
  });

  it("formats the SMS for domain-bound autofill", () => {
    expect(otpSmsBody("482913").split("\n").pop()).toBe("@academorix.com #482913");
  });
});

describe("email markup (BL 11.12)", () => {
  const withMarkup: EmailTemplateName[] = [
    "payment-due",
    "session-change",
    "document-request",
    "family-invite",
    "staff-invite",
    "academy-invite",
  ];
  for (const name of withMarkup) {
    it(`${name} carries a ViewAction in the html, not the text`, async () => {
      const out = await renderEmail(name, preview(name) as never);
      const m = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(out.html);
      expect(m, "json-ld missing").not.toBeNull();
      const data = JSON.parse(m![1]!);
      expect(data["@type"]).toBe("EmailMessage");
      expect(data.potentialAction["@type"]).toBe("ViewAction");
      expect(data.potentialAction.url).toMatch(/^https:\/\//);
      expect(out.text).not.toContain("EmailMessage");
    });
  }
});

describe("staff invite with a custom role", () => {
  it("names the custom role, never 'undefined', in every language", async () => {
    for (const locale of ["en", "ar", "ru"] as const) {
      const out = await renderEmail("staff-invite", {
        ...preview("staff-invite"),
        role: "custom:rol_x" as never,
        roleName: "Camp coordinator",
        locale,
      });
      expect(out.html).toContain("Camp coordinator");
      expect(out.html).not.toContain("undefined");
      expect(out.text).not.toContain("undefined");
    }
  });
});
