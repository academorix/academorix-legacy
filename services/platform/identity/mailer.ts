import { createHash } from "node:crypto";

import { toPublicId } from "@academorix/db";
import {
  emailLocale,
  renderEmail,
  type Academy,
  type EmailLocale,
  type RenderedEmail,
} from "@academorix/emails";
import { normalizeEmail } from "@academorix/identity";
import { warn } from "encore.dev/log";
import { notifications, tenancy } from "~encore/clients";

import { envConfig } from "../../lib/env-config";
import { db } from "./db";
import { activeMembershipsOf } from "./membership-store";
import { isLocal } from "./secrets";

/*
 * Account emails (verify your address, magic link, "you already have an account", reset your
 * password, new sign-in). Rendered with the Academorix React Email templates
 * (`@academorix/emails`, EN + AR) and delivered by the notifications service (Resend); without
 * `ResendApiKey` — local and `encore test` — delivery is skipped there, so:
 *
 *   LOCAL / TEST ONLY: a link is also kept in an in-memory dev outbox, read back by
 *   `GET /dev/signup-outbox` (local only) so a developer — or a test — can open it. The link
 *   is a credential: it is never logged, and the outbox does not exist outside local / test.
 *
 * Never logs the address (only its domain), a link, or a body.
 */

export type AuthEmailKind =
  | "verify_email"
  | "magic_link"
  | "account_exists"
  | "reset_password"
  | "new_sign_in"
  | "sign_in_attempts"
  | "password_breached"
  | "password_changed"
  | "factor_added"
  | "factor_removed";

/** What each kind needs. `url` is always a credential or leads to one — never logged. */
export type AuthEmail =
  | { kind: "verify_email"; to: string; url: string; firstName?: string | null }
  | { kind: "magic_link"; to: string; url: string }
  | { kind: "account_exists"; to: string; url: string }
  | { kind: "reset_password"; to: string; url: string }
  | {
      kind: "new_sign_in";
      to: string;
      /** Coarse label (browser + OS family); never a raw user agent. */
      device: DeviceLabel;
      at: Date;
      firstName?: string | null;
      /** Dedupes provider retries of this alert (e.g. the device hash + session id). */
      dedupe: string;
    }
  | {
      /** Repeated wrong passwords paused password sign-in (sign-in-lockout.ts). */
      kind: "sign_in_attempts";
      to: string;
      attempts: number;
      minutes: number;
      firstName?: string | null;
      /** Dedupes retries: the lockout window. */
      dedupe: string;
    }
  | {
      /** A password accepted while the breach check was down was later found breached. */
      kind: "password_breached";
      to: string;
      /** Dedupes retries: the re-check row's id. */
      dedupe: string;
    }
  | {
      /** The password was set from a reset link (Better Auth `onPasswordReset`). */
      kind: "password_changed";
      to: string;
      at: Date;
      firstName?: string | null;
      /** Dedupes provider retries (user id + time). */
      dedupe: string;
    }
  | {
      kind: "factor_added" | "factor_removed";
      to: string;
      factor: "totp" | "passkey" | "backup_codes";
      at: Date;
      firstName?: string | null;
      /** Dedupes provider retries (e.g. factor hash + timestamp). */
      dedupe: string;
    };

/** A coarse, version-free browser / OS pair ("Chrome", "macOS"); null when unrecognised. */
export interface DeviceLabel {
  browser: string | null;
  os: string | null;
}

function formatDevice(d: DeviceLabel, locale: EmailLocale): string {
  const ar = locale === "ar";
  const browser = d.browser ?? (ar ? "متصفح غير معروف" : "An unknown browser");
  return d.os ? `${browser} ${ar ? "على" : "on"} ${d.os}` : browser;
}

interface OutboxEntry {
  kind: AuthEmailKind;
  url: string;
  at: number;
}

const devOutbox = new Map<string, OutboxEntry>();

/**
 * The language a pending sign-up (or a reset request) asked for, keyed by address, so the email
 * Better Auth asks for a moment later is written in it. Best effort (one process, short-lived).
 */
const pendingLocale = new Map<string, { locale: EmailLocale; at: number }>();
const PENDING_TTL_MS = 10 * 60_000;

export function rememberLocale(email: string, locale: string): void {
  const now = Date.now();
  for (const [k, v] of pendingLocale) if (now - v.at > PENDING_TTL_MS) pendingLocale.delete(k);
  pendingLocale.set(normalizeEmail(email), { locale: emailLocale(locale), at: now });
}

/** The language remembered for `email` by a sign-up / reset request in the last few minutes. */
export function pendingLocaleOf(email: string): EmailLocale | null {
  const v = pendingLocale.get(normalizeEmail(email));
  return v && Date.now() - v.at <= PENDING_TTL_MS ? v.locale : null;
}

/** The last link sent to `email` (local / test only; null elsewhere or when none). */
export function devOutboxEntry(email: string): OutboxEntry | null {
  if (!isLocal()) return null;
  return devOutbox.get(normalizeEmail(email)) ?? null;
}

/** Request locale → remembered sign-up locale → the account's saved locale → English. */
async function localeFor(email: string): Promise<EmailLocale> {
  const pending = pendingLocaleOf(email);
  if (pending) return pending;
  try {
    const row = await db.queryRow<{ locale: string | null }>`
      SELECT "locale" FROM "user" WHERE email = ${email}`;
    return emailLocale(row?.locale);
  } catch {
    return "en";
  }
}

/** Console pages the account emails link to. */
export function consolePage(path: string): string {
  return new URL(path, envConfig().consoleUrl).toString();
}

/** Sign-in screens the account emails link to: they live on `auth.` (ADR 0014 §1). */
export function authPage(path: string): string {
  return new URL(path, envConfig().authUrl).toString();
}

function formatAt(at: Date, locale: EmailLocale): string {
  const f = new Intl.DateTimeFormat(locale === "ar" ? "ar" : locale === "ru" ? "ru" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  return `${f.format(at)} UTC`;
}

/**
 * Spec 057 V.14: the account mails an academy may frame. Security mails (new sign-in, breached,
 * account exists, factor / password changes) stay Academorix-framed everywhere.
 */
export const ACADEMY_FRAMED_KINDS: readonly AuthEmailKind[] = [
  "verify_email",
  "magic_link",
  "reset_password",
];

const BRANDING_DEADLINE_MS = 2_000;

type AcademyBranding = Awaited<ReturnType<typeof tenancy.brandingFor>>["branding"];

/** Pure: the academy frame from a brandingFor answer; only an entitled academy frames mail. */
export function frameOf(b: AcademyBranding | null | undefined): Academy | null {
  if (!b || b.source !== "academy") return null;
  return { name: b.academy.name, logoUrl: b.logoUrl, palette: b.palette };
}

/**
 * The academy frame for an account mail, or null (Academorix). Only when exactly one academy
 * context is known — here: the address has exactly one active membership. A guess is never made;
 * any failure or a slow branding read gives the Academorix frame and the mail still goes.
 */
async function academyFrameFor(email: string): Promise<Academy | null> {
  try {
    const row = await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${email}`;
    if (!row) return null;
    const memberships = await activeMembershipsOf(toPublicId("user", row.id));
    if (memberships.length !== 1) return null;
    const { branding } = await Promise.race([
      tenancy.brandingFor({ tenantId: memberships[0]!.tenantId as string }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("branding deadline")), BRANDING_DEADLINE_MS).unref(),
      ),
    ]);
    return frameOf(branding);
  } catch {
    return null;
  }
}

/** Render one account email (exported for tests). `academy` frames only V.14's kinds. */
export function renderAuthEmail(
  input: AuthEmail,
  locale: EmailLocale,
  academy: Academy | null = null,
): Promise<RenderedEmail> {
  switch (input.kind) {
    case "verify_email":
      return renderEmail("verify-email", {
        url: input.url,
        firstName: input.firstName,
        academy,
        locale,
      });
    case "magic_link":
      return renderEmail("magic-link", { url: input.url, academy, locale });
    case "account_exists":
      return renderEmail("account-exists", {
        signInUrl: input.url,
        resetUrl: new URL("/forgot-password", input.url).toString(),
        locale,
      });
    case "reset_password":
      return renderEmail("reset-password", {
        url: input.url,
        expiresInMinutes: RESET_PASSWORD_TTL_SECONDS / 60,
        academy,
        locale,
      });
    case "new_sign_in":
      return renderEmail("new-sign-in", {
        firstName: input.firstName,
        device: formatDevice(input.device, locale),
        at: formatAt(input.at, locale),
        reviewUrl: consolePage("/me/security"),
        resetUrl: authPage("/forgot-password"),
        locale,
      });
    case "sign_in_attempts":
      return renderEmail("sign-in-attempts", {
        firstName: input.firstName,
        attempts: input.attempts,
        minutes: input.minutes,
        signInUrl: authPage("/sign-in"),
        resetUrl: authPage("/forgot-password"),
        locale,
      });
    case "password_breached":
      return renderEmail("password-breached", {
        resetUrl: authPage("/forgot-password"),
        locale,
      });
    case "password_changed":
      return renderEmail("password-changed", {
        firstName: input.firstName,
        at: formatAt(input.at, locale),
        reviewUrl: consolePage("/me/security"),
        resetUrl: authPage("/forgot-password"),
        locale,
      });
    case "factor_added":
    case "factor_removed":
      return renderEmail("factor-changed", {
        firstName: input.firstName,
        change: input.kind === "factor_added" ? "added" : "removed",
        factor: input.factor,
        at: formatAt(input.at, locale),
        reviewUrl: consolePage("/me/security"),
        resetUrl: authPage("/forgot-password"),
        locale,
      });
  }
}

/** How long a password-reset link works (Better Auth `resetPasswordTokenExpiresIn`). */
export const RESET_PASSWORD_TTL_SECONDS = 60 * 60;

/** Send one account email. Never throws for a delivery problem (callers must not leak it). */
export async function sendAuthEmail(input: AuthEmail & { locale?: string | null }): Promise<void> {
  const email = normalizeEmail(input.to);
  const url = "url" in input ? input.url : null;
  if (isLocal() && url) devOutbox.set(email, { kind: input.kind, url, at: Date.now() });
  try {
    const locale = input.locale ? emailLocale(input.locale) : await localeFor(email);
    const academy = ACADEMY_FRAMED_KINDS.includes(input.kind) ? await academyFrameFor(email) : null;
    const mail = await renderAuthEmail(input, locale, academy);
    const key = url ?? `${email}:${"dedupe" in input ? input.dedupe : ""}`;
    await notifications.sendTransactionalEmail({
      to: email,
      ...mail,
      idempotencyKey: createHash("sha256").update(`${input.kind}:${key}`).digest("hex"),
    });
  } catch (e) {
    warn("account email not delivered", {
      kind: input.kind,
      emailDomain: email.split("@")[1] ?? "",
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
