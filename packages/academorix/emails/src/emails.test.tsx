import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  EMAIL_LOCALES,
  EVENT_NOTICE_KINDS,
  EMAIL_TEMPLATES,
  emailLocale,
  otpSmsBody,
  renderEmail,
  type AnnouncementEmailProps,
  type EmailTemplateName,
  type EmailTemplates,
} from "./index";
import { oklchToHex, parseOklch } from "./oklch";
import { color, TOKEN_SOURCE } from "./tokens";
import { DARK_HOOK, DARK_MODE_CSS } from "./components/dark-mode";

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
});

const names = Object.keys(EMAIL_TEMPLATES) as EmailTemplateName[];
const preview = <K extends EmailTemplateName>(name: K) =>
  EMAIL_TEMPLATES[name].PreviewProps as EmailTemplates[K];

/** Academorix's own mail: no academy frame, no "Powered by". */
const PLATFORM: EmailTemplateName[] = [
  "verify-email",
  "magic-link",
  "one-time-code",
  "academy-invite",
  "account-exists",
  "reset-password",
  "new-sign-in",
  "sign-in-attempts",
  "factor-changed",
  "password-breached",
  "password-changed",
  "trial-reminder",
  "academy-welcome",
  "data-export-ready",
  "lead-received",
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
        expect(out.html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
      });
    }

    it(`${name} in Arabic carries no English frame copy`, async () => {
      const out = await renderEmail(name, { ...preview(name), locale: "ar" } as never);
      expect(out.html).toMatch(/[\u0600-\u06FF]/);
      expect(out.html).not.toContain("Manage notifications");
      expect(out.html).not.toContain("Powered by");
      expect(out.html).not.toContain("Sent by Academorix");
    });

    it(`${name} uses the ${PLATFORM.includes(name) ? "Academorix" : "academy"} frame`, async () => {
      const out = await renderEmail(name, preview(name));
      const platform = PLATFORM.includes(name);
      expect(out.html.includes("wordmark-en-dark-2x.png")).toBe(platform);
      expect(out.html.includes("wordmark-en-light-2x.png")).toBe(!platform);
      expect(out.html.includes("Sent by Academorix on behalf of")).toBe(!platform);
    });
  }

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

describe("dark mode (Outlook recolouring)", () => {
  it("every template locks the light scheme and carries the Outlook overrides", async () => {
    for (const name of names) {
      const { html } = await renderEmail(name, preview(name));
      expect(html, name).toContain('<meta name="color-scheme" content="light only"');
      expect(html, name).toContain('<meta name="supported-color-schemes" content="light only"');
      expect(html, name).toContain(":root { color-scheme: light only;");
      expect(html, name).toContain(`[data-ogsb] .${DARK_HOOK.header}`);
      expect(html, name).toContain(`[data-ogsc] .${DARK_HOOK.headerText}`);
      // The header band keeps the night ground even where background-color is rewritten.
      expect(html, name).toContain(`class="${DARK_HOOK.header}"`);
      expect(html, name).toContain(`linear-gradient(${color.night}, ${color.night})`);
    }
  });

  it("the volt button keeps its colours in Outlook's dark mode", async () => {
    const { html } = await renderEmail("verify-email", preview("verify-email"));
    expect(html).toContain(
      `[data-ogsb] .${DARK_HOOK.cta} { background-color: ${color.volt} !important`,
    );
    expect(html).toContain(`[data-ogsc] .${DARK_HOOK.cta} { color: ${color.graphite} !important`);
    // #13: a plain fill, so Zoho / Gmail-style recolouring rewrites fill and label together
    // (a gradient ground kept the lime while the label turned light).
    expect(html).not.toMatch(
      new RegExp(`class="${DARK_HOOK.cta}"[^>]*linear-gradient\\(${color.volt}`),
    );
  });

  it("academy mail: the header name keeps its fill colour and the wordmark sits on a paper chip (#13)", async () => {
    const { html } = await renderEmail("staff-invite", preview("staff-invite"));
    expect(html).toContain(`-webkit-text-fill-color:${color.chalk}`);
    expect(html).toMatch(
      new RegExp(
        `linear-gradient\\(${color.paper}, ${color.paper}\\)[^>]*>\\s*<img[^>]*wordmark-en-light`,
      ),
    );
  });

  it("a light-backgrounds logo gets a white tile on the dark band, a dark-backgrounds one none (#16)", async () => {
    const base = preview("staff-invite");
    const onLight = await renderEmail("staff-invite", {
      ...base,
      academy: { name: "Elite", logoUrl: "https://x/l.png" },
    });
    expect(onLight.html).toMatch(
      /src="https:\/\/x\/l.png"[^>]*linear-gradient\(#ffffff, #ffffff\)/,
    );
    const onDark = await renderEmail("staff-invite", {
      ...base,
      academy: { name: "Elite", logoUrl: "https://x/d.png", logoOn: "dark" },
    });
    expect(onDark.html).not.toMatch(/src="https:\/\/x\/d.png"[^>]*linear-gradient\(#ffffff/);
  });

  it("the fallback link reads as words, never the raw token URL (#14)", async () => {
    const p = preview("staff-invite");
    const { html, text } = await renderEmail("staff-invite", p);
    expect(html).toContain(">Accept the invite</a>");
    expect(html).not.toContain(`>${p.acceptUrl}<`);
    expect(html).not.toMatch(/utm_/);
    // The plain-text part still spells the address out.
    expect(text).toContain(p.acceptUrl);
  });

  it("the overrides are static CSS (no template value reaches the style sheet)", () => {
    expect(DARK_MODE_CSS).not.toMatch(/[<>]/);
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
