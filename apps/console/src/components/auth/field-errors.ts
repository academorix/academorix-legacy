/*
 * Auth forms: a server error → the field it is about, as an i18n key (en/ar/ru), never the
 * server's English. Built on the console error catalog (`platform/errors.ts`, spec 051 D10):
 * `fieldErrorsOf` for `ApiError.details`, `classifyError` for everything else. Identity
 * (Better Auth) errors are matched on their code. Pure and duck-typed so
 * `scripts/auth-field-errors.test.mjs` can run it.
 *
 * An unknown address and a wrong password map to the same key on the same field (no account
 * enumeration).
 */
import { classifyError, fieldErrorsOf, fieldMatches } from "../platform/errors.ts";

export type AuthField = "email" | "password" | "code" | "invite" | "firstName" | "lastName";

export type AuthForm = "signIn" | "signUp" | "forgot" | "reset" | "otp" | "invite";

export interface AuthErrors {
  /** i18n key per field. */
  fields: Partial<Record<AuthField, string>>;
  /** i18n key for the form-level message, when no field owns it. */
  form: string | null;
  /** The reset / invite / magic link is spent or expired: show that state, not an error. */
  expired?: boolean;
}

const FIELDS: readonly AuthField[] = [
  "email",
  "password",
  "code",
  "invite",
  "firstName",
  "lastName",
];

/** A password refusal's reason, from the policy plugin's (stable, English) message. */
export function passwordKey(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("data breach")) return "auth.password.breached";
  if (m.includes("too common")) return "auth.password.common";
  if (m.includes("characters")) return "auth.field.password.length";
  return "auth.field.password.weak";
}

function fieldKey(field: AuthField, message: string): string {
  if (field === "password") return passwordKey(message);
  if (field === "email") return "auth.field.email.invalid";
  if (field === "code") return "auth.twoFactor.invalid";
  if (field === "invite") return "auth.field.invite.invalid";
  return "auth.field.required";
}

const codeOf = (e: unknown): string | undefined => {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === "string" ? c : undefined;
};
const isIdentity = (e: unknown) => (e as { name?: unknown } | null)?.name === "IdentityError";
/** The server's own code behind an identity error (Better Auth's or our endpoint's). */
const detailOf = (e: unknown): string => {
  const d = (e as { detail?: unknown } | null)?.detail;
  return typeof d === "string" ? d.toUpperCase() : "";
};
const messageOf = (e: unknown) => {
  const m = (e as { message?: unknown } | null)?.message;
  return typeof m === "string" ? m : "";
};
const isNetwork = (e: unknown) =>
  e instanceof TypeError ||
  (isIdentity(e) && codeOf(e) === "network") ||
  (e as { status?: unknown } | null)?.status === 0;

/** Where a server error belongs on `form`. */
export function authErrors(e: unknown, form: AuthForm): AuthErrors {
  const only = (field: AuthField, key: string): AuthErrors => ({
    fields: { [field]: key },
    form: null,
  });
  const formLevel = (key: string): AuthErrors => ({ fields: {}, form: key });
  if (isNetwork(e)) return formLevel("auth.error.network");

  // Identity (Better Auth) errors carry their own vocabulary.
  if (isIdentity(e)) {
    switch (codeOf(e)) {
      case "invalid_credentials":
        return only("password", "auth.signIn.error.credentials");
      case "invalid_code":
        return only("code", "auth.twoFactor.invalid");
      case "link_expired":
        return { ...formLevel("auth.field.link.expired"), expired: true };
      case "rate_limited":
        return form === "otp"
          ? only("code", "auth.twoFactor.rateLimited")
          : formLevel("auth.field.rateLimited");
      case "method_unavailable":
        return only("email", "auth.field.email.methodUnavailable");
      case "cancelled":
        return { fields: {}, form: null };
      default:
        // CON-011(a): an unconfirmed address, never Better Auth's English "Email not verified".
        if (detailOf(e) === "EMAIL_NOT_VERIFIED")
          return only("password", "auth.signIn.error.unverified");
        // CON-004: the lookup refused the address's format.
        if (detailOf(e) === "INVALID_ARGUMENT") return only("email", "auth.field.email.invalid");
        return formLevel("auth.signIn.error.generic");
    }
  }

  // Typed endpoints (ApiError): field details first, then the code.
  const details = fieldErrorsOf(e);
  const fields: Partial<Record<AuthField, string>> = {};
  for (const [path, message] of Object.entries(details)) {
    const f = FIELDS.find(
      (name) =>
        fieldMatches(path, name) || (name === "password" && fieldMatches(path, "newPassword")),
    );
    if (f && !fields[f]) fields[f] = fieldKey(f, message);
  }
  if (Object.keys(fields).length) return { fields, form: null };

  const code = codeOf(e);
  const message = messageOf(e);
  const lower = message.toLowerCase();
  if (code === "resource_exhausted") return formLevel("auth.field.rateLimited");
  if (form === "invite") {
    if (code === "not_found") return only("invite", "auth.field.invite.invalid");
    if (code === "failed_precondition") return only("invite", "auth.field.invite.verifyFirst");
  }
  if (code === "invalid_argument" || code === "failed_precondition") {
    if (lower.includes("invalid or has expired") || lower.includes("expired"))
      return { ...formLevel("auth.field.link.expired"), expired: true };
    if (form === "reset" || form === "signUp") {
      if (/password|characters|breach|common|stronger/.test(lower))
        return only("password", passwordKey(message));
    }
    if (lower.includes("email")) return only("email", "auth.field.email.invalid");
    if (form === "otp") return only("code", "auth.twoFactor.invalid");
  }
  const category = classifyError(e);
  return formLevel(
    category === "expired" ? "auth.field.link.expired" : "auth.signIn.error.generic",
  );
}
