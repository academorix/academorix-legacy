import { toFragmentLink } from "@academorix/domain";
import { createHash } from "node:crypto";

import { toPublicId } from "@academorix/db";
import {
  emailLocale,
  renderEmail,
  type Academy,
  type AccountChange,
  type EmailLocale,
  type RenderedEmail,
} from "@academorix/emails";
import { normalizeEmail } from "@academorix/identity";
import { warn } from "encore.dev/log";
import { iam, notifications, tenancy } from "~encore/clients";

import { emailFrameOf } from "#lib/email-frame";
import { envConfig } from "#lib/env-config";
import { db } from "../../../infra/database";
import { EMAIL_UNDO_DAYS } from "../actions/email-change-rule";
import { activeMembershipsOf } from "./membership-store.service";
import { isLocal } from "./secrets.service";
import { SIGN_IN_CODE_TTL_SECONDS } from "../../sign_in/functions/sign-in-code-rule.function";

/*
 * Account emails (verify your address, magic link, "you already have an account", reset your
 * password, new sign-in). Rendered with the Academorix React Email templates
 * (`@academorix/emails`, EN + AR) and delivered by the notifications service (Resend); without
 * `ResendApiKey` — local and `encore test` — delivery is skipped there, so:
 *
 *   LOCAL / TEST ONLY: a link (and the sign-in code that travels in the same mail) is also kept
 *   in an in-memory dev outbox, read back by `GET /dev/signup-outbox` (local only) so a
 *   developer — or a test — can open it. The link and the code are credentials: they are never
 *   logged, and the outbox does not exist outside local / test.
 *
 * Never logs the address (only its domain), a link, or a body.
 */

export type AuthEmailKind =
  | "verify_email"
  | "magic_link"
  | "operator_sign_in"
  | "account_exists"
  | "reset_password"
  | "new_sign_in"
  | "sign_in_attempts"
  | "password_breached"
  | "password_changed"
  | "factor_added"
  | "factor_removed"
  | "backup_codes_regenerated"
  | "step_up_code"
  | "member_recovery_code"
  | "member_recovery"
  | "account_change"
  | "email_change_code"
  | "email_change_taken"
  | "email_unlock";

/**
 * The account-recovery mails of a member who lost every second factor (ACA-2768, member-recovery.ts):
 * the request (with "This wasn't me"), its completion (sign in and set up; "This wasn't me" still
 * closes the window), a cancellation by that link, a stop by a sign-in with a factor, and the one
 * explanation an address that can't use this path gets.
 */
export type MemberRecoveryMailStage =
  | "requested"
  | "completed"
  | "cancelled"
  | "stopped"
  | "unavailable";

/** What each kind needs. `url` is always a credential or leads to one — never logged. */
export type AuthEmail =
  | { kind: "verify_email"; to: string; url: string; firstName?: string | null }
  | {
      kind: "magic_link";
      to: string;
      url: string;
      /** The six-digit sign-in code (sign-in-code.ts), for an existing account: one mail, both. Never logged. */
      code?: string;
    }
  | {
      /** Passwordless Ops (operator-sign-in.ts): a one-time link and a six-digit code. */
      kind: "operator_sign_in";
      to: string;
      url: string;
      /** A credential, like the link: never logged. */
      code: string;
      expiresInMinutes: number;
    }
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
      /** The code that confirms a destructive action (step-up.ts): a credential, never logged. */
      kind: "step_up_code";
      to: string;
      code: string;
      expiresInMinutes: number;
      /** Dedupes provider retries of this one send (the code's issue time). */
      dedupe: string;
    }
  | {
      /**
       * ACA-2772: an account change (account-change.ts, the one table in account-events.ts). Names
       * the change, the time, the device label and the coarse place, with "This wasn't me" →
       * recovery. Never a code, a token, a sign-in link or anyone's address.
       */
      kind: "account_change";
      to: string;
      change: AccountChange;
      at: Date;
      /** Coarse label (browser + OS family); null when the change came from no device. */
      device: DeviceLabel | null;
      /** ISO 3166 alpha-2 code from the edge; written as the country's name in the mail. */
      country: string | null;
      /** An operator's review and recovery links are Ops'. */
      operator: boolean;
      firstName?: string | null;
      /** Dedupes provider retries: the change's claim hash and the recipient's place. */
      dedupe: string;
      /**
       * ACA-2771: the previous address's mail of an address change carries the 7-day undo link as
       * its "This wasn't me" (it puts the address back, ends every session, opens recovery). A
       * credential: never logged.
       */
      undoUrl?: string | null;
    }
  | {
      /**
       * ACA-2771: the code that confirms an address change, to the NEW address (email-change.ts). A
       * credential, never logged. `academyName`: an owner or admin of that academy proposed it.
       */
      kind: "email_change_code";
      to: string;
      code: string;
      validFor: { unit: "minutes" | "days"; value: number };
      academyName: string | null;
      firstName?: string | null;
      /** Dedupes provider retries: the change's id. */
      dedupe: string;
    }
  | {
      /**
       * ACA-2771: someone asked to move another account to this address, which already has an
       * account: nothing changed. Never the asker's address, name or account.
       */
      kind: "email_change_taken";
      to: string;
      at: Date;
      firstName?: string | null;
      /** Dedupes provider retries: the change's id. */
      dedupe: string;
    }
  | {
      /**
       * The console was unlocked, or a step-up passed, with the emailed code while the account has
       * a passkey or an authenticator app (ACA-2901 f4, email-unlock.ts; the lock screen's escape
       * for a passkey-only member, CTO ruling 30 Nov). `url` is the signed, single-use "This wasn't
       * me" link, present only while `identity.emailStepUpForEnrolled` is on: never logged.
       */
      kind: "email_unlock";
      to: string;
      surface: "idle_lock" | "step_up";
      at: Date;
      url?: string | null;
      firstName?: string | null;
    }
  | {
      kind: "factor_added" | "factor_removed";
      to: string;
      factor: "totp" | "passkey" | "backup_codes";
      at: Date;
      firstName?: string | null;
      /** Dedupes provider retries (e.g. factor hash + timestamp). */
      dedupe: string;
    }
  | {
      /**
       * ACA-2764: the person made a new set of backup codes (after a fresh second factor); the old
       * set no longer works. Always sent, like every security alert. Never carries a code.
       */
      kind: "backup_codes_regenerated";
      to: string;
      at: Date;
      firstName?: string | null;
      /** Dedupes provider retries (the account and the moment). */
      dedupe: string;
    }
  | {
      /** The code that proves the mailbox for a recovery request (ACA-2768): a credential. */
      kind: "member_recovery_code";
      to: string;
      code: string;
      expiresInMinutes: number;
      /** Dedupes provider retries of this one send (the code row's id). */
      dedupe: string;
    }
  | {
      kind: "member_recovery";
      to: string;
      stage: MemberRecoveryMailStage;
      /** requested: nothing changes before this; completed: set up before this. */
      at: Date | null;
      /** "This wasn't me" (requested, completed): a credential, never logged. */
      url?: string;
      firstName?: string | null;
      /** Dedupes provider retries (the request id and the stage). */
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
  /** The code that went in the same mail (the Ops sign-in, or a magic link of an existing account); local / test only. */
  code?: string;
  at: number;
}

const devOutbox = new Map<string, OutboxEntry>();
/** Which kinds were sent to an address (local / test only; never a link, code or body). */
const devSent = new Map<string, AuthEmailKind[]>();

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

/**
 * The kinds of account email sent to `email`, oldest first (local / test only; empty elsewhere).
 * Lets a test see that an alert without a link (a security alert) went out.
 */
export function devSentKinds(email: string): readonly AuthEmailKind[] {
  if (!isLocal()) return [];
  return devSent.get(normalizeEmail(email)) ?? [];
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

/** Ops pages (an operator's account mails link there); the console when there is no Ops host. */
export function opsPage(path: string): string {
  const ops = envConfig().opsUrl;
  return ops ? new URL(path, ops).toString() : consolePage("/me/security");
}

/** The BCP 47 tag for a mail language with Latin digits (AGENTS.md: Latin digits in every language). */
const intlTag = (locale: EmailLocale) => `${locale === "en" ? "en-GB" : locale}-u-nu-latn`;

/** "3 Oct 2026, 09:14 UTC" in the mail's language (Latin digits), for the account-change mail. */
export function formatChangeAt(at: Date, locale: EmailLocale): string {
  const f = new Intl.DateTimeFormat(intlTag(locale), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  return `${f.format(at)} UTC`;
}

/** A country code as its name in the mail's language; null when unknown. Pure; exported for tests. */
export function placeName(code: string | null, locale: EmailLocale): string | null {
  if (!code || !/^[A-Z]{2}$/.test(code)) return null;
  try {
    const name = new Intl.DisplayNames([locale, "en"], { type: "region", fallback: "none" }).of(
      code,
    );
    return name && name !== code ? name.slice(0, 80) : null;
  } catch {
    return null;
  }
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
  return emailFrameOf(b);
}

/** The academy context an emailed link carries (spec 057 V.14), read from its `callbackURL`. */
export type LinkHint = { invite: string } | { workspace: string } | { host: string };

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Pure: the hint in a Better Auth link's `callbackURL` — an invite token (`invite=`), a
 * workspace slug (`workspace=`, or the `<slug>.<apex>` host, the apex being the console host
 * minus its first label), or another host (a custom domain). Null without one.
 */
export function hintOfLink(
  url: string,
  consoleUrl: string,
  ownHosts: readonly string[] = [],
): LinkHint | null {
  let cb: URL;
  try {
    const raw = new URL(url).searchParams.get("callbackURL");
    cb = new URL(raw ?? url);
  } catch {
    return null;
  }
  const invite = cb.searchParams.get("invite")?.trim();
  if (invite) return { invite };
  // An invitee who signs in from the invite page comes back to it (`next=/invite/accept?token=…`):
  // the same invite, so the sign-in link wears the inviting academy's brand too.
  const nextInvite = inviteOfNext(cb);
  if (nextInvite) return { invite: nextInvite };
  const workspace = cb.searchParams.get("workspace")?.trim().toLowerCase();
  if (workspace && SLUG.test(workspace)) return { workspace };
  const host = cb.hostname.toLowerCase();
  let consoleHost = "";
  try {
    consoleHost = new URL(consoleUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!host || host === consoleHost || host === "localhost" || ownHosts.includes(host)) return null;
  const apex = consoleHost.split(".").slice(1).join(".");
  if (apex && host.endsWith(`.${apex}`)) {
    const slug = host.slice(0, -apex.length - 1);
    return SLUG.test(slug) ? { workspace: slug } : null;
  }
  return { host };
}

/** Pure: the invite token in a callback's same-origin `next=/invite/accept?token=…`, or null. */
function inviteOfNext(cb: URL): string | null {
  const next = cb.searchParams.get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//")) return null;
  try {
    const target = new URL(next, cb.origin);
    if (target.origin !== cb.origin || target.pathname !== "/invite/accept") return null;
    return target.searchParams.get("token")?.trim() || null;
  } catch {
    return null;
  }
}

/** The academy the link names: an invite's own academy, or a hinted one the address belongs to. */
async function hintedTenant(
  hint: LinkHint,
  memberOf: readonly string[],
  email: string,
): Promise<string | null> {
  // Only an invite sent to this address frames its mail.
  if ("invite" in hint) return (await iam.inviteAcademy({ token: hint.invite, email })).tenantId;
  const { academy } = await tenancy.academyProfile(
    "workspace" in hint ? { slug: hint.workspace } : { host: hint.host },
  );
  // A hint never frames mail for an academy the address isn't a member of.
  return academy && memberOf.includes(academy.id) ? academy.id : null;
}

/**
 * The academy frame for an account mail, or null (Academorix). Only when one academy context
 * is known: the link's invite or workspace hint (V.14), else the address's only active
 * membership. A guess is never made; any failure or a slow read gives the Academorix frame and
 * the mail still goes.
 */
async function academyFrameFor(email: string, url: string | null): Promise<Academy | null> {
  try {
    const frame = async () => {
      const row = await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${email}`;
      const memberships = row ? await activeMembershipsOf(toPublicId("user", row.id)) : [];
      const memberOf = memberships.map((m) => m.tenantId as string);
      const env = envConfig();
      const hint = url ? hintOfLink(url, env.consoleUrl, [new URL(env.authUrl).hostname]) : null;
      const tenantId =
        (hint ? await hintedTenant(hint, memberOf, email) : null) ??
        (memberOf.length === 1 ? memberOf[0]! : null);
      if (!tenantId) return null;
      return frameOf((await tenancy.brandingFor({ tenantId })).branding);
    };
    return await Promise.race([
      frame(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("branding deadline")), BRANDING_DEADLINE_MS).unref(),
      ),
    ]);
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
      return renderEmail("magic-link", {
        url: input.url,
        code: input.code,
        codeExpiresInMinutes: SIGN_IN_CODE_TTL_SECONDS / 60,
        academy,
        locale,
      });
    case "operator_sign_in":
      return renderEmail("operator-sign-in", {
        url: input.url,
        code: input.code,
        expiresInMinutes: input.expiresInMinutes,
        locale,
      });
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
    case "step_up_code":
      return renderEmail("one-time-code", {
        code: input.code,
        expiresInMinutes: input.expiresInMinutes,
        locale,
      });
    case "backup_codes_regenerated":
      // The factor-changed alert names backup codes as "regenerated" in every language.
      return renderEmail("factor-changed", {
        firstName: input.firstName,
        change: "added",
        factor: "backup_codes",
        at: formatAt(input.at, locale),
        reviewUrl: consolePage("/me/security"),
        resetUrl: authPage("/forgot-password"),
        locale,
      });
    case "member_recovery_code":
      return renderEmail("one-time-code", {
        code: input.code,
        expiresInMinutes: input.expiresInMinutes,
        locale,
      });
    case "member_recovery":
      return renderEmail("account-recovery", {
        stage: input.stage,
        firstName: input.firstName,
        when: input.at ? formatAt(input.at, locale) : null,
        notMeUrl: input.url ?? null,
        signInUrl: authPage("/sign-in"),
        locale,
      });
    case "account_change":
      return renderEmail("account-change", {
        firstName: input.firstName,
        change: input.change,
        at: formatChangeAt(input.at, locale),
        device: input.device,
        place: placeName(input.country, locale),
        reviewUrl: input.operator ? opsPage("/") : consolePage("/me/security"),
        // "This wasn't me": an operator asks for recovery in Ops; a member resets the password,
        // which signs every session out (the self-serve recovery of ACA-2768 takes this link over).
        // The previous address of an address change gets the undo link instead (ACA-2771).
        recoveryUrl:
          input.undoUrl ?? (input.operator ? opsPage("/") : authPage("/forgot-password")),
        undoDays: input.undoUrl ? EMAIL_UNDO_DAYS : null,
        locale,
      });
    case "email_change_code":
      return renderEmail("email-change-code", {
        code: input.code,
        validFor: input.validFor,
        academyName: input.academyName,
        firstName: input.firstName,
        locale,
      });
    case "email_change_taken":
      return renderEmail("email-change-taken", {
        firstName: input.firstName,
        at: formatChangeAt(input.at, locale),
        signInUrl: authPage("/sign-in"),
        resetUrl: authPage("/forgot-password"),
        locale,
      });
    case "email_unlock":
      return renderEmail("email-unlocked", {
        firstName: input.firstName,
        surface: input.surface,
        at: formatAt(input.at, locale),
        wasntMeUrl: input.url ?? null,
        reviewUrl: consolePage("/me/security"),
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
/**
 * ACA-2952: every link an account email carries has its credential in the FRAGMENT (`#token=…`), never the
 * path or query, whoever built it (Better Auth's own verification URL included). Pure; tested.
 */
export function withFragmentLinks<T extends AuthEmail>(input: T): T {
  const out = { ...input } as T & { url?: string | null; undoUrl?: string | null };
  // The app's magic link (`/auth/magic`) is the one exception: its form follows the flag
  // `identity.appLinksInFragment` (better-auth.ts `magicLinkURL`), since an older app reads only the query.
  if (typeof out.url === "string" && !isAppMagicLink(out.url)) out.url = toFragmentLink(out.url);
  if (typeof out.undoUrl === "string") out.undoUrl = toFragmentLink(out.undoUrl);
  return out;
}

function isAppMagicLink(url: string): boolean {
  try {
    return new URL(url).pathname.replace(/\/+$/, "") === "/auth/magic";
  } catch {
    return false;
  }
}

export async function sendAuthEmail(raw: AuthEmail & { locale?: string | null }): Promise<void> {
  const input = withFragmentLinks(raw);
  const email = normalizeEmail(input.to);
  const url = "url" in input ? (input.url ?? null) : null;
  if (isLocal()) {
    const sent = devSent.get(email) ?? [];
    devSent.set(email, [...sent.slice(-49), input.kind]);
    if (devSent.size > 5_000) devSent.clear();
  }
  if (isLocal() && url)
    devOutbox.set(email, {
      kind: input.kind,
      url,
      ...(input.kind === "operator_sign_in" || (input.kind === "magic_link" && input.code)
        ? { code: input.code }
        : {}),
      at: Date.now(),
    });
  try {
    const locale = input.locale ? emailLocale(input.locale) : await localeFor(email);
    const academy = ACADEMY_FRAMED_KINDS.includes(input.kind)
      ? await academyFrameFor(email, url)
      : null;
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
