import { createHash } from "node:crypto";

import { withTenant } from "@academorix/db";
import type { SiteLocale } from "@academorix/domain";
import { emailLocale, renderEmail } from "@academorix/emails";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { iam, accounts as identity, scheduling, tenancy } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { sendEmail } from "../services/channels.service";
import { academyOf, APP_URL, emailAcademy, smsCallbackUrl } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { isE164 } from "../../providers/services/sms.service";
import { smsProvider } from "../../providers/functions/registry.function";
import { credentialsFor, loadSmsConfig } from "../services/sms-config.service";
import { emailSuppressed } from "../services/suppressions.service";

/*
 * Delivery for the academy websites' forms (sites revamp, plan sites-builder Stage 4 §9, canvas
 * SiteTrialBook step 4, SiteTrialCode, SiteTrialDone, EditorForms). Internal only; marketing calls
 * these with the tenant it resolved from the website host, never with client input.
 *
 *   siteFormSmsReady     whether the academy has a verified text message provider and which one
 *                        (EditorForms "Text messages not set up": codes then go by email only)
 *   siteFormCode         the 6-digit code by text message (the academy's verified provider) or by
 *                        email (the one-time-code mail), to an address typed on the public form
 *   siteFormCopy         the family's copy once the request is sent (academy frame, reply-to the
 *                        academy): "We have your trial request" / "Your free trial is booked"
 *   siteFormStaffNotice  the batched staff notice: a count and the kinds, never a name or a
 *                        child's detail ("No names or details in the email. Sign in to read them.")
 *   siteFormCoachEmail   an automatic website trial booking (SiteTrialInstant "Email the coach when
 *                        a trial is booked"): one email per booking to the session's coaches, with
 *                        the session and the reference only, never the family's name or details
 *
 * Family mail takes the same holds as `sendFamilyEmail`: an academy in sandbox or setup mode
 * reaches no family, and a suppressed address is never emailed again. Nothing here logs an
 * address, a number, a code or a body.
 */

/** Any of the fifteen site languages. The frame of the mail (and the text below) is written in English, Arabic and Russian; a family in another language gets the words marketing sends, in their language, in that frame. */
type Locale = SiteLocale;
type Result = { status: "sent" | "failed" | "bounced" | "skipped" };

/**
 * The text that carries a code when marketing sends none (it sends the catalogue's words in the
 * form's language, `smsText`): the three languages the service always had, English for the rest.
 */
const SMS_TEXT: Record<
  "en" | "ar" | "ru",
  (academy: string, code: string, minutes: number) => string
> = {
  en: (a, c, m) => `${c} is your code for ${a}. It works for ${m} minutes. Never share it.`,
  ar: (a, c, m) => `${c} هو رمزك لدى ${a}. يعمل لمدة ${m} دقائق. لا تشاركه مع أحد.`,
  ru: (a, c, m) => `${c} — ваш код для ${a}. Он действует ${m} минут. Никому его не сообщайте.`,
};

/** The code's text message (pure; exported for tests): marketing's words when sent, else the service's own. */
export function smsBody(
  locale: Locale,
  sent: string | undefined,
  academy: string,
  code: string,
  minutes: number,
): string {
  const t = sent?.trim();
  if (t && t.includes(code)) return t.slice(0, 300);
  const own =
    (SMS_TEXT as Record<string, (typeof SMS_TEXT)["en"] | undefined>)[locale] ?? SMS_TEXT.en;
  return own(academy, code, minutes);
}

async function held(tenantId: string): Promise<boolean> {
  const t = (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0];
  return !t || t.sandbox || t.setupMode;
}

async function familyEmail(
  tenantId: string,
  mail: {
    to: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey: string;
    replyTo?: string | null;
    fromName?: string | null;
  },
): Promise<Result> {
  if (await held(tenantId)) return { status: "skipped" };
  const orm = await getOrm();
  const reason = await withTenant(orm, { tenantID: tenantId }, (em) =>
    emailSuppressed(em, mail.to, "registration"),
  );
  if (reason) return { status: "skipped" };
  const r = await sendEmail(mail);
  if (r.status !== "sent") warn("site form email not sent", { status: r.status, error: r.error });
  return { status: r.status };
}

async function familyText(
  tenantId: string,
  to: string,
  body: string,
  key: string,
): Promise<Result> {
  const number = to.replace(/[\s()-]/g, "");
  if (!isE164(number) || (await held(tenantId))) return { status: "skipped" };
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const cfg = await loadSmsConfig(em);
    const creds = cfg?.status === "verified" ? await credentialsFor(em, tenantId, cfg) : null;
    if (!cfg || !creds) return { status: "skipped" as const };
    try {
      await smsProvider(cfg.provider).send(
        {
          to: number,
          from: cfg.sender,
          body,
          idempotencyKey: createHash("sha256").update(key).digest("hex"),
          statusCallbackUrl: smsCallbackUrl(cfg.provider, tenantId),
        },
        creds,
      );
      return { status: "sent" as const };
    } catch {
      warn("site form text not sent", { tenant: tenantId });
      return { status: "failed" as const };
    }
  });
}

export const siteFormSmsReady = api(
  { expose: false, method: "POST", path: "/internal/notifications/site-forms/sms-ready" },
  async (req: { tenantId: string }): Promise<{ ready: boolean; provider: string | null }> =>
    guard(async () => {
      const orm = await getOrm();
      const cfg = await withTenant(orm, { tenantID: req.tenantId }, (em) => loadSmsConfig(em));
      const ready = cfg?.status === "verified";
      // The provider's key only (EditorForms "Text messages: sent through Unifonic").
      return { ready, provider: ready && cfg ? cfg.provider : null };
    }),
);

export const siteFormCode = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/notifications/site-forms/code",
    sensitive: true,
  },
  async (req: {
    tenantId: string;
    channel: "email" | "sms";
    to: string;
    code: string;
    minutes: number;
    locale: Locale;
    /**
     * The text message, already in the visitor's language with the code, the academy and the minutes
     * filled in (marketing reads it from the word catalogue, `email.smsCode`). Absent: the service's
     * own English, Arabic or Russian words.
     */
    smsText?: string;
    /** Dedupes provider retries of the same send (request id + send number). */
    key: string;
  }): Promise<Result> =>
    guard(async () => {
      if (!/^\d{6}$/.test(req.code))
        throw coded.invalidArgument("notifications_invalid_argument", "not a code");
      const academy = await academyOf(req.tenantId);
      if (req.channel === "sms")
        return familyText(
          req.tenantId,
          req.to,
          smsBody(req.locale, req.smsText, academy.name, req.code, req.minutes),
          `site-form-code:${req.key}`,
        );
      const mail = await renderEmail("one-time-code", {
        code: req.code,
        expiresInMinutes: req.minutes,
        locale: emailLocale(req.locale),
      });
      return familyEmail(req.tenantId, {
        to: req.to,
        ...mail,
        idempotencyKey: createHash("sha256").update(`site-form-code:${req.key}`).digest("hex"),
        fromName: academy.fromName ?? null,
        replyTo: academy.replyTo ?? null,
      });
    }),
);

export const siteFormCopy = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/notifications/site-forms/copy",
    sensitive: true,
  },
  async (req: {
    tenantId: string;
    email: string | null;
    phone: string | null;
    locale: Locale;
    /** The academy's own words, already in the visitor's language. */
    title: string;
    lines: string[];
    url: string;
    key: string;
  }): Promise<{ email: Result["status"] | null; sms: Result["status"] | null }> =>
    guard(async () => {
      const academy = await academyOf(req.tenantId);
      const body = req.lines.filter(Boolean).join("\n\n");
      let email: Result["status"] | null = null;
      let sms: Result["status"] | null = null;
      if (req.email) {
        const mail = await renderEmail("announcement", {
          academy: emailAcademy(academy),
          title: req.title,
          body,
          author: academy.name,
          url: req.url,
          preferencesUrl: req.url,
          locale: emailLocale(req.locale),
        });
        email = (
          await familyEmail(req.tenantId, {
            to: req.email,
            ...mail,
            idempotencyKey: createHash("sha256").update(`site-form-copy:${req.key}`).digest("hex"),
            fromName: academy.fromName ?? null,
            replyTo: academy.replyTo ?? null,
          })
        ).status;
      }
      if (req.phone)
        sms = (
          await familyText(
            req.tenantId,
            req.phone,
            `${academy.name}: ${req.title}. ${req.lines[0] ?? ""}`.slice(0, 300),
            `site-form-copy:${req.key}`,
          )
        ).status;
      return { email, sms };
    }),
);

const KIND_WORDS: Record<"trial" | "register" | "enquiry", [string, string]> = {
  trial: ["trial request", "trial requests"],
  register: ["registration", "registrations"],
  enquiry: ["question", "questions"],
};

/** "2 trial requests and 1 question" (pure; exported for tests). */
export function noticeCounts(c: { trial: number; register: number; enquiry: number }): string {
  const parts = (Object.keys(KIND_WORDS) as (keyof typeof KIND_WORDS)[])
    .filter((k) => c[k] > 0)
    .map((k) => `${c[k]} ${KIND_WORDS[k][c[k] === 1 ? 0 : 1]}`);
  return parts.length <= 1
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

export const siteFormStaffNotice = api(
  { expose: false, method: "POST", path: "/internal/notifications/site-forms/staff-notice" },
  async (req: {
    tenantId: string;
    counts: { trial: number; register: number; enquiry: number };
    team: boolean;
    userIds: string[];
    /** The batch's window start (ISO): one notice per window. */
    window: string;
  }): Promise<{ sent: number }> =>
    guard(async () => {
      const total = req.counts.trial + req.counts.register + req.counts.enquiry;
      if (total <= 0) return { sent: 0 };
      const auth = { authData: authAs({ tenantID: req.tenantId, name: "Notifications" }) };
      const team = req.team
        ? await iam
            .permissionHolders({ permission: "leads.manage" }, auth)
            .then((r) => r.holders.map((h) => h.userId))
            .catch(() => [] as string[])
        : [];
      const ids = [...new Set([...team, ...req.userIds])].slice(0, 25);
      if (!ids.length) return { sent: 0 };
      const contacts = await identity
        .contacts({ userIds: ids }, auth)
        .then((r) => r.contacts)
        .catch(() => []);
      const academy = await academyOf(req.tenantId);
      const title = `${academy.name}: ${total} new website ${total === 1 ? "request" : "requests"}`;
      const body = [
        `In the last 15 minutes: ${noticeCounts(req.counts)}. Open Leads to answer them.`,
        "No names or details in the email. Sign in to read them.",
      ].join("\n\n");
      const url = `${APP_URL}/enrollment/leads?source=website`;
      let sent = 0;
      for (const c of contacts) {
        if (!c.email) continue;
        const mail = await renderEmail("announcement", {
          academy: emailAcademy(academy),
          title,
          body,
          author: "Academorix",
          url,
          preferencesUrl: `${APP_URL}/settings/notifications`,
          locale: "en",
        });
        const r = await sendEmail({
          to: c.email,
          ...mail,
          idempotencyKey: createHash("sha256")
            .update(`site-form-notice:${req.tenantId}:${req.window}:${c.userId}`)
            .digest("hex"),
        });
        if (r.status === "sent") sent++;
      }
      return { sent };
    }),
);

/** "Mon 23 Nov, 16:30" in the academy's time zone (pure; exported for tests). */
export function coachWhen(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toISOString().slice(0, 16).replace("T", " ");
  }
}

export const siteFormCoachEmail = api(
  { expose: false, method: "POST", path: "/internal/notifications/site-forms/coach-email" },
  async (req: {
    tenantId: string;
    /** The booked trial session (`evt_…`). */
    eventId: string;
    /** "TR-4822". */
    reference: string;
    /** The booking (`trb_…`): one email per booking and coach. */
    bookingId: string;
  }): Promise<{ sent: number }> =>
    guard(async () => {
      const auth = { authData: authAs({ tenantID: req.tenantId, name: "Notifications" }) };
      const info = await scheduling.sessionInfo({ eventId: req.eventId }, auth).catch(() => null);
      if (!info?.coachStaffIds.length) return { sent: 0 };
      const links = await scheduling
        .staffUsers({ staffIds: info.coachStaffIds }, auth)
        .then((r) => r.users)
        .catch(() => []);
      const ids = [...new Set(links.map((l) => l.userId))].slice(0, 10);
      if (!ids.length) return { sent: 0 };
      const contacts = await identity
        .contacts({ userIds: ids }, auth)
        .then((r) => r.contacts)
        .catch(() => []);
      const academy = await academyOf(req.tenantId);
      const when = coachWhen(info.event.startsAt, info.timeZone);
      const title = `Trial booked from the website: ${info.event.title}, ${when}`;
      const body = [
        `A family booked a free trial in ${info.team.name} on ${when} from your academy's website (reference ${req.reference}).`,
        "Open the Trials board to see who is coming.",
      ].join("\n\n");
      let sent = 0;
      for (const c of contacts) {
        if (!c.email) continue;
        const mail = await renderEmail("announcement", {
          academy: emailAcademy(academy),
          title,
          body,
          author: academy.name,
          url: `${APP_URL}/teams/trials`,
          preferencesUrl: `${APP_URL}/settings/notifications`,
          locale: emailLocale(c.locale === "ar" ? "ar" : c.locale === "ru" ? "ru" : "en"),
        });
        const r = await sendEmail({
          to: c.email,
          ...mail,
          idempotencyKey: createHash("sha256")
            .update(`site-form-coach:${req.tenantId}:${req.bookingId}:${c.userId}`)
            .digest("hex"),
        });
        if (r.status === "sent") sent++;
      }
      return { sent };
    }),
);
