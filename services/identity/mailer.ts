import { createHash } from "node:crypto";

import { normalizeEmail } from "@academorix/identity";
import log from "encore.dev/log";
import { notifications } from "~encore/clients";

import { isLocal } from "./secrets";

/*
 * Account emails Better Auth asks for (verify your address, magic link, "you already have an
 * account"). Delivery is the notifications service's job (Resend); without `ResendApiKey` —
 * local and `encore test` — it is skipped there, so:
 *
 *   LOCAL / TEST ONLY: the link is also kept in an in-memory dev outbox, read back by
 *   `GET /dev/signup-outbox` (local only) so a developer — or a test — can open it. The link
 *   is a credential: it is never logged, and the outbox does not exist outside local / test.
 */

export type AuthEmailKind = "verify_email" | "magic_link" | "account_exists";

interface OutboxEntry {
  kind: AuthEmailKind;
  url: string;
  at: number;
}

const devOutbox = new Map<string, OutboxEntry>();

/**
 * The language a pending sign-up asked for, keyed by address, so the verification email Better
 * Auth sends a moment later is written in it. Best effort (one process, short-lived).
 */
const pendingLocale = new Map<string, { locale: string; at: number }>();

export function rememberLocale(email: string, locale: string): void {
  const now = Date.now();
  for (const [k, v] of pendingLocale) if (now - v.at > 10 * 60_000) pendingLocale.delete(k);
  pendingLocale.set(normalizeEmail(email), { locale, at: now });
}

/** The last link sent to `email` (local / test only; null elsewhere or when none). */
export function devOutboxEntry(email: string): OutboxEntry | null {
  if (!isLocal()) return null;
  return devOutbox.get(normalizeEmail(email)) ?? null;
}

type Locale = "en" | "ar";

const COPY: Record<
  AuthEmailKind,
  Record<Locale, { subject: string; body: string; cta: string }>
> = {
  verify_email: {
    en: {
      subject: "Confirm your email for Academorix",
      body: "Confirm your email address to finish setting up your Academorix account. The link works once, for 24 hours.",
      cta: "Confirm my email",
    },
    ar: {
      subject: "أكّد بريدك الإلكتروني في Academorix",
      body: "أكّد عنوان بريدك الإلكتروني لإكمال إعداد حسابك في Academorix. يعمل الرابط مرة واحدة خلال 24 ساعة.",
      cta: "تأكيد بريدي الإلكتروني",
    },
  },
  magic_link: {
    en: {
      subject: "Your Academorix sign-in link",
      body: "Use this link to sign in to Academorix. It works once, for 15 minutes.",
      cta: "Sign in",
    },
    ar: {
      subject: "رابط تسجيل الدخول إلى Academorix",
      body: "استخدم هذا الرابط لتسجيل الدخول إلى Academorix. يعمل مرة واحدة خلال 15 دقيقة.",
      cta: "تسجيل الدخول",
    },
  },
  account_exists: {
    en: {
      subject: "You already have an Academorix account",
      body: "Someone (hopefully you) tried to sign up with this address, but it already has an account. Sign in instead — or ignore this email.",
      cta: "Sign in",
    },
    ar: {
      subject: "لديك حساب في Academorix بالفعل",
      body: "حاول أحدهم (نأمل أنه أنت) إنشاء حساب بهذا العنوان، لكن لديه حساب بالفعل. سجّل الدخول بدلاً من ذلك، أو تجاهل هذه الرسالة.",
      cta: "تسجيل الدخول",
    },
  },
};

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Send one account email. Never throws for a delivery problem (sign-up must not leak it). */
export async function sendAuthEmail(input: {
  to: string;
  kind: AuthEmailKind;
  url: string;
  locale?: string | null;
}): Promise<void> {
  const email = normalizeEmail(input.to);
  if (isLocal()) devOutbox.set(email, { kind: input.kind, url: input.url, at: Date.now() });
  const wanted = input.locale ?? pendingLocale.get(email)?.locale ?? null;
  const locale: Locale = wanted === "ar" ? "ar" : "en";
  const c = COPY[input.kind][locale];
  const dir = locale === "ar" ? "rtl" : "ltr";
  try {
    await notifications.sendTransactionalEmail({
      to: email,
      subject: c.subject,
      text: `${c.body}\n\n${c.cta}: ${input.url}\n`,
      html: `<div dir="${dir}" lang="${locale}" style="font-family:system-ui,sans-serif;line-height:1.5"><p>${escape(c.body)}</p><p><a href="${escape(input.url)}">${escape(c.cta)}</a></p></div>`,
      idempotencyKey: createHash("sha256").update(`${input.kind}:${input.url}`).digest("hex"),
    });
  } catch (e) {
    log.warn("account email not delivered", {
      kind: input.kind,
      emailDomain: email.split("@")[1] ?? "",
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
