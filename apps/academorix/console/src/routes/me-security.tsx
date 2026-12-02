import {
  isApiError,
  stableErrorCode,
  type MySignInEvent,
  type TrustedDevice,
} from "@academorix/api";
import {
  useChangeMyPassword,
  useFlag,
  useForgetMyTrustedDevice,
  useForgetMyTrustedDevices,
  useMySecurity,
  useMySignInHistory,
  useMyTrustedDevices,
  useRefreshMySecurity,
  useRequestAccountDeletion,
} from "@academorix/api/react";
import { RETENTION_WINDOWS } from "@academorix/domain";
import {
  BACKUP_CODE_COUNT,
  backupCodesView,
  isIdentityError,
  isUaePassSop1Error,
  passkeyFailure,
  twoFactorEnrolStart,
  UAE_PASS,
  uaePassAuthorizationParams,
  type PasskeySummary,
  type SessionSummary,
} from "@academorix/identity";
import {
  CircleCheck,
  CircleInfo,
  ClockArrowRotateLeft,
  Display,
  FileText,
  Fingerprint,
  Globe,
  Key,
  ShieldCheck,
  ShieldExclamation,
  Smartphone,
  TrashBin,
  TriangleExclamation,
} from "@gravity-ui/icons";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Link as HeroLink,
  Input,
  Label,
  Spinner,
  TextField,
} from "@heroui/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { lazy, Suspense, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";

import { BackupCodes } from "@/components/auth/backup-codes";
import {
  deviceName,
  parseUserAgent,
  relativeTime,
  type DeviceKind,
} from "@/components/auth/session-device";
import { UaePassButton } from "@/components/auth/uae-pass-button";
import { notify } from "@/components/platform/notify";
import { OtpField } from "@/components/auth/otp-field";
import { ConfirmDialog } from "@/components/dashboard/crud";
import { ReasonDialog } from "@/components/dashboard/reason-dialog";
import {
  deletionRefusal,
  deletionWordMatches,
  type DeletionRefusal,
} from "@/components/dashboard/security/delete-account-model";
import { DrawerFacts, OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { PageShell } from "@/components/dashboard/layout";
import { MyVerificationChecks } from "@/components/dashboard/people/verification-checks";
import {
  historyMethodKey,
  historyOutcome,
  historyPlace,
  passwordErrorField,
  type PasswordFormField,
} from "@/components/dashboard/security/account-changes-model";
import { useConfirmThenRetry } from "@/components/dashboard/security/confirm-then-retry";
import {
  trustedDeviceKind,
  trustedDevicesEmptyKey,
  trustedDevicesInOrder,
  trustedDeviceWords,
} from "@/components/dashboard/security/trusted-devices-model";
import { usePasswordPolicy } from "@/components/auth/policy-checklist";
import { CountryFlag } from "@/components/platform/country-flag";
import { PasswordField } from "@/components/password-field/password-field";
import {
  useConsoleSession,
  useOptionalConsoleSession,
} from "@/components/console-session/console-session";
import { isDesktop } from "@/functions/desktop-env.function";
import { formatDate, formatDateTime } from "@/components/dashboard/format";
import { useI18n, useTn } from "@/components/i18n/i18n";
import { identity } from "@/functions/identity.function";
import { reportPasskeyFailure } from "@/functions/passkey-failure";
import { Notice } from "@/components/platform";
import { StatusChip } from "@/components/platform/status";
import { currentFirst } from "@/components/dashboard/settings-r178/model";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";

/*
 * "Sign-in & security" (/me/security) — the person's own factors (spec 044, Requirement 6):
 *
 *   Passkeys           list (name, date), add (the WebAuthn registration ceremony), remove (6.1)
 *   Two-step           turn on: password (only for an account that has one: identity allows a
 *                      passwordless enrolment, ACA-2432) → QR code + setup key → first code →
 *                      backup codes shown once behind "I saved these codes" (6.2, 6.3); turn off
 *   Backup codes       ACA-2764 (board Account): every account with a passkey or an app has
 *                      ten; "N of 10 left", a nudge at 2 or fewer, "Make new codes" (a fresh
 *                      second step, then the new set shown once; the old set stops working). A
 *                      passkey added here hands back the codes issued with it, shown once.
 *   Password           change it (the current one), or set a first one (a fresh "Confirm it's
 *                      you"); "Sign out other devices" on by default (ACA-2771, behind
 *                      identity.accountChanges)
 *   Signed-in devices  every session, sign one out, or every other one (6.8)
 *   Trusted devices    where the sign-in's second step is skipped (ACA-2770, board Account, the
 *                      session rows' language): label, kind, added, last used, until; "Forget" one
 *                      or all. Shown while identity.trustedDevices is on or a device is listed
 *   Recent sign-ins    the last 90 days: device, way in, country, and the refused password tries
 *                      (ACA-2771)
 *   UAE PASS           link / unlink the national digital identity (backlog 16.4, ADR 0011 §5)
 *   Delete account     the account in every academy (ACA-2557, Legal v2.2 T10), the same request as
 *                      the app's: type DELETE, every session ends, the data is erased within 30 days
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
  uaePassOffered: ["identity", "uaePassOffered"] as const,
};

/** The accounts query key: the linked sign-ins on this page and on `/account` share it, so a change shows on both. */
export const LINKED_ACCOUNTS_KEY = KEYS.accounts;

/** The cards alone: the account drawer shows them; the page wraps them in its shell. */
export function MySecurityPanel() {
  return (
    <div className="space-y-6">
      <BackToSetup />
      <RequirementBanner />
      <PasskeysCard />
      <TwoFactorCard />
      <BackupCodesCard />
      <PasswordCard />
      <UaePassCard returnPath="/me/security" />
      <MyVerificationChecks />
      <SessionsCard />
      <TrustedDevicesCard />
      <SignInHistoryCard />
      <DeleteAccountCard />
    </div>
  );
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
      <MySecurityPanel />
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
  const { t } = useI18n();
  const s = useMySecurity().data;
  if (!s || s.requirement !== "required") return null;
  const enrolled = s.passkeys > 0 || s.totp;
  // ACA-2764: backup codes are part of the requirement; with a factor but none left, say so.
  const met = enrolled && !s.backupCodesNeeded;
  const text = met
    ? t(s.passkeys > 0 ? "auth.security.requiredMetPasskey" : "auth.security.requiredMet")
    : enrolled
      ? t("auth.security.requiredCodes")
      : s.enrolmentDue
        ? t("auth.security.requiredNow")
        : t("auth.security.requiredBy", { date: fmtDate(s.graceEndsAt) });
  return (
    <Notice icon={ShieldCheck} kind={met ? "success" : "warning"}>
      {text}
    </Notice>
  );
}

/**
 * One card of the page: an icon tile, a title and a line, an optional action beside them, then the
 * body. The account page (`/account`) draws its cards with the same one.
 */
export function Section({
  icon,
  title,
  body,
  action,
  children,
  id,
}: {
  id?: string;
  icon: React.ReactNode;
  title: string;
  body: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Card className="space-y-4 p-5" id={id}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-surface bg-surface-secondary">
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

/** The passkeys card, which two-step points to when the account has no password. */
const PASSKEYS_CARD = "security-passkeys";

/**
 * ACA-2437: sign out, then sign in again with a factor and come back to Security. The cards also
 * render in onboarding, outside the console's session and router (ACA-2143), so no hook here
 * requires either; the page reloads into sign-in.
 */
function useSignInAgain() {
  const session = useOptionalConsoleSession();
  return () => {
    void (session ? session.signOut() : identity.signOut()).finally(() => {
      window.location.assign(`/sign-in?next=${encodeURIComponent("/me/security")}`);
    });
  };
}

// Desktop app only: its words load with it (the web build does not carry it).
const DesktopPasskeyNote = __DESKTOP__
  ? lazy(() => import("@/components/auth/desktop-passkey-note"))
  : null;

/** The shared formatters: the person's date and time format (spec 051 D4), never the bare language. */
const fmtDate = (iso: string | null) => (iso ? formatDate(iso) : "");

/** The member's passkeys (name, date), the list both the card and the set-up step read. */
export const usePasskeyList = () =>
  useQuery({ queryKey: KEYS.passkeys, queryFn: () => identity.listPasskeys() });

/**
 * Add a passkey: the WebAuthn ceremony, "Confirm it's you" when identity asks for it (ACA-2432,
 * ACA-2769), the toast, and the refreshed list and status. `register` answers whether one was
 * added. `available` is false in the desktop app, whose window can't make a passkey (the prompt
 * fails with NotAllowedError), so the action is not offered there. `codes` is the one-time view of
 * the backup codes issued with the new passkey (ACA-2764), null when none were. Render `dialog` and
 * `codes` once wherever the hook is used.
 */
export function useAddPasskey() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const refreshStatus = useRefreshMySecurity();
  const [busy, setBusy] = useState(false);
  // ACA-2764: the backup codes issued with a new passkey (an account that had none left), shown
  // once here; never stored anywhere else.
  const [issued, setIssued] = useState<readonly string[]>([]);
  // Once the account has a factor, a change needs a fresh "Confirm it's you" (ACA-2432, ACA-2769):
  // a passkey on this session, a code, or a backup code, then the change runs once more. Setting up
  // the first factor needs one too: the code emailed to the member's own address (ACA-2769 D1).
  const retry = useConfirmThenRetry();

  async function register(passkeyName: string): Promise<boolean> {
    setBusy(true);
    try {
      const added = await retry.run(t("auth.security.addPasskey"), () =>
        identity.registerPasskey(passkeyName ? { name: passkeyName } : undefined),
      );
      setIssued(added.backupCodes);
      notify.success(t("auth.security.passkeyAdded"));
      await Promise.all([qc.invalidateQueries({ queryKey: KEYS.passkeys }), refreshStatus()]);
      return true;
    } catch (err) {
      // Say why: a refusal of the change itself, else the passkey's reason in plain words (a wrong
      // RP id is a SecurityError). A closed prompt says nothing (ui.md 5g.8).
      const line = refusalLine(err, retry, t);
      reportPasskeyFailure(err, "register");
      const failure = passkeyFailure(err, { ceremony: "register", otherWay: false });
      if (line) notify.danger(line);
      else if (line === null && !failure.cancelled) notify.danger(t(failure.copyKey));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const codes =
    issued.length > 0 ? <BackupCodes codes={issued} onDone={() => setIssued([])} /> : null;
  return { register, busy, dialog: retry.dialog, codes, available: !isDesktop() };
}

/** Exported for onboarding's inline security step (row 20.24). */
/**
 * `once`: the onboarding step, where the job is done after the first passkey. The add action
 * goes away once one exists; more devices are added from Sign-in and security.
 */
export function PasskeysCard({ once = false }: { once?: boolean } = {}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const list = usePasskeyList();
  const refreshStatus = useRefreshMySecurity();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  // Removing a passkey can lock someone out and can't be undone: a dialog (ui.md, "Confirming").
  const [confirming, setConfirming] = useState<PasskeySummary | null>(null);
  const [name, setName] = useState("");
  const addPasskey = useAddPasskey();
  const busy = addPasskey.busy;
  // Once the account has a factor, a change needs a fresh "Confirm it's you" (ACA-2432, ACA-2769).
  const retry = useConfirmThenRetry();
  const inApp = !addPasskey.available;

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await addPasskey.register(name.trim())) {
      setAdding(false);
      setName("");
    }
  }

  async function remove(p: PasskeySummary): Promise<void> {
    setRemoving(p.id);
    try {
      await retry.run(t("auth.security.removePasskeyConfirm"), () => identity.removePasskey(p.id));
      notify.success(t("auth.security.passkeyRemoved"));
      await Promise.all([qc.invalidateQueries({ queryKey: KEYS.passkeys }), refreshStatus()]);
    } catch (err) {
      const line = refusalLine(err, retry, t);
      if (line !== "") notify.danger(line ?? t("auth.security.error"));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <Section
      id={PASSKEYS_CARD}
      action={
        inApp || adding || (once && (list.data?.length ?? 0) > 0) ? null : (
          <Button
            id={`${PASSKEYS_CARD}-add`}
            size="sm"
            variant="secondary"
            onPress={() => setAdding(true)}
          >
            {t(
              (list.data?.length ?? 0) > 0
                ? "auth.security.addAnotherPasskey"
                : "auth.security.addPasskey",
            )}
          </Button>
        )
      }
      body={t("auth.security.passkeysBody")}
      icon={<Fingerprint aria-hidden className="size-5" />}
      title={t("auth.security.passkeys")}
    >
      {inApp && DesktopPasskeyNote ? (
        <Suspense fallback={null}>
          <DesktopPasskeyNote />
        </Suspense>
      ) : null}
      {adding && !inApp ? (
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
      {addPasskey.codes}
      {list.isPending ? (
        <RowsSkeleton label={t("auth.security.passkeys")} rows={2} />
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
                    {t("auth.security.addedOn", { date: fmtDate(p.createdAt) })}
                  </span>
                </span>
                <Button
                  isIconOnly
                  aria-label={t("auth.security.removeNamed", { name: label })}
                  size="sm"
                  variant="ghost"
                  isPending={removing === p.id}
                  onPress={() => setConfirming(p)}
                >
                  <TrashBin aria-hidden className="size-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        isOpen={confirming !== null}
        spec={{
          title: t("auth.security.removePasskeyTitle"),
          body: t("auth.security.removePasskeyBody", {
            name: confirming?.name ?? t("auth.security.passkeyUnnamed"),
          }),
          confirmLabel: t("auth.security.removePasskeyConfirm"),
        }}
        onConfirm={async () => {
          if (confirming) await remove(confirming);
        }}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
      />
      {retry.dialog}
      {addPasskey.dialog}
    </Section>
  );
}

/**
 * A factor change identity refused for this session (ACA-2432), as the line to show: "" when the
 * person closed "Confirm it's you" (nothing to say), null when it is not such a refusal (the
 * caller's own line). A refusal a code can answer opened the dialog already (`useConfirmThenRetry`).
 */
function refusalLine(
  err: unknown,
  retry: ReturnType<typeof useConfirmThenRetry>,
  t: ReturnType<typeof useI18n>["t"],
): string | null {
  const key = retry.message(err);
  if (key === "declined") return "";
  return key ? t(key) : null;
}

type TwoFactorFlow =
  | { kind: "idle" }
  | { kind: "password"; action: "enable" | "disable" }
  | { kind: "scan"; uri: string; secret: string; qr: string | null; codes: readonly string[] }
  | { kind: "codes"; codes: readonly string[] };

export function TwoFactorCard() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const session = useQuery({ queryKey: KEYS.session, queryFn: () => identity.session() });
  const on = session.data?.twoFactorEnabled === true;
  const mine = useMySecurity().data;
  // A passkey already is a second factor (something you have + your fingerprint, face or PIN).
  const hasPasskey = (mine?.passkeys ?? 0) > 0;
  const refreshStatus = useRefreshMySecurity();
  const [flow, setFlow] = useState<TwoFactorFlow>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // "Turn on" for an account with no password: it starts at once, its own wait on its own button.
  const [starting, setStarting] = useState(false);
  // Turn off for an account with no password: no password step, the wait on its button.
  const [direct, setDirect] = useState<"disable" | null>(null);
  // Once the account has a factor, a change needs a fresh "Confirm it's you" (ACA-2432, ACA-2769):
  // a passkey on this session, a code, or a backup code, then the change runs once more. Setting up
  // the first factor needs one too: the code emailed to the member's own address (ACA-2769 D1).
  const retry = useConfirmThenRetry();
  const noPassword = mine?.hasPassword === false;

  const turnOff = (pw?: string) =>
    retry.run(t("auth.security.turnOff"), () =>
      identity.disableTwoFactor(pw ? { password: pw } : {}),
    );
  /**
   * Turn off for an account with no password: nothing to re-type, so it runs at once (identity's
   * own guard asks this session to have proved a factor; "Confirm it's you" answers that). An
   * account with a password goes through the password step below. New backup codes live on their
   * own card (`BackupCodesCard`, ACA-2764).
   */
  async function withoutPassword() {
    if (direct) return;
    setDirect("disable");
    setError(null);
    try {
      await turnOff();
      notify.success(t("auth.security.twoFactorOff"));
      reset();
      await Promise.all([qc.invalidateQueries({ queryKey: KEYS.session }), refreshStatus()]);
    } catch (err) {
      const line = refusalLine(err, retry, t);
      if (line !== "") notify.danger(line ?? t("auth.security.error"));
    } finally {
      setDirect(null);
    }
  }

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

  async function withPassword(e: FormEvent) {
    e.preventDefault();
    if (flow.kind !== "password") return;
    await run(flow.action, password);
  }

  // oxlint-disable-next-line no-shadow -- the password passed in is the one being confirmed; the field state is left as it is (2FA: logic left as it is)
  async function run(action: "enable" | "disable", password: string): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      if (action === "enable") {
        // A first factor needs a fresh "Confirm it's you" too (ACA-2769 D1: for an account with no
        // factor, the emailed code); the refusal comes before the password is read, so the same
        // password goes again once confirmed.
        const r = await retry.run(t("auth.security.activate"), () =>
          identity.enrollTwoFactor({ password }),
        );
        const secret = new URL(r.totpURI).searchParams.get("secret") ?? "";
        setFlow({ kind: "scan", uri: r.totpURI, secret, qr: null, codes: r.backupCodes });
      } else {
        await turnOff(password);
        notify.success(t("auth.security.twoFactorOff"));
        reset();
        await Promise.all([qc.invalidateQueries({ queryKey: KEYS.session }), refreshStatus()]);
      }
      setPassword("");
    } catch (err) {
      const line = refusalLine(err, retry, t);
      if (line === "") return;
      setError(
        isIdentityError(err, "invalid_credentials")
          ? t("auth.security.wrongPassword")
          : (line ?? t("auth.security.error")),
      );
    } finally {
      setBusy(false);
    }
  }

  /**
   * "Turn on". An account with no password (it signs in with a passkey, a link or a code) starts
   * at once: identity's two-factor allows it (`twoFactorEnrolStart`, shared with Ops). An account
   * with a password re-proves it first; so does one the server says has one after all.
   */
  async function turnOn() {
    if (twoFactorEnrolStart(mine?.hasPassword) === "password")
      return setFlow({ kind: "password", action: "enable" });
    if (starting) return;
    setStarting(true);
    setError(null);
    try {
      const r = await retry.run(t("auth.security.turnOn"), () => identity.enrollTwoFactor({}));
      const secret = new URL(r.totpURI).searchParams.get("secret") ?? "";
      setFlow({ kind: "scan", uri: r.totpURI, secret, qr: null, codes: r.backupCodes });
    } catch (err) {
      if (isIdentityError(err, "invalid_credentials"))
        setFlow({ kind: "password", action: "enable" });
      else {
        const line = refusalLine(err, retry, t);
        if (line !== "") notify.danger(line ?? t("auth.security.error"));
      }
    } finally {
      setStarting(false);
    }
  }

  async function activate(e: FormEvent) {
    e.preventDefault();
    if (flow.kind !== "scan") return;
    if (code.length !== 6) return setError(t("auth.twoFactor.empty"));
    setBusy(true);
    setError(null);
    try {
      // Finishing it needs the same fresh confirm (ACA-2769 D1); past its few minutes identity
      // refuses, "Confirm it's you" opens, and the code goes once more.
      await retry.run(t("auth.security.activate"), () => identity.confirmTwoFactor({ code }));
      notify.success(t("auth.security.twoFactorOn"));
      setFlow({ kind: "codes", codes: flow.codes });
      setCode("");
      await Promise.all([qc.invalidateQueries({ queryKey: KEYS.session }), refreshStatus()]);
    } catch (err) {
      // A refusal is not a wrong code: say what it is; a closed dialog says nothing.
      const line = refusalLine(err, retry, t);
      if (line !== "") setError(line ?? t("auth.twoFactor.invalid"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      action={
        flow.kind === "idle" ? (
          <div className="flex flex-wrap items-center gap-2">
            {/* Off without a passkey is a gap: warning, not grey (S7). With a passkey the
                authenticator app is only a backup, so it stays neutral. */}
            {on ? (
              <StatusChip icon={CircleCheck} label={t("auth.security.on")} tone="success" />
            ) : hasPasskey ? (
              <StatusChip
                icon={CircleInfo}
                label={t("auth.security.optionalBackup")}
                tone="default"
              />
            ) : (
              <StatusChip
                icon={TriangleExclamation}
                label={t("auth.security.off")}
                tone="warning"
              />
            )}
            {on ? (
              <Button
                isPending={direct === "disable"}
                size="sm"
                variant="ghost"
                onPress={() =>
                  noPassword
                    ? void withoutPassword()
                    : setFlow({ kind: "password", action: "disable" })
                }
              >
                {t("auth.security.turnOff")}
              </Button>
            ) : (
              <Button
                isPending={starting}
                size="sm"
                variant={hasPasskey ? "secondary" : undefined}
                onPress={() => void turnOn()}
              >
                {t("auth.security.turnOn")}
              </Button>
            )}
          </div>
        ) : null
      }
      body={t(hasPasskey ? "auth.security.twoFactorBodyPasskey" : "auth.security.twoFactorBody")}
      icon={<ShieldCheck aria-hidden className="size-5" />}
      title={t("auth.security.twoFactor")}
    >
      {flow.kind === "password" ? (
        <form className="space-y-3" onSubmit={(e) => void withPassword(e)}>
          <p className="type-small text-muted">{t("auth.security.confirmPasswordBody")}</p>
          <PasswordField
            autoFocus
            autoComplete="current-password"
            errorMessage={error}
            isInvalid={Boolean(error)}
            label={t("auth.security.confirmPassword")}
            name="password"
            value={password}
            onChange={(v) => {
              setPassword(v);
              setError(null);
            }}
          />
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
                className="size-48 rounded-surface bg-white p-2"
                src={flow.qr}
              />
            ) : (
              <Spinner />
            )}
            <div className="min-w-0 space-y-1">
              <p className="type-caption text-muted">{t("auth.security.setupKey")}</p>
              <p className="font-mono type-small break-all select-all" dir="ltr">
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
      {retry.dialog}
    </Section>
  );
}

/**
 * Backup codes (ACA-2764; board Account, "Backup codes" row): every account with a passkey or an
 * authenticator app has ten single-use codes. The count is the server's (`GET /identity/me/security`);
 * "Make new codes" asks for a fresh second step when the session has none ("Confirm it's you"),
 * then shows the new set once. The old set stops working the moment the new one is made, so a
 * dialog asks first. Nothing here stores a code.
 */
export function BackupCodesCard() {
  const { t } = useI18n();
  const mine = useMySecurity().data;
  const refreshStatus = useRefreshMySecurity();
  // Once the account has a factor, a change needs a fresh "Confirm it's you" (ACA-2769).
  const retry = useConfirmThenRetry();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<readonly string[]>([]);
  const { hasFactor, left, low } = backupCodesView({
    passkeys: mine?.passkeys ?? 0,
    totp: mine?.totp === true,
    backupCodesRemaining: mine?.backupCodesRemaining,
  });

  async function makeNew(): Promise<void> {
    setBusy(true);
    try {
      const made = await retry.run(t("auth.security.makeNewCodes"), () =>
        identity.regenerateBackupCodes({}),
      );
      setCodes(made);
      notify.success(t("auth.security.newCodesMade"));
      void refreshStatus();
    } catch (err) {
      const line = refusalLine(err, retry, t);
      if (line !== "") notify.danger(line ?? t("auth.security.error"));
    } finally {
      setBusy(false);
    }
  }

  const body = !hasFactor
    ? t("auth.security.backupNoFactor")
    : left === null
      ? t("auth.security.backupCodesBody")
      : t("auth.security.backupOfLeft", { left, total: BACKUP_CODE_COUNT });

  return (
    <Section
      action={
        hasFactor && codes.length === 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {low ? (
              <StatusChip
                icon={TriangleExclamation}
                label={t("auth.security.backupLowChip", { count: left ?? 0 })}
                tone="warning"
              />
            ) : null}
            <Button
              isPending={busy}
              size="sm"
              variant={low ? "primary" : "secondary"}
              onPress={() => setAsking(true)}
            >
              {t("auth.security.makeNewCodes")}
            </Button>
          </div>
        ) : null
      }
      body={body}
      icon={<FileText aria-hidden className="size-5" />}
      id="security-backup-codes"
      title={t("auth.security.backupCodes")}
    >
      {low && codes.length === 0 ? (
        <Notice icon={TriangleExclamation} kind="warning">
          {t("auth.security.backupLowNudge", { count: left ?? 0 })}
        </Notice>
      ) : null}
      {codes.length > 0 ? <BackupCodes codes={codes} onDone={() => setCodes([])} /> : null}
      <ConfirmDialog
        isOpen={asking}
        spec={{
          title: t("auth.security.makeNewCodesTitle"),
          body: t("auth.security.makeNewCodesBody"),
          confirmLabel: t("auth.security.makeNewCodes"),
        }}
        onConfirm={async () => {
          setAsking(false);
          await makeNew();
        }}
        onOpenChange={setAsking}
      />
      {retry.dialog}
    </Section>
  );
}

function DeviceIcon({ kind }: { kind: DeviceKind }) {
  const cls = "size-5";
  if (kind === "mobile" || kind === "tablet") return <Smartphone aria-hidden className={cls} />;
  if (kind === "desktop") return <Display aria-hidden className={cls} />;
  return <Globe aria-hidden className={cls} />;
}

/** The row's name: "Chrome on macOS", or "Unknown device" when the user agent says nothing. */
function describeSession(s: SessionSummary, t: ReturnType<typeof useI18n>["t"]) {
  const parsed = parseUserAgent(s.device);
  const name =
    deviceName(parsed, (browser, os) => t("auth.security.deviceName", { browser, os })) ??
    t("auth.security.unknownDevice");
  return { parsed, name, kind: parsed.kind };
}

const fmtDateTime = (iso: string | null) => (iso ? formatDateTime(iso) : "");

function SessionsCard() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: KEYS.sessions, queryFn: () => identity.listSessions() });

  const [pending, setPending] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const detail = (list.data ?? []).find((s) => s.sessionId === selected) ?? null;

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
        <RowsSkeleton label={t("auth.security.sessions")} rows={3} />
      ) : list.isError ? (
        <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <ul className="divide-y divide-separator">
          {currentFirst(list.data ?? []).map((s) => {
            const d = describeSession(s, t);
            return (
              <li key={s.sessionId} className="flex min-h-14 items-center gap-3 py-2">
                <button
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-control text-start hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus"
                  type="button"
                  onClick={() => setSelected(s.sessionId)}
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-surface bg-surface-secondary text-muted">
                    <DeviceIcon kind={d.kind} />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-medium">{d.name}</span>
                      {s.current ? (
                        <Chip color="accent" size="sm" variant="soft">
                          <Chip.Label>{t("auth.security.thisDevice")}</Chip.Label>
                        </Chip>
                      ) : null}
                    </span>
                    <span className="type-small block text-muted">
                      {t("auth.security.lastActive", {
                        date: relativeTime(s.lastActiveAt ?? s.createdAt, locale),
                      })}
                      <span className="sr-only">{`. ${t("auth.security.sessionDetails")}`}</span>
                    </span>
                  </span>
                </button>
                {s.current ? null : (
                  <Button
                    aria-label={`${t("auth.security.signOutDevice")}: ${d.name}`}
                    isPending={pending === s.sessionId}
                    size="sm"
                    variant="danger-soft"
                    onPress={() => void revoke(s)}
                  >
                    {t("auth.security.signOutDevice")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {detail ? (
        <OverlaySheet
          ariaLabel={t("auth.security.sessionDetails")}
          isOpen
          size="sm"
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        >
          <ResourceDrawer
            meta={
              detail.current ? (
                <Chip color="accent" size="sm" variant="soft">
                  <Chip.Label>{t("auth.security.thisDevice")}</Chip.Label>
                </Chip>
              ) : null
            }
            secondary={
              detail.current
                ? []
                : [
                    {
                      label: t("auth.security.signOutDevice"),
                      variant: "danger",
                      isPending: pending === detail.sessionId,
                      onPress: () => void revoke(detail).then(() => setSelected(null)),
                    },
                  ]
            }
            subtitle={t("auth.security.sessionDetailsBody")}
            title={describeSession(detail, t).name}
          >
            <DrawerFacts
              items={[
                {
                  label: t("auth.security.detail.browser"),
                  value:
                    describeSession(detail, t).parsed.browser ?? t("auth.security.detail.unknown"),
                },
                {
                  label: t("auth.security.detail.system"),
                  value: describeSession(detail, t).parsed.os ?? t("auth.security.detail.unknown"),
                },
                {
                  label: t("auth.security.detail.lastActive"),
                  value: fmtDateTime(detail.lastActiveAt ?? detail.createdAt),
                },
                {
                  label: t("auth.security.detail.signedIn"),
                  value: fmtDateTime(detail.createdAt),
                },
              ]}
            />
            <p className="type-small mt-4 text-muted">{t("auth.security.detail.noLocation")}</p>
          </ResourceDrawer>
        </OverlaySheet>
      ) : null}
    </Section>
  );
}

/** "Chrome on macOS", "Academorix app on iOS", or the browser alone when the system is unknown. */
function trustedDeviceName(d: TrustedDevice, t: ReturnType<typeof useI18n>["t"]): string {
  const w = trustedDeviceWords(d);
  return "key" in w ? t(w.key, { browser: w.browser, os: w.os }) : w.browser;
}

/**
 * Trusted devices (ACA-2770; board Account, the "Where you're signed in" rows): the devices that
 * skip the sign-in's second step until their date. Nothing here can sign anyone in: the list holds
 * coarse labels and dates only. Forgetting needs no step-up (it only takes trust away); every
 * device is also forgotten by a password change, an email change, a factor reset or a recovery.
 */
function TrustedDevicesCard() {
  const { t, locale } = useI18n();
  const on = useFlag("identity.trustedDevices");
  const list = useMyTrustedDevices();
  const forgetOne = useForgetMyTrustedDevice();
  const forgetAll = useForgetMyTrustedDevices();
  const [pending, setPending] = useState<string | null>(null);
  const devices = list.data?.devices ?? [];
  // Off and nothing listed: the card has nothing to say. A listed device stays forgettable. In a
  // support session the list is the member's own and is refused: the card is not shown.
  if (isApiError(list.error, "permission_denied")) return null;
  if (!on && devices.length === 0 && !list.isPending) return null;

  async function forget(d: TrustedDevice) {
    setPending(d.id);
    try {
      await forgetOne.mutateAsync({ id: d.id });
      notify.success(t("auth.security.trusted.forgotten"));
    } catch {
      notify.danger(t("auth.security.error"));
    } finally {
      setPending(null);
    }
  }

  async function forgetEvery() {
    setPending("all");
    try {
      await forgetAll.mutateAsync({});
      notify.success(t("auth.security.trusted.allForgotten"));
    } catch {
      notify.danger(t("auth.security.error"));
    } finally {
      setPending(null);
    }
  }

  return (
    <Section
      action={
        devices.length > 0 ? (
          <Button
            isPending={pending === "all"}
            size="sm"
            variant="secondary"
            onPress={() => void forgetEvery()}
          >
            {t("auth.security.trusted.forgetAll")}
          </Button>
        ) : null
      }
      body={t("auth.security.trusted.body")}
      icon={<ShieldCheck aria-hidden className="size-5" />}
      title={t("auth.security.trusted.title")}
    >
      {list.isPending ? (
        <RowsSkeleton label={t("auth.security.trusted.title")} rows={2} />
      ) : list.isError ? (
        <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
      ) : devices.length === 0 ? (
        <p className="type-small text-muted">
          {t(trustedDevicesEmptyKey(list.data?.offerDays ?? 0))}
        </p>
      ) : (
        <ul className="divide-y divide-separator">
          {trustedDevicesInOrder(devices).map((d) => {
            const name = trustedDeviceName(d, t);
            return (
              <li key={d.id} className="flex min-h-14 items-center gap-3 py-2">
                <span className="grid size-10 shrink-0 place-items-center rounded-surface bg-surface-secondary text-muted">
                  <DeviceIcon kind={trustedDeviceKind(d)} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{name}</span>
                    {d.current ? (
                      <Chip color="accent" size="sm" variant="soft">
                        <Chip.Label>{t("auth.security.thisDevice")}</Chip.Label>
                      </Chip>
                    ) : null}
                  </span>
                  <span className="type-small flex flex-wrap items-center gap-x-1.5 text-muted">
                    <span>{t("auth.security.trusted.added", { date: fmtDate(d.createdAt) })}</span>
                    <span aria-hidden>·</span>
                    <span>
                      {d.lastUsedAt
                        ? t("auth.security.trusted.lastUsed", {
                            date: relativeTime(d.lastUsedAt, locale),
                          })
                        : t("auth.security.trusted.notUsed")}
                    </span>
                    <span aria-hidden>·</span>
                    <time dateTime={d.expiresAt}>
                      {t("auth.security.trusted.until", { date: fmtDate(d.expiresAt) })}
                    </time>
                  </span>
                </span>
                <Button
                  aria-label={`${t("auth.security.trusted.forget")}: ${name}`}
                  isPending={pending === d.id}
                  size="sm"
                  variant="danger-soft"
                  onPress={() => void forget(d)}
                >
                  {t("auth.security.trusted.forget")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/**
 * UAE PASS link / unlink. Shown where the server offers UAE PASS (the identifier lookup says so)
 * or the account already has it linked. Linking runs from this signed-in session only and comes
 * back to `returnPath` (this page, or `/account`) with `?uaepass=linked|error`; the server refuses unlinking the last sign-in method.
 * An unverified (SOP1) UAE PASS account is never linked: it comes back with
 * `error=uaepass_sop1` and the card asks the person to upgrade it (row 16.4, ADR 0011 §4).
 */
export function UaePassCard({ returnPath = "/me/security" }: { returnPath?: string }) {
  const { t, locale } = useI18n();
  const tn = useTn();
  const qc = useQueryClient();
  const user = useConsoleSession().me?.user;
  const email = user?.email ?? null;
  const [params, setParams] = useSearchParams();
  const offered = useQuery({
    queryKey: KEYS.uaePassOffered,
    enabled: email !== null,
    staleTime: Infinity,
    queryFn: async () => (await identity.lookup(email ?? "")).socialProviders.includes(UAE_PASS),
  });
  const accounts = useQuery({
    queryKey: KEYS.accounts,
    queryFn: () => identity.listLinkedAccounts(),
  });
  const [busy, setBusy] = useState(false);
  // The provider sends the browser back here: say how it went once, then drop the markers.
  const outcome = params.get("uaepass");
  const refusal = params.get("error");
  /** The link attempt came back as an unverified (SOP1) UAE PASS account: ask to upgrade it. */
  const [upgrade, setUpgrade] = useState(() => outcome === "error" && isUaePassSop1Error(refusal));
  useEffect(() => {
    if (outcome !== "linked" && outcome !== "error") return;
    if (outcome === "linked") notify.success(t("auth.uaePass.linked"));
    else if (!isUaePassSop1Error(refusal)) notify.danger(t("auth.uaePass.linkFailed"));
    setParams(
      (p) => {
        p.delete("uaepass");
        p.delete("error");
        p.delete("error_description");
        return p;
      },
      { replace: true },
    );
  }, [outcome, refusal, setParams, t]);

  const linked = accounts.data?.find((a) => a.provider === UAE_PASS);
  if (!linked && offered.data !== true) return null;
  const canUnlink = (accounts.data?.length ?? 0) > 1;

  async function link() {
    setBusy(true);
    setUpgrade(false);
    const here = `${window.location.origin}${returnPath}`;
    try {
      const { url } = await identity.linkSocial({
        provider: UAE_PASS,
        callbackURL: `${here}?uaepass=linked`,
        errorCallbackURL: `${here}?uaepass=error`,
        // UAE PASS pages in this page's language (EN / AR), the web login level.
        authorizationParams: uaePassAuthorizationParams(locale),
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
        <RowsSkeleton label={t("auth.uaePass.title")} rows={1} />
      ) : linked ? (
        <div className="space-y-1">
          <Chip color="success" size="sm" variant="soft">
            <Chip.Label>
              {t("auth.uaePass.linkedOn", { date: fmtDate(linked.createdAt) })}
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
          {upgrade ? (
            <Notice
              icon={ShieldExclamation}
              kind="warning"
              title={t("identity.uaePass.sop1.title")}
            >
              {t("identity.uaePass.sop1.body")}
            </Notice>
          ) : null}
          <p className="type-small text-muted">{t("auth.uaePass.notLinked")}</p>
          <p className="type-caption text-muted">{tn("identity.uaePass.consent")}</p>
          <UaePassButton isPending={busy} label="auth.uaePass.link" onPress={() => void link()} />
        </div>
      )}
    </Section>
  );
}

/**
 * Delete the account (ACA-2557, Legal v2.2 T10): the console's way, beside the app's (Me > Settings)
 * and the website's (/legal/delete-account). The same request as the app (`POST /identity/me/deletion`
 * via `useRequestAccountDeletion`): every session ends at once, sign-in stops, the data is erased
 * within the registry's days. The word typed is checked here only to stop a slip; the server decides.
 * An academy owner is sent to Users and roles to transfer ownership, an Ops operator to sign in again
 * with a second factor; on success this device signs out and goes to sign-in.
 */
export function DeleteAccountCard() {
  const { t } = useI18n();
  const period = t("retention.period.days", {
    count: RETENTION_WINDOWS["retention.account.deletionGraceDays"].default,
  });
  const deletion = useRequestAccountDeletion();
  const session = useOptionalConsoleSession();
  const signInAgain = useSignInAgain();
  const [open, setOpen] = useState(false);
  const [refusal, setRefusal] = useState<DeletionRefusal>(null);

  async function confirm(word: string) {
    if (!deletionWordMatches(word, t("accountDeletion.placeholder")))
      throw new Error(t("auth.security.delete.typeMismatch"));
    try {
      await deletion.mutateAsync({});
    } catch (e) {
      const path = deletionRefusal(e);
      if (!path) throw e;
      setRefusal(path);
      return;
    }
    // Saved on the server, whose sessions are already gone: end this one too, then sign-in.
    void (session ? session.signOut() : identity.signOut()).finally(() => {
      window.location.assign("/sign-in");
    });
  }

  return (
    <Section
      action={
        <Button
          size="sm"
          variant="danger-soft"
          onPress={() => {
            setRefusal(null);
            setOpen(true);
          }}
        >
          {t("accountDeletion.deleteButton")}
        </Button>
      }
      body={t("auth.security.delete.body", { period })}
      icon={<TrashBin aria-hidden className="size-5 text-danger" />}
      title={t("accountDeletion.title")}
    >
      {refusal === "owner" ? (
        <Notice icon={TriangleExclamation} kind="warning">
          {t("accountDeletion.ownerRefused")}{" "}
          <HeroLink className="font-medium text-link underline" href="/settings/users">
            {t("auth.security.delete.ownerLink")}
          </HeroLink>
        </Notice>
      ) : refusal === "operator" ? (
        <Notice icon={ShieldExclamation} kind="warning">
          <span className="flex flex-wrap items-center gap-2">
            {t("auth.security.delete.operator")}
            <Button size="sm" variant="secondary" onPress={signInAgain}>
              {t("auth.security.delete.signInAgain")}
            </Button>
          </span>
        </Notice>
      ) : null}
      <ReasonDialog
        body={
          <span className="flex flex-col gap-2">
            <span>{t("accountDeletion.explanation", { period })}</span>
            <span>{t("accountDeletion.retention")}</span>
          </span>
        }
        confirmLabel={t("accountDeletion.deleteButton")}
        isOpen={open}
        reasonHint={t("accountDeletion.confirmHint")}
        reasonLabel={t("accountDeletion.confirmLabel")}
        requiredMessage={t("accountDeletion.confirmHint")}
        title={t("accountDeletion.title")}
        onConfirm={confirm}
        onOpenChange={setOpen}
      />
    </Section>
  );
}

/**
 * Password (ACA-2771): change it with the current one, or, for an account that signs in without one
 * (a passkey, a link or a code), set a first one after a fresh "Confirm it's you". The one password
 * rule is the server's (length, the common list, the breach check, the academy's minimum); the length
 * is checked here first. "Sign out other devices" is on by default. Behind identity.accountChanges.
 */
function PasswordCard() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const on = useFlag("identity.accountChanges") === true;
  const mine = useMySecurity().data;
  const refreshStatus = useRefreshMySecurity();
  const change = useChangeMyPassword();
  const policy = usePasswordPolicy();
  // An account without a password confirms it's them with a factor (or the emailed code) instead.
  const retry = useConfirmThenRetry();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [errors, setErrors] = useState<Partial<Record<PasswordFormField, string>>>({});
  const [busy, setBusy] = useState(false);
  if (!on || !mine) return null;
  const has = mine.hasPassword;

  const close = () => {
    setOpen(false);
    setCurrent("");
    setNext("");
    setSignOutOthers(true);
    setErrors({});
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    const local: Partial<Record<PasswordFormField, string>> = {};
    if (has && !current) local.current = t("error.code.identity_current_password_required");
    if (next.length < policy.minLength || next.length > policy.maxLength)
      local.new = t("auth.security.password.rule", {
        min: policy.minLength,
        max: policy.maxLength,
      });
    setErrors(local);
    if (local.current || local.new) return;
    setBusy(true);
    try {
      const r = await retry.run(
        t(has ? "auth.security.password.change" : "auth.security.password.set"),
        () =>
          change.mutateAsync({
            ...(has ? { currentPassword: current } : {}),
            newPassword: next,
            signOutOtherDevices: signOutOthers,
          }),
      );
      notify.success(
        r.signedOutOthers > 0
          ? t("auth.security.password.doneSignedOut", { count: r.signedOutOthers })
          : t(
              r.firstPassword ? "auth.security.password.setDone" : "auth.security.password.changed",
            ),
      );
      close();
      await Promise.all([qc.invalidateQueries({ queryKey: KEYS.sessions }), refreshStatus()]);
    } catch (err) {
      const line = refusalLine(err, retry, t);
      if (line === "") return;
      const field = passwordErrorField(stableErrorCode(err) ?? null);
      if (field) setErrors({ [field.field]: t.dynamic(field.key, t("auth.security.error")) });
      else notify.danger(line ?? t("auth.security.error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      action={
        open ? null : (
          <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
            {t(has ? "auth.security.password.change" : "auth.security.password.set")}
          </Button>
        )
      }
      body={t(has ? "auth.security.password.body" : "auth.security.password.bodyNone")}
      icon={<Key aria-hidden className="size-5" />}
      title={t("auth.security.password.title")}
    >
      {open ? (
        <form className="max-w-[560px] space-y-3" onSubmit={(e) => void save(e)}>
          {has ? (
            <PasswordField
              autoFocus
              autoComplete="current-password"
              errorMessage={errors.current ?? null}
              isInvalid={Boolean(errors.current)}
              isRequired
              label={t("auth.security.password.current")}
              name="current-password"
              value={current}
              onChange={(v) => {
                setCurrent(v);
                setErrors((x) => ({ ...x, current: undefined }));
              }}
            />
          ) : null}
          <PasswordField
            autoFocus={!has}
            autoComplete="new-password"
            description={t("auth.security.password.rule", {
              min: policy.minLength,
              max: policy.maxLength,
            })}
            errorMessage={errors.new ?? null}
            isInvalid={Boolean(errors.new)}
            isRequired
            label={t("auth.security.password.new")}
            maxLength={policy.maxLength}
            name="new-password"
            value={next}
            onChange={(v) => {
              setNext(v);
              setErrors((x) => ({ ...x, new: undefined }));
            }}
          />
          <div className="space-y-1">
            <Checkbox isSelected={signOutOthers} onChange={setSignOutOthers}>
              <Checkbox.Content className="min-h-11 sm:min-h-8">
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Label>{t("auth.security.password.signOutOthers")}</Label>
              </Checkbox.Content>
            </Checkbox>
            <p className="type-small text-muted">{t("auth.security.password.signOutOthersHint")}</p>
          </div>
          <div className="flex gap-2">
            <Button isPending={busy} type="submit">
              {t("auth.security.password.save")}
            </Button>
            <Button variant="ghost" onPress={close}>
              {t("auth.security.cancel")}
            </Button>
          </div>
        </form>
      ) : null}
      {retry.dialog}
    </Section>
  );
}

/** Rows the history shows before "Show more" pulls the next page. */
const HISTORY_ROWS = 10;

/** "Chrome on macOS", or whichever part is known, or "Unknown device". */
function historyDevice(e: MySignInEvent, t: ReturnType<typeof useI18n>["t"]): string {
  if (e.browser && e.os) return t("auth.security.deviceName", { browser: e.browser, os: e.os });
  return e.browser ?? e.os ?? t("auth.security.unknownDevice");
}

/** The row's device icon: a phone for iOS and Android, else a computer. */
function historyDeviceKind(e: MySignInEvent): DeviceKind {
  return e.os === "iOS" || e.os === "Android" ? "mobile" : "desktop";
}

/**
 * Recent sign-ins (ACA-2771; board Account, the session rows' language): the last 90 days of the
 * person's own sign-ins and refused password tries, newest first: the device, the way in, the country
 * (its flag and name) and when, with a chip for a wrong password, a pause or a new device. Only the
 * person sees it; the server keeps the coarse labels only (never a user agent or an address).
 */
function SignInHistoryCard() {
  const { t, locale } = useI18n();
  const q = useMySignInHistory();
  const [shown, setShown] = useState(HISTORY_ROWS);
  const events = q.data?.pages.flatMap((p) => p.items) ?? [];
  const more = events.length > shown || q.hasNextPage;

  async function showMore() {
    if (events.length <= shown && q.hasNextPage) await q.fetchNextPage();
    setShown((n) => n + HISTORY_ROWS);
  }

  return (
    <Section
      body={t("auth.security.history.body")}
      icon={<ClockArrowRotateLeft aria-hidden className="size-5" />}
      title={t("auth.security.history.title")}
    >
      {q.isPending ? (
        <RowsSkeleton label={t("auth.security.history.title")} rows={3} />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : events.length === 0 ? (
        <p className="type-small text-muted">{t("auth.security.history.empty")}</p>
      ) : (
        <ul className="divide-y divide-separator">
          {events.slice(0, shown).map((e, i) => {
            const outcome = historyOutcome(e.outcome);
            const place =
              historyPlace(e.country, locale) ?? t("auth.security.history.unknownPlace");
            return (
              <li key={`${e.at}-${i}`} className="flex min-h-14 items-center gap-3 py-2">
                <span className="grid size-10 shrink-0 place-items-center rounded-surface bg-surface-secondary text-muted">
                  <DeviceIcon kind={historyDeviceKind(e)} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{historyDevice(e, t)}</span>
                  <span className="type-small flex flex-wrap items-center gap-x-1.5 text-muted">
                    <CountryFlag code={e.country} />
                    <span>{place}</span>
                    <span aria-hidden>·</span>
                    <span>
                      {t.dynamic(
                        historyMethodKey(e.method),
                        t("auth.security.history.method.other"),
                      )}
                    </span>
                    <span aria-hidden>·</span>
                    <time dateTime={e.at}>{fmtDateTime(e.at, locale)}</time>
                  </span>
                </span>
                <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                  {outcome ? (
                    <StatusChip
                      icon={outcome.tone === "danger" ? ShieldExclamation : TriangleExclamation}
                      label={t.dynamic(outcome.key, outcome.key)}
                      tone={outcome.tone}
                    />
                  ) : null}
                  {e.newDevice && e.outcome === "succeeded" ? (
                    <StatusChip
                      icon={CircleInfo}
                      label={t("auth.security.history.newDevice")}
                      tone="default"
                    />
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {more && !q.isPending && !q.isError ? (
        <Button
          isPending={q.isFetchingNextPage}
          size="sm"
          variant="secondary"
          onPress={() => void showMore()}
        >
          {t("auth.security.history.more")}
        </Button>
      ) : null}
    </Section>
  );
}
