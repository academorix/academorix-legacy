import { newPublicId } from "@academorix/db";
import { formatMoney } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { envConfig } from "#lib/env-config";
import {
  applyDigits,
  APP_URL,
  campaignBlocks,
  emailFor,
  invoicePdfRequest,
  NO_EMAIL_OVERRIDE,
  notificationLink,
  sessionIcs,
} from "../services/core.service";
import { checkSave } from "../actions/copy-api.action";
import { overrideEmailSender, type EmailInput } from "../services/channels.service";
import { onLeadMessage } from "../listeners/lead-messages.listener";
import { NOTIFICATION_TEMPLATES } from "../functions/templates.function";

/*
 * Notification → email: every catalog kind that emails renders its own branded template, in the
 * recipient's language; safeguarding incident emails never carry the child's name; the CRM
 * "message leads" subscriber renders the lead-message template and (without ResendApiKey, as in
 * every test) skips delivery rather than failing.
 */

const academy = { name: "Elite Sports Academy", logoUrl: null };
const en = { name: "Sara Haddad", locale: "en" as const };
const ar = { name: "سارة حداد", locale: "ar" as const };

const note = (
  key: string,
  data: Record<string, unknown>,
  over: { title?: string; body?: string } = {},
) => {
  const [category, kind] = key.split(".") as [string, string];
  return {
    category,
    kind,
    title: over.title ?? "Title",
    body: over.body ?? "Body",
    data,
    deepLink: { mobile: "/notifications", console: "/notifications" },
  } as unknown as Parameters<typeof emailFor>[0];
};

describe("notificationLink (row 11.21)", () => {
  it("sends the app's pay and sign routes on the site host, everything else on the console", () => {
    const site = envConfig().siteUrl;
    expect(notificationLink("/pay/inv_1")).toBe(`${site}/pay/inv_1`);
    expect(notificationLink("/documents/sign/sgr_1")).toBe(`${site}/documents/sign/sgr_1`);
    expect(notificationLink("/invoices/inv_1")).toBe(`${APP_URL}/invoices/inv_1`);
    expect(notificationLink("/notifications")).toBe(`${APP_URL}/notifications`);
  });

  it("puts the invoice pay link and the sign link in the emails", async () => {
    const site = envConfig().siteUrl;
    const due = await emailFor(
      {
        ...note("payments.payment_due", {
          invoiceId: "inv_7",
          number: "INV-7",
          amountMinor: 45_000,
          currency: "AED",
          dueOn: "2026-11-01",
        }),
        deepLink: { mobile: "/invoices/inv_7", console: "/invoices/inv_7" },
      },
      academy,
      en,
    );
    expect(due.html).toContain(`${site}/pay/inv_7`);
    // A reminder's hosted pay link (row 2.59) wins, so a payer without the app can pay.
    const hosted = `${site}/pay/${"a".repeat(43)}`;
    const reminder = await emailFor(
      {
        ...note("payments.payment_due", {
          invoiceId: "inv_7",
          amountMinor: 45_000,
          currency: "AED",
          dueOn: "2026-11-01",
        }),
        deepLink: { mobile: "/invoices/inv_7", console: "/invoices/inv_7" },
      },
      academy,
      en,
      hosted,
    );
    expect(reminder.html).toContain(hosted);
    expect(reminder.html).not.toContain(`${site}/pay/inv_7`);
    const sign = await emailFor(
      {
        ...note("documents.signature_requested", {
          requestId: "sgr_1",
          athleteFirstName: "Adam",
          documentLabel: "Photo consent",
        }),
        deepLink: { mobile: "/documents/sign/sgr_1", console: "/people/documents?tab=signatures" },
      },
      academy,
      en,
    );
    expect(sign.html).toContain(`${site}/documents/sign/sgr_1`);
  });
});

describe("emailFor", () => {
  it("renders a receipt for a payment, a refund decision and a wallet credit", async () => {
    const paid = await emailFor(
      note("payments.payment_received", { number: "INV-7", amountMinor: 45_000, currency: "AED" }),
      academy,
      en,
    );
    expect(paid.subject).toBe(
      `Receipt: ${formatMoney({ amountMinor: 45_000, currency: "AED" })} for INV-7`,
    );
    const declined = await emailFor(
      note("payments.refund_decided", {
        refundId: "rfd_1",
        approved: false,
        amountMinor: 1000,
        currency: "AED",
      }),
      academy,
      en,
    );
    expect(declined.subject).toContain("Update on your refund");
    const credit = await emailFor(
      note("payments.wallet_credit_added", {
        amountMinor: 5000,
        currency: "AED",
        reason: "Goodwill",
      }),
      academy,
      ar,
    );
    expect(credit.html).toContain('dir="rtl"');
    expect(credit.text).toContain("Goodwill");
  });

  it("a due-soon reminder shows the due date; an overdue one shows the Pay by day (review L3)", async () => {
    const base = {
      number: "INV-9",
      invoiceId: newPublicId("invoice"),
      amountMinor: 45_000,
      currency: "AED",
      dueOn: "2026-12-01",
      payBy: "2026-12-08",
    };
    const soon = await emailFor(
      note("payments.payment_due", { ...base, phase: "soon" }),
      academy,
      en,
    );
    const late = await emailFor(
      note("payments.payment_due", { ...base, phase: "overdue" }),
      academy,
      en,
    );
    const shown = (t: string) => (t.match(/(\d{1,2}) Dec/) ?? [])[1];
    expect(shown(soon.text)).toBe("1");
    expect(soon.text).not.toMatch(/8 Dec/);
    expect(shown(late.text)).toBe("8");
  });

  it("renders document requests, the pickup notice and the trial reminder in Arabic", async () => {
    const doc = await emailFor(
      note("documents.signature_requested", {
        requestId: "sig_1",
        athleteId: "ath_1",
        athleteFirstName: "Adam",
        documentLabel: "Photo consent",
        dueOn: "2026-10-20",
      }),
      academy,
      ar,
    );
    expect(doc.subject).toBe("يُرجى التوقيع: Photo consent");
    const pickup = await emailFor(
      note("safeguarding.pickup_notice", {
        athleteId: "ath_1",
        athleteFirstName: "Layla",
        pickupBy: "Grandpa Khalid",
        at: "2026-10-03T14:04:00Z",
        localTime: "18:04",
      }),
      academy,
      en,
    );
    expect(pickup.subject).toBe("Layla was collected at 18:04");
    expect(pickup.html).not.toContain("Manage notifications"); // mandatory
    const trial = await emailFor(
      note("account.trial_reminder", { day: 10, daysLeft: 5, trialEndsAt: "2026-10-08T00:00:00Z" }),
      academy,
      ar,
    );
    expect(trial.subject).toContain("Academorix");
    expect(trial.html).toContain("https://academorix.com/apple-touch-icon.png"); // Academorix's own frame: the app icon
  });

  it("never puts the child's name or the report into an incident email", async () => {
    const out = await emailFor(
      note(
        "safeguarding.incident_reported",
        { incidentId: "inc_1", athleteId: "ath_1" },
        { title: "Incident report for Omar", body: "Omar fell during the drill" },
      ),
      academy,
      en,
    );
    expect(out.subject).toBe("An incident report needs your sign-off");
    expect(out.html).not.toContain("Omar");
    expect(out.text).not.toContain("Omar");
    expect(out.text).not.toContain("drill");
  });

  it("a new-message email says only that a message is waiting: no sender, subject, text or file name", async () => {
    for (const kind of ["messages.message", "messages.mention"]) {
      for (const locale of ["en", "ar", "ru"] as const) {
        const out = await emailFor(
          note(
            kind,
            { threadId: "thr_1", fromName: "Coach Omar" },
            { title: "Coach Omar · Layla's knee", body: "Layla hurt her knee; see lineup.pdf" },
          ),
          academy,
          { name: "Sara Haddad", locale },
        );
        const all = `${out.subject}\n${out.html}\n${out.text}`;
        for (const secret of ["Omar", "Layla", "knee", "lineup", "pdf"])
          expect(all, `${kind} ${locale}`).not.toContain(secret);
        expect(all).toContain(academy.name);
      }
    }
  });

  it("a staff incident email says only that an incident was reported for a session", async () => {
    const out = await emailFor(
      note(
        "staff.incident_reported_staff",
        { incidentId: "inc_1" },
        { title: "Incident reported", body: "Open the app to read the report." },
      ),
      academy,
      en,
    );
    expect(out.subject).toBe("An incident was reported for a session");
    expect(out.html).toContain(`${APP_URL}/notifications`);
    expect(out.html).not.toContain("/notifications/preferences");
    expect(out.text).not.toMatch(/athlete|child|first aid|concussion/i);
  });

  it("a safeguarding email says only its kind: no child, no time, no count, no alert text", async () => {
    const cases: [string, Record<string, unknown>, { title: string; body: string }, string][] = [
      [
        "safeguarding.emergency_alert",
        { broadcastId: "brd_1", requiresAck: true },
        { title: "Lightning at Pitch 3", body: "Layla's group moves to the hall now." },
        "An emergency alert needs your attention",
      ],
      [
        "safeguarding.concern_raised",
        { caseId: "case_1", severity: "high" },
        { title: "Urgent concern raised", body: "A concern about Layla was raised." },
        "A safeguarding concern was raised",
      ],
      [
        "safeguarding.pickup_blocked",
        { athleteId: "ath_1", pickupEventId: "pke_1", at: "2026-11-11T14:05:00.000Z" },
        {
          title: "We stopped a pickup for Layla",
          body: "Layla is safe with the coach. Someone not on your pickup list tried to collect them at 18:05.",
        },
        "A pickup was stopped",
      ],
      [
        "safeguarding.late_pickup",
        { eventId: "evt_1", waiting: 3, endedAt: "2026-11-11T14:00:00.000Z", minutes: 20 },
        { title: "Still waiting for pickup", body: "3 children still waiting 20 minutes after." },
        "Pickup is running late after a session",
      ],
      [
        "safeguarding.welfare_check",
        { athleteId: "ath_1" },
        { title: "Welfare check for Layla", body: "Layla missed three sessions." },
        "A welfare check needs your attention",
      ],
      [
        "safeguarding.concern_update",
        { concernId: "case_1", athleteId: "" },
        { title: "A case was updated", body: "Layla's case has a new note." },
        "A safeguarding case was updated",
      ],
    ];
    for (const [key, data, copy, subject] of cases) {
      expect(NO_EMAIL_OVERRIDE.has(key), key).toBe(true);
      for (const who of [en, ar]) {
        const out = await emailFor(note(key, data, copy), academy, who);
        const all = `${out.subject}\n${out.html}\n${out.text}`;
        for (const secret of ["Layla", "Pitch 3", "18:05", "ath_1", "case_1", "20 minutes", "high"])
          expect(all, `${key} ${who.locale}`).not.toContain(secret);
        expect(all, key).toContain(academy.name);
        expect(out.html, key).not.toContain("/notifications/preferences");
        // Only the English subject is pinned; the Arabic one is translated.
        expect(out.subject).toBe(who.locale === "en" ? subject : out.subject);
      }
    }
  });

  it("the catalogue shows the safeguarding case update as always emailed, by the staff notice", () => {
    const row = NOTIFICATION_TEMPLATES.find((t) => t.key === "safeguarding.concern_update")!;
    expect(row.channels).toEqual(["in_app", "push", "email"]);
    expect(row.emailTemplate).toBe("staff-notice");
    expect(
      NOTIFICATION_TEMPLATES.find((t) => t.key === "payments.dispute_opened")!.channels,
    ).toContain("push");
  });

  it("an academy can't replace the message or incident email with its own wording", () => {
    for (const key of ["messages.message", "messages.mention", "staff.incident_reported_staff"]) {
      expect(NO_EMAIL_OVERRIDE.has(key)).toBe(true);
      expect(() =>
        checkSave({
          key,
          locale: "en",
          channel: "email",
          status: "published",
          subject: "Hi",
          body: "{{defaultBody}}",
        }),
      ).toThrow(/fixed/);
      // The push wording is still the academy's to change.
      expect(
        checkSave({ key, locale: "en", channel: "push", status: "draft", body: "New message" }),
      ).toMatchObject({ body: "New message" });
    }
  });

  it("a registration notice for staff links the console's registrations", async () => {
    const out = await emailFor(
      {
        ...note("staff.registration_submitted", { registrationId: "reg_1" }),
        deepLink: { mobile: "/notifications", console: "/enrollment/registrations" },
      },
      academy,
      en,
    );
    expect(out.subject).toBe("A new registration is waiting for review");
    expect(out.html).toContain(`${APP_URL}/enrollment/registrations`);
  });

  it("a suspension email links the unpaid invoice's pay screen and states the count", async () => {
    const site = envConfig().siteUrl;
    const out = await emailFor(
      note("payments.membership_suspended", {
        membershipId: "mem_1",
        invoiceId: "inv_9",
        bookingsCancelled: 2,
      }),
      academy,
      en,
    );
    expect(out.html).toContain(`${site}/pay/inv_9`);
    expect(out.text).toContain("Booked sessions cancelled");
  });

  it("falls back to the announcement template for kinds without their own", async () => {
    const out = await emailFor(
      note("progress.award_issued", {}, { title: "Player of the week", body: "Well done!" }),
      academy,
      en,
    );
    expect(out.subject).toBe("Player of the week");
  });

  it("renders a campaign's blocks, and falls back to the body when they are invalid (PR #700)", async () => {
    const blocks = JSON.stringify([
      { t: "heading", text: "Open day" },
      { t: "button", label: "Book", url: "https://example.com/book" },
    ]);
    const mail = await emailFor(
      note("marketing.promotion", { blocks }, { title: "Hi", body: "Plain body" }),
      academy,
      en,
    );
    expect(mail.html).toContain("Open day");
    expect(mail.html).toContain("https://example.com/book");
    const bad = JSON.stringify([{ t: "button", label: "x", url: "javascript:alert(1)" }]);
    expect(campaignBlocks(bad)).toBeNull();
    expect(campaignBlocks("not json")).toBeNull();
    const fallback = await emailFor(
      note("marketing.promotion", { blocks: bad }, { title: "Hi", body: "Plain body" }),
      academy,
      en,
    );
    expect(fallback.html).toContain("Plain body");
    expect(fallback.html).not.toContain("javascript:");
  });

  it("every catalog template name is a real email template", async () => {
    const { EMAIL_TEMPLATES } = await import("@academorix/emails");
    for (const t of NOTIFICATION_TEMPLATES)
      expect(t.emailTemplate === null || t.emailTemplate in EMAIL_TEMPLATES).toBe(true);
  });
});

describe("CRM lead messages", () => {
  const msg = (over: Record<string, unknown> = {}) => ({
    version: 1 as const,
    dedupeKey: `lead.message:${newPublicId("event")}`,
    tenantId: newPublicId("tenant"),
    purpose: "service" as const,
    channel: "email" as const,
    body: "Thanks for your interest.\n\nSee you Saturday.",
    recipients: [
      { leadId: "led_1", name: "Huda Saleh", email: "huda@example.test", phone: null },
      { leadId: "led_2", name: "No Email", email: null, phone: "+971500000000" },
    ],
    sentByUserId: newPublicId("user"),
    occurredAt: new Date().toISOString(),
    ...over,
  });

  it("emails each lead with an address (skipped without ResendApiKey), never one without", async () => {
    expect(await onLeadMessage(msg())).toEqual({ sent: 0, skipped: 2, failed: 0 });
  });

  it("puts the signed unsubscribe link in marketing mail and its List-Unsubscribe header", async () => {
    const url = "https://api.example.test/people/leads/unsubscribe/ten_a.led_1.sig";
    // The sender override is process-wide, and `encore test` delivers Pub/Sub: a lead message published by another
    // test can reach this handler while the override is installed (ACA-2238). So the test reads only the mail
    // sent to its own, unique address, never "the first mail sent" (the old `sent[0]`), and never clears the list.
    const email = `huda-${newPublicId("event")}@example.test`;
    const sent: EmailInput[] = [];
    overrideEmailSender(async (i) => {
      sent.push(i);
      return { status: "sent", providerRef: "re_test" };
    });
    const mine = (before: number) => sent.filter((i) => i.to === email).slice(before);
    try {
      const recipient = { leadId: "led_1", name: "Huda Saleh", email, phone: null };
      await onLeadMessage(
        msg({ purpose: "marketing", recipients: [{ ...recipient, unsubscribeUrl: url }] }),
      );
      const [marketing, ...extra] = mine(0);
      expect(extra).toEqual([]);
      // Academy mail: the sending-subdomain class (ACA-2163); dropping it falls back to the root.
      expect(marketing!.sender).toBe("academy");
      expect(marketing!.headers?.["List-Unsubscribe"]).toBe(`<${url}>`);
      expect(marketing!.html).toContain(url);
      // Service mail never carries it, even if a link was attached.
      await onLeadMessage(msg({ recipients: [{ ...recipient, unsubscribeUrl: url }] }));
      const [service, ...more] = mine(1);
      expect(more).toEqual([]);
      expect(service!.headers).toBeUndefined();
      expect(service!.sender).toBe("academy");
      expect(service!.html).not.toContain(url);
    } finally {
      overrideEmailSender(null);
    }
  });
});

describe("session .ics attachment (backlog 11.14)", () => {
  const data = {
    eventId: "evt_1",
    startsAt: "2026-10-12T13:00:00.000Z",
    endsAt: "2026-10-12T14:00:00.000Z",
    title: "U10 Training",
    venue: "Pitch 2",
  };
  const at = new Date("2026-10-10T08:00:00Z");

  it("attaches a PUBLISH ics for a moved session and CANCEL for a cancelled one", () => {
    const moved = sessionIcs(
      { category: "schedule", kind: "session_changed", data, createdAt: at },
      at,
    );
    const text = Buffer.from(moved!.content, "base64").toString();
    expect(text).toContain("METHOD:PUBLISH");
    expect(text).toContain("UID:evt_1@academorix.app");
    expect(text).toContain("LOCATION:Pitch 2");
    const gone = sessionIcs(
      { category: "schedule", kind: "session_cancelled", data, createdAt: at },
      at,
    );
    expect(Buffer.from(gone!.content, "base64").toString()).toContain("STATUS:CANCELLED");
  });

  it("attaches nothing for other kinds or events without times", () => {
    expect(
      sessionIcs({ category: "payments", kind: "payment_due", data, createdAt: at }, at),
    ).toBeNull();
    expect(
      sessionIcs(
        { category: "schedule", kind: "session_created", data: { eventId: "e" }, createdAt: at },
        at,
      ),
    ).toBeNull();
  });
});

describe("invoice PDF attachment (backlog 12.2)", () => {
  const issued = { category: "payments", kind: "invoice_issued", data: { invoiceId: "inv_1" } };

  it("asks for the Arabic PDF for an Arabic reader and English otherwise", () => {
    expect(invoicePdfRequest(issued, "ar")).toEqual({ invoiceId: "inv_1", lang: "ar" });
    expect(invoicePdfRequest(issued, "en")).toEqual({ invoiceId: "inv_1", lang: "en" });
    expect(invoicePdfRequest(issued, "ru")).toEqual({ invoiceId: "inv_1", lang: "en" });
  });

  it("attaches nothing to other kinds or without an invoice id", () => {
    expect(invoicePdfRequest({ ...issued, kind: "payment_due" }, "en")).toBeNull();
    expect(invoicePdfRequest({ ...issued, data: {} }, "en")).toBeNull();
  });
});

describe("recipient digits (spec 057 V.16)", () => {
  it("dates and amounts follow the recipient's digits, whatever the language", async () => {
    expect(applyDigits("1 Nov 2026 · AED 450", "arab")).toBe("١ Nov ٢٠٢٦ · AED ٤٥٠");
    expect(applyDigits("١ نوفمبر ٢٠٢٦", "latn")).toBe("1 نوفمبر 2026");
    const due = (digits: "latn" | "arab") =>
      emailFor(
        note("payments.payment_due", {
          invoiceId: "inv_8",
          number: "INV-8",
          amountMinor: 45_000,
          currency: "AED",
          dueOn: "2026-11-01",
        }),
        academy,
        { ...ar, digits },
      );
    expect((await due("latn")).html).not.toMatch(/[٠-٩]/);
    expect((await due("arab")).html).toMatch(/٤٥٠/);
  });
});

/*
 * Gmail highlights (ACA-2874): the payment emails carry a schema.org Invoice in the HTML head, built
 * from the notification's integer minor units and ISO currency (never the formatted string), and
 * nothing about the payer or the child.
 */
describe("emailFor: Invoice markup for Gmail", () => {
  const invoiceOf = (html: string): Record<string, unknown> | null => {
    for (const m of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
      const parsed: unknown = JSON.parse(m[1] ?? "null");
      if (typeof parsed === "object" && parsed !== null && "@type" in parsed) {
        if (parsed["@type"] === "Invoice") return { ...parsed };
      }
    }
    return null;
  };
  const priceOf = (invoice: Record<string, unknown> | null): unknown => {
    const total = invoice?.totalPaymentDue;
    return typeof total === "object" && total !== null && "price" in total ? total.price : null;
  };

  it("a payment reminder is a PaymentDue Invoice with the invoice's own due date, in every language", async () => {
    const data = {
      invoiceId: "inv_7",
      number: "INV-7",
      amountMinor: 45_000,
      currency: "AED",
      dueOn: "2026-12-01",
      payBy: "2026-12-08",
      phase: "overdue",
      athleteName: "Adam Al Mansoori",
    };
    const inEn = await emailFor(note("payments.payment_due", data), academy, en);
    const inAr = await emailFor(note("payments.payment_due", data), academy, ar);
    const invoice = invoiceOf(inEn.html);
    expect(invoice?.paymentStatus).toBe("PaymentDue");
    expect(invoice?.confirmationNumber).toBe("INV-7");
    expect(priceOf(invoice)).toBe("450.00");
    // The due date, not the "Pay by" day the visible text shows once overdue.
    expect(invoice?.paymentDueDate).toBe("2026-12-01");
    expect(invoiceOf(inAr.html)).toEqual(invoice);
    // Nothing of the child or the payer, and the plain text carries no markup.
    expect(inEn.html.match(/application\/ld\+json[^<]*/g)?.join("")).not.toMatch(
      /Adam|Sara|Haddad/,
    );
    expect(inEn.text).not.toMatch(/schema\.org|ld\+json|PriceSpecification/);
  });

  it("a failed charge is a PaymentDue Invoice for the amount due", async () => {
    const mail = await emailFor(
      note("payments.payment_failed", {
        invoiceId: "inv_7",
        number: "INV-7",
        amountMinor: 45_000,
        currency: "AED",
        dueOn: "2026-12-01",
      }),
      academy,
      en,
    );
    const invoice = invoiceOf(mail.html);
    expect(invoice?.paymentStatus).toBe("PaymentDue");
    expect(priceOf(invoice)).toBe("450.00");
    expect(invoice?.paymentDueDate).toBe("2026-12-01");
  });

  it("a receipt is PaymentComplete in full and PaymentDue for the balance after a part payment", async () => {
    const full = await emailFor(
      note("payments.payment_received", {
        number: "INV-7",
        amountMinor: 45_000,
        currency: "AED",
        dueOn: "2026-12-01",
      }),
      academy,
      en,
    );
    expect(invoiceOf(full.html)?.paymentStatus).toBe("PaymentComplete");
    expect(priceOf(invoiceOf(full.html))).toBe("450.00");
    const part = await emailFor(
      note("payments.payment_received", {
        number: "INV-7",
        amountMinor: 25_000,
        currency: "AED",
        balanceMinor: 20_000,
        dueOn: "2026-12-01",
      }),
      academy,
      en,
    );
    expect(invoiceOf(part.html)?.paymentStatus).toBe("PaymentDue");
    expect(priceOf(invoiceOf(part.html))).toBe("200.00");
  });

  it("writes a three-decimal currency by its own exponent", async () => {
    const mail = await emailFor(
      note("payments.payment_failed", {
        number: "INV-9",
        amountMinor: 12_345,
        currency: "KWD",
      }),
      academy,
      en,
    );
    expect(priceOf(invoiceOf(mail.html))).toBe("12.345");
  });

  it("sends no Invoice markup when the amount or currency is not on the notification, and none on a refund", async () => {
    const noCurrency = await emailFor(
      note("payments.payment_failed", { number: "INV-9", amountMinor: 45_000 }),
      academy,
      en,
    );
    expect(invoiceOf(noCurrency.html)).toBeNull();
    const refund = await emailFor(
      note("payments.refund_decided", { approved: true, amountMinor: 1_000, currency: "AED" }),
      academy,
      en,
    );
    expect(invoiceOf(refund.html)).toBeNull();
  });
});
