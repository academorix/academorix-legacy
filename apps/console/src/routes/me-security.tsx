import { useConfirmSecondFactor, useMySecurity, useRefreshMySecurity } from "@academorix/api/react";
import {
  isIdentityError,
  passkeyErrorName,
  UAE_PASS,
  type PasskeySummary,
  type SessionSummary,
} from "@academorix/identity";
import { Display, Fingerprint, Key, ShieldCheck, TrashBin } from "@gravity-ui/icons";
import { Button, Card, Checkbox, Chip, Input, Label, Spinner, TextField } from "@heroui/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";

import { BackupCodes } from "@/components/auth/backup-codes";
import { passwordKey } from "@/components/auth/field-errors";
import { PolicyChecklist, usePasswordPolicy } from "@/components/auth/policy-checklist";
import { useSignInOptions } from "@/components/auth/sign-in-options";
import { UaePassButton } from "@/components/auth/uae-pass-button";
import { notify } from "@/components/platform/notify";
import { OtpField } from "@/components/auth/otp-field";
import { PageShell } from "@/components/dashboard/layout";
import { MyVerificationChecks } from "@/components/dashboard/people/verification-checks";
import { PasswordField } from "@/components/password-field";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";
import { identity } from "@/lib/identity";

/*
 * "Sign-in & security" (/me/security) — the person's own factors (spec 044, Requirement 6):
 *
 *   Password           change it (current → new, policy checklist, sign out elsewhere), or set a
 *                      first one when the account has none (CON-030 / CON-015)
 *   Passkeys           list (name, date), add (the WebAuthn registration ceremony), remove (6.1)
 *   Two-step           turn on: password → QR code + setup key → first code → backup codes shown
 *                      once behind "I saved these codes" (6.2, 6.3); turn off (password + a code,
 *                      refused while the academy requires it as the only factor, CON-023); new codes
 *   Signed-in devices  every session, sign one out, or every other one (6.8)
 *   UAE PASS           link / unlink the national digital identity (backlog 16.4, ADR 0011 §5)
 *
 * Everything goes through `@academorix/identity` (Better Auth); changing a factor re-asks for the
 * password. Nothing here is academy data — it follows the account into every academy. The banner
 * on top is the active academy's rule for this member (`GET /identity/me/security`, 7.3).
 */

const KEYS = {
  passkeys: ["identity", "passkeys"] as const,
  sessions: ["identity", "sessions"] as const,
  session: ["identity", "session"] as const,
  accounts: ["identity", "accounts"] as const,
};

/** Whether the account has a password (a `credential` sign-in method); undefined while loading. */
function useHasPassword(): boolean | undefined {
  const accounts = useQuery({
    queryKey: KEYS.accounts,
    queryFn: () => identity.listLinkedAccounts(),
  });
  return accounts.data?.some((a) => a.provider === "credential");
}

/** A refused new password, as the policy's translated reason (else null). */
function newPasswordError(err: unknown): string | null {
  if (!isIdentityError(err)) return null;
  const d = (err.detail ?? "").toUpperCase();
  return d.startsWith("PASSWORD_") || d === "INVALID_ARGUMENT" ? passwordKey(err.message) : null;
}

export function MySecurityPage() {
  const { t } = useI18n();
  return (
    <PageShell
      description={t("auth.security.subtitle")}
      title={t("auth.security.title")}
      variant="document"
    >
      <title>{t("auth.security.docTitle")}</title>
      <div className="space-y-6">
        <BackToSetup />
        <RequirementBanner />
        <PasswordCard />
        <PasskeysCard />
        <TwoFactorCard />
        <UaePassCard />
        <MyVerificationChecks />
        <SessionsCard />
      </div>
    </PageShell>
  );
}

/** Onboarding's security step opens this page with `?return=`; offer the way back. */
function BackToSetup() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const to = params.get("return");
  if (!to || !to.startsWith("/") || to.startsWith("//")) return null;
  return (
    <Link className="type-small font-medium text-link" to={to}>
      {t("auth.security.backToSetup")}
    </Link>
  );
}

function RequirementBanner() {
  const { t, locale } = useI18n();
  const s = useMySecurity().data;
  if (!s || s.requirement !== "required") return null;
  const enrolled = s.passkeys > 0 || s.totp;
  const text = enrolled
    ? t("auth.security.requiredMet")
    : s.enrolmentDue
      ? t("auth.security.requiredNow")
      : t("auth.security.requiredBy", { date: fmtDate(s.graceEndsAt, locale) });
  return (
    <div
      aria-live="polite"
      className={
        enrolled
          ? "flex gap-3 rounded-lg bg-surface-secondary p-4"
          : "flex gap-3 rounded-lg bg-warning-soft p-4"
      }
      role="status"
    >
      <ShieldCheck
        aria-hidden
        className={enrolled ? "size-5 shrink-0 text-success" : "size-5 shrink-0 text-warning"}
      />
      <p className="type-small">{text}</p>
    </div>
  );
}

function Section({
  icon,
  title,
  body,
  action,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-secondary">
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="font-semibold">{title}</h2>
            <p className="type-small text-muted">{body}</p>
          </div>
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

const fmtDate = (iso: string | null, locale: string) =>
  iso ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso)) : "";

/** Change the password, or set a first one (CON-030 / CON-015). */
function PasswordCard() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const hasPassword = useHasPassword();
  const policy = usePasswordPolicy();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [revoke, setRevoke] = useState(true);
  const [errors, setErrors] = useState<{ current?: string; next?: string }>({});
  const [busy, setBusy] = useState(false);

  const close = () => {
    setOpen(false);
    setCurrent("");
    setNext("");
    setErrors({});
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    if (hasPassword && !current) return setErrors({ current: t("auth.signIn.error.password") });
    if (!next) return setErrors({ next: t("auth.signIn.error.password") });
    setBusy(true);
    setErrors({});
    try {
      if (hasPassword)
        await identity.changePassword({
          currentPassword: current,
          newPassword: next,
          revokeOtherSessions: revoke,
        });
      else await identity.setPassword({ newPassword: next });
      notify.success(
        t(hasPassword ? "auth.security.passwordChanged" : "auth.security.passwordSet"),
      );
      close();
      await Promise.all([
        qc.invalidateQueries({ queryKey: KEYS.accounts }),
        qc.invalidateQueries({ queryKey: KEYS.sessions }),
      ]);
    } catch (err) {
      const refused = newPasswordError(err);
      if (refused) setErrors({ next: t.dynamic(refused, refused) });
      else if (isIdentityError(err, "invalid_credentials"))
        setErrors({ current: t("auth.security.wrongPassword") });
      else setErrors({ next: t("auth.security.error") });
    } finally {
      setBusy(false);
    }
  }

  if (hasPassword === undefined) return null;
  return (
    <Section
      action={
        open ? null : (
          <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
            {t(hasPassword ? "auth.security.changePassword" : "auth.security.setPassword")}
          </Button>
        )
      }
      body={t(hasPassword ? "auth.security.passwordBody" : "auth.security.noPasswordBody")}
      icon={<Key aria-hidden className="size-5" />}
      title={t("auth.security.password")}
    >
      {open ? (
        <form className="space-y-3" onSubmit={(e) => void save(e)}>
          {hasPassword ? (
            <PasswordField
              autoFocus
              autoComplete="current-password"
              errorMessage={errors.current}
              isInvalid={Boolean(errors.current)}
              label={t("auth.security.currentPassword")}
              name="current-password"
              value={current}
              onChange={(v) => {
                setCurrent(v);
                setErrors({});
              }}
            />
          ) : null}
          <PasswordField
            autoFocus={!hasPassword}
            autoComplete="new-password"
            errorMessage={errors.next}
            isInvalid={Boolean(errors.next)}
            label={t("auth.security.newPassword")}
            name="new-password"
            value={next}
            onChange={(v) => {
              setNext(v);
              setErrors({});
            }}
          />
          <PolicyChecklist password={next} policy={policy} />
          {hasPassword ? (
            <Checkbox isSelected={revoke} onChange={setRevoke}>
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="type-small">{t("auth.security.signOutOthersToo")}</span>
              </Checkbox.Content>
            </Checkbox>
          ) : null}
          <div className="flex gap-2">
            <Button isPending={busy} type="submit">
              {t(hasPassword ? "auth.security.changePassword" : "auth.security.setPassword")}
            </Button>
            <Button variant="ghost" onPress={close}>
              {t("auth.security.cancel")}
            </Button>
          </div>
        </form>
      ) : null}
    </Section>
  );
}

/** Exported for onboarding's inline security step (row 20.24). */
export function PasskeysCard() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: KEYS.passkeys, queryFn: () => identity.listPasskeys() });
  const refreshStatus = useRefreshMySecurity();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await identity.registerPasskey(name.trim() ? { name: name.trim() } : undefined);
      notify.success(t("auth.security.passkeyAdded"));
      setAdding(false);
      setName("");
      await Promise.all([qc.invalidateQueries({ queryKey: KEYS.passkeys }), refreshStatus()]);
    } catch (err) {
      // Say why, with the WebAuthn name (a wrong RP id shows as SecurityError).
      notify.danger(t(`auth.passkey.error.${passkeyErrorName(err)}`));
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: PasskeySummary) {
    setRemoving(p.id);
    try {
      await identity.removePasskey(p.id);
      notify.success(t("auth.security.passkeyRemoved"));
      await Promise.all([qc.invalidateQueries({ queryKey: KEYS.passkeys }), refreshStatus()]);
    } catch {
      notify.danger(t("auth.security.error"));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <Section
      action={
        adding ? null : (
          <Button size="sm" variant="secondary" onPress={() => setAdding(true)}>
            {t("auth.security.addPasskey")}
          </Button>
        )
      }
      body={t("auth.security.passkeysBody")}
      icon={<Fingerprint aria-hidden className="size-5" />}
      title={t("auth.security.passkeys")}
    >
      {adding ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void add(e)}>
          <TextField className="min-w-0 flex-1" value={name} onChange={setName}>
            <Label>{t("auth.security.passkeyName")}</Label>
            <Input autoFocus maxLength={60} placeholder={t("auth.security.passkeyNameHint")} />
          </TextField>
          <Button isPending={busy} type="submit">
            {t("auth.security.continue")}
          </Button>
          <Button variant="ghost" onPress={() => setAdding(false)}>
            {t("auth.security.cancel")}
          </Button>
        </form>
      ) : null}
      {list.isPending ? (
        <Spinner size="sm" />
      ) : !list.data?.length ? (
        <p className="type-small text-muted">{t("auth.security.noPasskeys")}</p>
      ) : (
        <ul className="divide-y divide-separator">
          {list.data.map((p) => {
            const label = p.name ?? t("auth.security.passkeyUnnamed");
            return (
              <li key={p.id} className="flex min-h-12 items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{label}</span>
                  <span className="type-small text-muted">
                    {t("auth.security.addedOn", { date: fmtDate(p.createdAt, locale) })}
                  </span>
                </span>
                <Button
                  isIconOnly
                  aria-label={t("auth.security.removeNamed", { name: label })}
                  size="sm"
                  variant="ghost"
                  isPending={removing === p.id}
                  onPress={() => void remove(p)}
                >
                  <TrashBin aria-hidden className="size-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

type TwoFactorFlow =
  | { kind: "idle" }
  | { kind: "password"; action: "enable" | "disable" | "regenerate" }
  | { kind: "scan"; uri: string; secret: string; qr: string | null; codes: readonly string[] }
  | { kind: "codes"; codes: readonly string[] };

export function TwoFactorCard() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const session = useQuery({ queryKey: KEYS.session, queryFn: () => identity.session() });
  const on = session.data?.twoFactorEnabled === true;
  const status = useMySecurity().data;
  const left = status?.backupCodesRemaining;
  // CON-023: the academy requires a factor and two-step is the only one — it can't go (the server
  // refuses too); a passkey first.
  const required = status?.requirement === "required" && status.passkeys === 0;
  // CON-015: an account without a password chooses one here instead of "confirming" it.
  const hasPassword = useHasPassword();
  const policy = usePasswordPolicy();
  const stepUp = useConfirmSecondFactor();
  const refreshStatus = useRefreshMySecurity();
  const [flow, setFlow] = useState<TwoFactorFlow>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (flow.kind !== "scan" || flow.qr) return;
    let live = true;
    void QRCode.toDataURL(flow.uri, { margin: 1, width: 192 }).then((qr) => {
      if (live) setFlow((f) => (f.kind === "scan" ? { ...f, qr } : f));
    });
    return () => {
      live = false;
    };
  }, [flow]);

  const reset = () => {
    setFlow({ kind: "idle" });
    setPassword("");
    setCode("");
    setError(null);
  };
  const choosing = flow.kind === "password" && flow.action === "enable" && hasPassword === false;

  async function withPassword(e: FormEvent) {
    e.preventDefault();
    if (flow.kind !== "password") return;
    if (flow.action === "disable" && code.length !== 6) return setError(t("auth.twoFactor.empty"));
    setBusy(true);
    setError(null);
    try {
      if (flow.action === "enable") {
        if (choosing) {
          await identity.setPassword({ newPassword: password });
          void qc.invalidateQueries({ queryKey: KEYS.accounts });
        }
        const r = await identity.enrollTwoFactor({ password });
        const secret = new URL(r.totpURI).searchParams.get("secret") ?? "";
        setFlow({ kind: "scan", uri: r.totpURI, secret, qr: null, codes: r.backupCodes });
      } else if (flow.action === "disable") {
        // A fresh second factor first (CON-023): the server refuses "off" without one.
        try {
          await stepUp.mutateAsync({ code });
        } catch {
          setError(t("auth.twoFactor.invalid"));
          return;
        }
        await identity.disableTwoFactor({ password });
        notify.success(t("auth.security.twoFactorOff"));
        reset();
        await Promise.all([qc.invalidateQueries({ queryKey: KEYS.session }), refreshStatus()]);
      } else {
        const codes = await identity.regenerateBackupCodes({ password });
        setFlow({ kind: "codes", codes });
        void refreshStatus();
      }
      setPassword("");
      setCode("");
    } catch (err) {
      const refused = newPasswordError(err);
      const detail = isIdentityError(err) ? (err.detail ?? "") : "";
      setError(
        refused
          ? t.dynamic(refused, refused)
          : isIdentityError(err, "invalid_credentials")
            ? t("auth.security.wrongPassword")
            : detail === "TWO_FACTOR_REQUIRED_BY_ACADEMY"
              ? t("auth.security.requiredCantTurnOff")
              : detail === "TWO_FACTOR_STEP_UP_REQUIRED"
                ? t("auth.twoFactor.invalid")
                : t("auth.security.error"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function activate(e: FormEvent) {
    e.preventDefault();
    if (flow.kind !== "scan") return;
    if (code.length !== 6) return setError(t("auth.twoFactor.empty"));
    setBusy(true);
    setError(null);
    try {
      await identity.confirmTwoFactor({ code });
      notify.success(t("auth.security.twoFactorOn"));
      setFlow({ kind: "codes", codes: flow.codes });
      setCode("");
      await Promise.all([qc.invalidateQueries({ queryKey: KEYS.session }), refreshStatus()]);
    } catch {
      setError(t("auth.twoFactor.invalid"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      action={
        flow.kind === "idle" ? (
          <div className="flex flex-wrap items-center gap-2">
            <Chip color={on ? "success" : "default"} size="sm" variant="soft">
              <Chip.Label>{t(on ? "auth.security.on" : "auth.security.off")}</Chip.Label>
            </Chip>
            {on && left != null ? (
              <span className="type-small text-muted">
                {t("auth.security.backupLeft", { count: left })}
              </span>
            ) : null}
            {on ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => setFlow({ kind: "password", action: "regenerate" })}
                >
                  {t("auth.security.regenerate")}
                </Button>
                {required ? null : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onPress={() => setFlow({ kind: "password", action: "disable" })}
                  >
                    {t("auth.security.turnOff")}
                  </Button>
                )}
              </>
            ) : (
              <Button size="sm" onPress={() => setFlow({ kind: "password", action: "enable" })}>
                {t("auth.security.turnOn")}
              </Button>
            )}
          </div>
        ) : null
      }
      body={t("auth.security.twoFactorBody")}
      icon={<ShieldCheck aria-hidden className="size-5" />}
      title={t("auth.security.twoFactor")}
    >
      {on && required && flow.kind === "idle" ? (
        <p className="type-small text-muted">{t("auth.security.requiredCantTurnOff")}</p>
      ) : null}
      {flow.kind === "password" ? (
        <form className="space-y-3" onSubmit={(e) => void withPassword(e)}>
          <p className="type-small text-muted">
            {t(
              choosing
                ? "auth.security.setPasswordFirst"
                : flow.action === "disable"
                  ? "auth.security.turnOffBody"
                  : "auth.security.confirmPasswordBody",
            )}
          </p>
          {flow.action === "disable" ? (
            <OtpField
              autoFocus
              kind="totp"
              label={t("auth.security.enterCode")}
              value={code}
              onChange={(v) => {
                setCode(v);
                setError(null);
              }}
            />
          ) : null}
          <PasswordField
            autoFocus={flow.action !== "disable"}
            autoComplete={choosing ? "new-password" : "current-password"}
            errorMessage={error}
            isInvalid={Boolean(error)}
            label={t(choosing ? "auth.security.newPassword" : "auth.security.confirmPassword")}
            name="password"
            value={password}
            onChange={(v) => {
              setPassword(v);
              setError(null);
            }}
          />
          {choosing ? <PolicyChecklist password={password} policy={policy} /> : null}
          <div className="flex gap-2">
            <Button isPending={busy} type="submit">
              {t("auth.security.continue")}
            </Button>
            <Button variant="ghost" onPress={reset}>
              {t("auth.security.cancel")}
            </Button>
          </div>
        </form>
      ) : flow.kind === "scan" ? (
        <form className="space-y-4" onSubmit={(e) => void activate(e)}>
          <p className="type-small">{t("auth.security.scan")}</p>
          <div className="flex flex-wrap items-center gap-4">
            {flow.qr ? (
              <img
                alt={t("auth.security.qrAlt")}
                className="size-48 rounded-md bg-white p-2"
                src={flow.qr}
              />
            ) : (
              <Spinner />
            )}
            <div className="min-w-0 space-y-1">
              <p className="type-caption text-muted">{t("auth.security.setupKey")}</p>
              <p className="font-mono text-sm break-all select-all" dir="ltr">
                {flow.secret.replace(/(.{4})/g, "$1 ").trim()}
              </p>
            </div>
          </div>
          <OtpField
            errorMessage={error}
            kind="totp"
            label={t("auth.security.enterCode")}
            value={code}
            onChange={(v) => {
              setCode(v);
              setError(null);
            }}
          />
          <div className="flex gap-2">
            <Button isPending={busy} type="submit">
              {t("auth.security.activate")}
            </Button>
            <Button variant="ghost" onPress={reset}>
              {t("auth.security.cancel")}
            </Button>
          </div>
        </form>
      ) : flow.kind === "codes" ? (
        <BackupCodes codes={flow.codes} onDone={reset} />
      ) : null}
    </Section>
  );
}

function SessionsCard() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: KEYS.sessions, queryFn: () => identity.listSessions() });

  const [pending, setPending] = useState<string | null>(null);

  async function revoke(s: SessionSummary) {
    setPending(s.sessionId);
    try {
      await identity.revokeSession(s.sessionId);
      await qc.invalidateQueries({ queryKey: KEYS.sessions });
    } catch {
      notify.danger(t("auth.security.error"));
    } finally {
      setPending(null);
    }
  }

  async function revokeOthers() {
    setPending("others");
    try {
      await identity.revokeOtherSessions();
      notify.success(t("auth.security.signedOutOthers"));
      await qc.invalidateQueries({ queryKey: KEYS.sessions });
    } catch {
      notify.danger(t("auth.security.error"));
    } finally {
      setPending(null);
    }
  }

  const others = (list.data ?? []).filter((s) => !s.current).length;
  return (
    <Section
      action={
        others > 0 ? (
          <Button
            isPending={pending === "others"}
            size="sm"
            variant="secondary"
            onPress={() => void revokeOthers()}
          >
            {t("auth.security.signOutOthers")}
          </Button>
        ) : null
      }
      body={t("auth.security.sessionsBody")}
      icon={<Display aria-hidden className="size-5" />}
      title={t("auth.security.sessions")}
    >
      {list.isPending ? (
        <Spinner size="sm" />
      ) : (
        <ul className="divide-y divide-separator">
          {(list.data ?? []).map((s) => (
            <li key={s.sessionId} className="flex min-h-12 items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-medium">
                  {s.current
                    ? t("auth.security.thisDevice")
                    : (s.device ?? t("auth.security.unknownDevice"))}
                </span>
                <span className="type-small text-muted">
                  {t("auth.security.lastActive", {
                    date: fmtDate(s.lastActiveAt ?? s.createdAt, locale),
                  })}
                </span>
              </span>
              {s.current ? null : (
                <Button
                  isPending={pending === s.sessionId}
                  size="sm"
                  variant="ghost"
                  onPress={() => void revoke(s)}
                >
                  {t("auth.security.signOutDevice")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/**
 * UAE PASS link / unlink. Shown where the server offers UAE PASS (the identifier lookup says so)
 * or the account already has it linked. Linking runs from this signed-in session only and comes
 * back here with `?uaepass=linked|error`; the server refuses unlinking the last sign-in method.
 */
function UaePassCard() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const user = useConsoleSession().me?.user;
  const [params, setParams] = useSearchParams();
  const offered = useSignInOptions().providers.includes(UAE_PASS);
  const accounts = useQuery({
    queryKey: KEYS.accounts,
    queryFn: () => identity.listLinkedAccounts(),
  });
  const [busy, setBusy] = useState(false);

  // The provider sends the browser back here: say how it went once, then drop the marker.
  const outcome = params.get("uaepass");
  useEffect(() => {
    if (outcome !== "linked" && outcome !== "error") return;
    if (outcome === "linked") notify.success(t("auth.uaePass.linked"));
    else notify.danger(t("auth.uaePass.linkFailed"));
    setParams(
      (p) => {
        p.delete("uaepass");
        return p;
      },
      { replace: true },
    );
  }, [outcome, setParams, t]);

  const linked = accounts.data?.find((a) => a.provider === UAE_PASS);
  if (!linked && !offered) return null;
  const canUnlink = (accounts.data?.length ?? 0) > 1;

  async function link() {
    setBusy(true);
    const here = `${window.location.origin}/me/security`;
    try {
      const { url } = await identity.linkSocial({
        provider: UAE_PASS,
        callbackURL: `${here}?uaepass=linked`,
        errorCallbackURL: `${here}?uaepass=error`,
      });
      window.location.assign(url);
    } catch {
      notify.danger(t("auth.uaePass.linkFailed"));
      setBusy(false);
    }
  }

  async function unlink(id: string) {
    setBusy(true);
    try {
      await identity.unlinkAccount(id);
      notify.success(t("auth.uaePass.unlinked"));
      await qc.invalidateQueries({ queryKey: KEYS.accounts });
    } catch {
      notify.danger(t("auth.security.error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      action={
        linked ? (
          <Button
            isDisabled={!canUnlink}
            isPending={busy}
            size="sm"
            variant="secondary"
            onPress={() => void unlink(linked.id)}
          >
            {t("auth.uaePass.unlink")}
          </Button>
        ) : null
      }
      body={t("auth.uaePass.body")}
      icon={<ShieldCheck aria-hidden className="size-5" />}
      title={t("auth.uaePass.title")}
    >
      {accounts.isPending ? (
        <Spinner size="sm" />
      ) : linked ? (
        <div className="space-y-1">
          <Chip color="success" size="sm" variant="soft">
            <Chip.Label>
              {t("auth.uaePass.linkedOn", { date: fmtDate(linked.createdAt, locale) })}
            </Chip.Label>
          </Chip>
          {user?.verifiedIdentity?.verified ? (
            <Chip color="success" size="sm" variant="primary">
              <ShieldCheck aria-hidden className="size-3" />
              <Chip.Label>{t("auth.uaePass.verified")}</Chip.Label>
            </Chip>
          ) : null}
          {/* 16.6: the names UAE PASS confirmed (never the Emirates ID number). */}
          {user?.verifiedIdentity?.verified &&
          (user.verifiedIdentity.nameEn || user.verifiedIdentity.nameAr) ? (
            <p className="type-small text-muted">
              {t("auth.uaePass.verifiedNames")}{" "}
              {[user.verifiedIdentity.nameEn, user.verifiedIdentity.nameAr]
                .filter(Boolean)
                .map((n) => (
                  <bdi key={n} className="me-2 font-medium text-foreground">
                    {n}
                  </bdi>
                ))}
            </p>
          ) : null}
          {canUnlink ? null : (
            <p className="type-small text-muted">{t("auth.uaePass.unlinkLast")}</p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="type-small text-muted">{t("auth.uaePass.notLinked")}</p>
          <p className="type-caption text-muted">{t("identity.uaePass.consent")}</p>
          <UaePassButton isPending={busy} label="auth.uaePass.link" onPress={() => void link()} />
        </div>
      )}
    </Section>
  );
}
