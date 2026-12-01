import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { hashClientHint } from "@academorix/audit";
import type { EmailLocale } from "@academorix/emails";

/*
 * The email-unlock notice and its "This wasn't me" link (ACA-2901 f4, CTO 30 Nov), as pure rules:
 * no Encore, no clock, no storage, so they are unit-tested directly (email-unlock-rule.test.ts).
 * The Encore side is email-unlock.ts.
 *
 *   - A notice is due for every successful unlock or step-up with the emailed code by a member who
 *     has a passkey or an authenticator app. That is possible while the platform flag
 *     `identity.emailStepUpForEnrolled` is on (step-up-email-rule.ts), and, whatever the flag, for
 *     the lock screen's escape of a passkey-only member (CTO ruling 30 Nov): its notice is always
 *     sent and audited, and carries "This wasn't me" only while the flag is on (the link's
 *     endpoint, wasnt-me.ts, answers only then).
 *   - The surface is where the code was used: the idle lock (`idle_lock`) or a "Confirm it's you"
 *     step-up (`step_up`).
 *   - The link is `wm1.<payload>.<signature>`: the payload names a random link id, the member and
 *     the expiry; the signature is an HMAC under the Better Auth secret. The server keeps only the
 *     SHA-256 of the link id (`wasnt_me_links`), so the link is single use there; the signature
 *     stops a forged or edited link before any read.
 *   - The audit line's IP and user agent are salted hashes, made the way the audit package makes
 *     every client hint (`hashClientHint`, 32 hex), salted with the auth secret and a purpose per
 *     value; never the raw values.
 *
 * The notice names the member's own account only: never a child, an academy or a device.
 */

/** Where the emailed code was used. */
export type EmailUnlockSurface = "idle_lock" | "step_up";

/** The surfaces, for checks on stored values. */
export const EMAIL_UNLOCK_SURFACES: readonly EmailUnlockSurface[] = ["idle_lock", "step_up"];

/** A session that was locked when the code was accepted was unlocked; any other was a step-up. */
export function emailUnlockSurfaceOf(sessionLocked: boolean | undefined): EmailUnlockSurface {
  return sessionLocked === true ? "idle_lock" : "step_up";
}

/** The facts of one accepted second factor. */
export interface EmailUnlockFacts {
  /** The factor the session was just stamped with. */
  factor: "totp" | "backup_code" | "email_code" | "passkey";
  /** The account has a passkey or an authenticator app. */
  enrolled: boolean;
  /** The flag `identity.emailStepUpForEnrolled` was read and is on for this call. */
  forEnrolled: boolean;
  /** The lock screen's escape of a passkey-only member was used (step-up-email-rule.ts). */
  lockEscape?: boolean;
}

/** Whether this confirmation sends the email-unlock notice (and writes its audit line). */
export function emailUnlockNoticeDue(f: EmailUnlockFacts): boolean {
  return f.factor === "email_code" && f.enrolled && (f.forEnrolled || f.lockEscape === true);
}

/** Whether the notice carries the "This wasn't me" link: only while the flag is on. */
export function wasntMeLinkDue(f: Pick<EmailUnlockFacts, "forEnrolled">): boolean {
  return f.forEnrolled;
}

/** How long a "This wasn't me" link works: a notice may be read days later. */
export const WASNT_ME_TTL_SECONDS = 7 * 24 * 60 * 60;

/** The link's version prefix. */
const PREFIX = "wm1";

/** What a "This wasn't me" link carries. */
export interface WasntMeClaims {
  /** The random link id (the server stores only its SHA-256). */
  linkId: string;
  /** The member (`usr_…`). */
  userId: string;
  /** Unix seconds after which the link no longer works. */
  expiresAt: number;
}

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");
const sign = (body: string, key: string | Buffer) =>
  createHmac("sha256", key).update(`wasnt-me:${body}`).digest();

/** The signed link token for these claims. */
export function signWasntMeToken(c: WasntMeClaims, key: string | Buffer): string {
  const body = `${PREFIX}.${b64(JSON.stringify({ l: c.linkId, u: c.userId, e: c.expiresAt }))}`;
  return `${body}.${b64(sign(body, key))}`;
}

/** The answer for a token: its claims, or why it is refused. */
export type WasntMeTokenReading =
  | { ok: true; claims: WasntMeClaims }
  | { ok: false; reason: "invalid" | "expired" };

/**
 * Read a link token: the signature first (a forged or edited token is `invalid` whatever it
 * says), then the expiry against `nowSeconds`. Never throws.
 */
export function readWasntMeToken(
  token: string,
  key: string | Buffer,
  nowSeconds: number,
): WasntMeTokenReading {
  const parts = String(token ?? "")
    .trim()
    .split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX || !parts[1] || !parts[2])
    return { ok: false, reason: "invalid" };
  const want = sign(`${parts[0]}.${parts[1]}`, key);
  const got = Buffer.from(parts[2], "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want))
    return { ok: false, reason: "invalid" };
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid" };
  }
  const p = raw as { l?: unknown; u?: unknown; e?: unknown } | null;
  if (
    !p ||
    typeof p.l !== "string" ||
    !/^[A-Za-z0-9_-]{20,128}$/.test(p.l) ||
    typeof p.u !== "string" ||
    !/^usr_[A-Za-z0-9_-]{1,64}$/.test(p.u) ||
    typeof p.e !== "number" ||
    !Number.isInteger(p.e)
  )
    return { ok: false, reason: "invalid" };
  if (p.e <= nowSeconds) return { ok: false, reason: "expired" };
  return { ok: true, claims: { linkId: p.l, userId: p.u, expiresAt: p.e } };
}

/** The stored form of a link id: its SHA-256, hex. */
export const linkIdHash = (linkId: string): string =>
  createHash("sha256").update(linkId).digest("hex");

/** The console page a link opens (relative to the console's origin). */
export const wasntMePath = (token: string): string =>
  `/security/wasnt-me#${new URLSearchParams({ token }).toString()}`;

/**
 * A salted hash of the caller's IP or user agent for the audit line (`ipHash` / `uaHash`), or
 * null when there is nothing to hash: the audit package's `hashClientHint` (32 hex), its salt the
 * purpose and `secret` (the auth secret), so the same value never hashes alike for IP and UA.
 */
export function clientHash(
  kind: "ip" | "ua",
  value: string | null | undefined,
  secret: string,
): string | null {
  const v = (value ?? "").trim();
  if (!v || v === "unknown") return null;
  return hashClientHint(v, `identity.email_unlock.${kind}\u0000${secret}`);
}

/** The inbox notice's words, in every language the inbox speaks. */
export interface EmailUnlockInboxCopy {
  title: string;
  body: string;
}

/**
 * The inbox notice (the email has its own template, `email-unlocked`). Written in all fifteen
 * languages; never names a child, an academy or a device.
 */
export const EMAIL_UNLOCK_INBOX_COPY: Readonly<Record<EmailLocale, EmailUnlockInboxCopy>> = {
  en: {
    title: "Your console was unlocked with an email code",
    body: "If this wasn't you, choose This wasn't me to end every session.",
  },
  ar: {
    title: "فُتح قفل لوحة التحكم برمز أُرسل إلى بريدك الإلكتروني",
    body: "إن لم تكن أنت، اختر «لم أكن أنا» لإنهاء كل الجلسات.",
  },
  ru: {
    title: "Ваша консоль разблокирована кодом из письма",
    body: "Если это были не вы, нажмите «Это был не я», чтобы завершить все сеансы.",
  },
  hi: {
    title: "आपका कंसोल ईमेल कोड से अनलॉक किया गया",
    body: "अगर यह आप नहीं थे, तो हर सत्र खत्म करने के लिए “यह मैं नहीं था” चुनें।",
  },
  ur: {
    title: "آپ کا کنسول ای میل کوڈ سے اَن لاک کیا گیا",
    body: "اگر یہ آپ نہیں تھے تو ہر سیشن ختم کرنے کے لیے “یہ میں نہیں تھا” منتخب کریں۔",
  },
  bn: {
    title: "ইমেল কোড দিয়ে আপনার কনসোল আনলক করা হয়েছে",
    body: "এটি আপনি না হলে, সব সেশন শেষ করতে “এটি আমি নই” বেছে নিন।",
  },
  ml: {
    title: "ഇമെയിൽ കോഡ് ഉപയോഗിച്ച് നിങ്ങളുടെ കൺസോൾ അൺലോക്ക് ചെയ്തു",
    body: "ഇത് നിങ്ങളല്ലെങ്കിൽ, എല്ലാ സെഷനുകളും അവസാനിപ്പിക്കാൻ “ഇത് ഞാനല്ല” തിരഞ്ഞെടുക്കുക.",
  },
  fil: {
    title: "Na-unlock ang iyong console gamit ang code sa email",
    body: "Kung hindi ikaw ito, piliin ang Hindi ako ito para tapusin ang bawat session.",
  },
  fa: {
    title: "قفل کنسول شما با کدی که به ایمیلتان رفت باز شد",
    body: "اگر شما نبودید، «من نبودم» را بزنید تا همهٔ نشست‌ها پایان یابد.",
  },
  "zh-Hans": {
    title: "你的控制台已通过邮件验证码解锁",
    body: "如果不是你本人，请选择“不是我”以结束所有会话。",
  },
  fr: {
    title: "Votre console a été déverrouillée avec un code reçu par e-mail",
    body: "Si ce n’était pas vous, choisissez Ce n’était pas moi pour fermer toutes les sessions.",
  },
  es: {
    title: "Tu consola se desbloqueó con un código enviado por correo",
    body: "Si no fuiste tú, elige No fui yo para cerrar todas las sesiones.",
  },
  "pt-BR": {
    title: "Seu console foi desbloqueado com um código enviado por e-mail",
    body: "Se não foi você, escolha Não fui eu para encerrar todas as sessões.",
  },
  de: {
    title: "Ihre Konsole wurde mit einem Code per E-Mail entsperrt",
    body: "Wenn Sie das nicht waren, wählen Sie „Das war ich nicht“, um alle Sitzungen zu beenden.",
  },
  tr: {
    title: "Konsolunuzun kilidi e-postayla gelen bir kodla açıldı",
    body: "Bu siz değilseniz tüm oturumları sonlandırmak için Bu ben değildim'i seçin.",
  },
};

/** The inbox copy in one language (English for a language outside the fifteen). */
export const emailUnlockInboxCopy = (locale: EmailLocale): EmailUnlockInboxCopy =>
  EMAIL_UNLOCK_INBOX_COPY[locale] ?? EMAIL_UNLOCK_INBOX_COPY.en;
