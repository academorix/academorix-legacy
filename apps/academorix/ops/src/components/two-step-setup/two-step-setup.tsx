import { isIdentityError, passkeyFailure } from "@academorix/identity";
import { Copy, FileArrowDown, FileText, Fingerprint, Smartphone } from "@gravity-ui/icons";
import { Button, Checkbox, InputOTP, Label, REGEXP_ONLY_DIGITS } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import { ConfirmFactor } from "@/components/confirm-factor/confirm-factor";
import { FactorTile } from "@/components/factor-tile/factor-tile";
import { PasswordField } from "@/components/password-field/password-field";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { identity } from "@/functions/backend.function";
import {
  afterPasskeyRegistered,
  backupCodesText,
  enrolProblem,
  enrolStart,
  groupSecret,
  parseTotpUri,
  passkeysSupported,
  tileState,
  type EnrolStep,
  type TotpSetup,
} from "@/functions/enrol.function";
import { moreOffer, type FactorsHave } from "@/functions/floor";
import { useT } from "@/components/i18n/i18n";
import { encodeQr, qrPath } from "@/functions/qr.function";
import { reportPasskeyFailure } from "@/functions/passkey-failure";
import { createSubmitGuard } from "@/functions/submit-guard.function";

/*
 * Set up a second factor without leaving Ops, for an operator who is on the roster but has none
 * (typically an account with no academy, which cannot reach the console's security page). It calls
 * the identity client's own enrolment methods over this origin's `/api/auth/*` proxy and the
 * operator's own session; they need no academy.
 *
 * The session is upgraded IN PLACE (ACA-2432), never by signing out:
 *   - an authenticator app: the first code from it turns two-step on and identity stamps this
 *     session with it (operator-sign-in.ts). That code is the last step, after the backup codes are
 *     saved, so the gate opens the moment it is accepted;
 *   - a passkey: registering one proves nothing on its own; the backup codes the server issued with
 *     it are shown and saved first (ACA-2707), then one real assertion with it follows, from its
 *     button.
 * An account with no password (an operator who signs in with a passkey or the emailed code) is
 * not asked for one; an account that has a password is.
 *
 * The authenticator secret, its link and the backup codes live in this component's state only:
 * never storage, a URL, a log or a query key, and they are dropped when the person leaves.
 *
 * ACA-2764 (`more`, board AuthSetup): Ops opens only with TWO second factors (a passkey and the
 * app, or two passkeys) plus backup codes, a server rule (state `enrol`). An operator who proved
 * their one factor sees what they have ("Added") and adds what is missing: the app, another passkey
 * (on a security key or another device), or new backup codes when both factors exist and none are
 * left. This session already proved a factor, so nothing new needs an assertion: the gate re-reads
 * the server and opens. If the proof is too old for an enrolment, "Confirm it's you" comes first.
 */

type Method = "totp" | "passkey";

const field = (e: unknown, key: string): unknown =>
  e !== null && typeof e === "object" ? (e as Record<string, unknown>)[key] : undefined;

export function TwoStepSetup({
  hasPassword,
  onEnrolling,
  more,
}: {
  /** The server's answer (`GET /identity/me/security`); only `false` skips the password. */
  hasPassword: boolean | undefined;
  /** Whether a set-up is under way (the gate keeps showing it while the server's answer moves). */
  onEnrolling?: (enrolling: boolean) => void;
  /**
   * ACA-2764: the account already has a factor and this session proved it; add what the operator
   * floor still misses (the server's counts, `GET /identity/me/security`).
   */
  more?: FactorsHave;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [step, setStepState] = useState<EnrolStep>("choose");
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [codes, setCodes] = useState<readonly string[]>([]);
  const [code, setCode] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState<Method | "codes" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guard = useRef(createSubmitGuard());

  const setStep = (next: EnrolStep) => {
    setStepState(next);
    onEnrolling?.(next !== "choose");
  };

  const canPasskey = passkeysSupported({
    hasWebAuthn: typeof window.PublicKeyCredential !== "undefined",
    isSecureContext: window.isSecureContext,
  });

  // Backup codes are shown once: warn before the tab closes while they are unsaved.
  useEffect(() => {
    if ((step !== "codes" && step !== "passkeyCodes") || saved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [step, saved]);

  const problemText = (e: unknown): string => {
    const errorCode = field(e, "code");
    const p = enrolProblem(
      typeof errorCode === "string" ? errorCode : undefined,
      typeof field(e, "status") === "number" ? (field(e, "status") as number) : undefined,
    );
    return p === "password"
      ? t("auth.security.wrongPassword")
      : p === "code"
        ? t("auth.twoFactor.invalid")
        : p === "second_factor"
          ? t("auth.error.secondFactorRequired")
          : p === "fresh_sign_in"
            ? t("auth.error.freshSignIn")
            : p === "rate_limited"
              ? t("auth.field.rateLimited")
              : p === "network"
                ? t("auth.error.network")
                : t("auth.security.error");
  };

  /** `more`: the missing piece is in place; the gate re-reads the server and opens. */
  const finish = async () => {
    setCodes([]);
    setSaved(false);
    setStepState("choose");
    await qc.invalidateQueries();
    onEnrolling?.(false);
  };

  /** `more`: an enrolment needs a factor proved in the last few minutes; prove it again first. */
  const needsReconfirm = (e: unknown) =>
    more !== undefined && enrolProblem(String(field(e, "code") ?? "")) === "second_factor";

  const reset = () => {
    setStep("choose");
    setPassword("");
    setSetup(null);
    setCodes([]);
    setCode("");
    setSaved(false);
    setError(null);
  };

  /** Start the authenticator: a new secret and backup codes (nothing is on until the first code). */
  const startTotp = (withPassword: string | null) =>
    guard.current.run(async () => {
      setError(null);
      try {
        const r = await identity.enrollTwoFactor(withPassword ? { password: withPassword } : {});
        const parsed = parseTotpUri(r.totpURI);
        if (!parsed) throw new Error("no setup key");
        setSetup(parsed);
        setCodes(r.backupCodes);
        setPassword("");
        setStep("scan");
      } catch (err) {
        // The account has a password after all (the server is the judge): ask for it.
        if (!withPassword && enrolProblem(String(field(err, "code") ?? "")) === "password")
          return setStep("password");
        if (needsReconfirm(err)) return setStep("reconfirm");
        setError(problemText(err));
      }
    });

  async function chooseTotp() {
    setError(null);
    if (enrolStart(hasPassword) === "password") return setStep("password");
    setPending("totp");
    try {
      await startTotp(null);
    } finally {
      setPending(null);
    }
  }

  async function enableWithPassword(e: FormEvent) {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    try {
      await startTotp(password);
    } finally {
      setBusy(false);
    }
  }

  /** The first code: two-step is on and this session counts it (the gate opens). */
  const activate = (value: string) =>
    guard.current.run(async () => {
      if (!/^\d{6}$/.test(value)) return setError(t("auth.twoFactor.empty"));
      setBusy(true);
      setError(null);
      try {
        await identity.confirmTwoFactor({ code: value });
        setSetup(null);
        setCodes([]);
        setCode("");
        // The gate re-reads the server and opens. Were this session somehow not counted, the
        // hold is released below and the gate asks for a code from the app ("Confirm it's you").
        await qc.invalidateQueries();
        onEnrolling?.(false);
      } catch (err) {
        setCode("");
        setError(problemText(err));
      } finally {
        setBusy(false);
      }
    });

  const addPasskey = () =>
    guard.current.run(async () => {
      setPending("passkey");
      setError(null);
      // From here the account may gain a passkey: the gate keeps this set-up on screen.
      onEnrolling?.(true);
      try {
        const added = await identity.registerPasskey({ name: t("ops.enrol.passkeyName") });
        // ACA-2707: the backup codes the server issued with it are saved before the assertion.
        setCodes(added.backupCodes);
        setSaved(false);
        // ACA-2764: adding a second factor needs no assertion (this session proved one already).
        if (more && added.backupCodes.length === 0) return void (await finish());
        setStep(afterPasskeyRegistered(added.backupCodes));
      } catch (err) {
        onEnrolling?.(false);
        reportPasskeyFailure(err, "register");
        const failure = passkeyFailure(err, { ceremony: "register", otherWay: false });
        // A closed, cancelled or timed-out prompt is not an error: the choice stays on screen and
        // nothing is said (ui.md 5g.8, the console's shared helper).
        if (isIdentityError(err, "cancelled") || failure.cancelled) return;
        if (needsReconfirm(err)) return setStep("reconfirm");
        const errorCode = field(err, "code");
        setError(
          errorCode === "network"
            ? t("auth.error.network")
            : errorCode === "second_factor_required"
              ? t("auth.error.secondFactorRequired")
              : // This device already holds one: point to "Use your passkey", not "try again".
                failure.line === "already_here"
                ? t("ops.enrol.passkeyExists")
                : t(failure.copyKey),
        );
      } finally {
        setPending(null);
      }
    });

  /** `more`: both factors exist and no unused code is left: a new set (shown once). */
  const makeCodes = () =>
    guard.current.run(async () => {
      setPending("codes");
      setError(null);
      try {
        const made = await identity.regenerateBackupCodes({});
        setCodes(made);
        setSaved(false);
        setStep("moreCodes");
      } catch (err) {
        if (needsReconfirm(err)) return setStep("reconfirm");
        setError(problemText(err));
      } finally {
        setPending(null);
      }
    });

  if (step === "reconfirm" && more)
    return (
      <ConfirmFactor
        backupCodes={more.codes > 0}
        body={t("ops.more.reconfirmBody")}
        passkey={more.passkeys > 0}
        totp={more.totp}
        onConfirmed={() => setStep("choose")}
      />
    );

  if (step === "choose" && more) {
    const offer = moreOffer(more);
    const totpTile = tileState<Method | "codes">(pending, "totp");
    const passkeyTile = tileState<Method | "codes">(pending, "passkey");
    const codesTile = tileState<Method | "codes">(pending, "codes");
    return (
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{t("ops.more.title")}</h2>
          <p className="text-sm text-muted">{t("ops.more.intro")}</p>
        </div>
        <ul aria-label={t("ops.more.haveLabel")} className="space-y-2">
          {more.passkeys > 0 ? (
            <HaveRow
              icon={<Fingerprint className="size-4" />}
              title={t("ops.more.passkeys", { count: more.passkeys })}
            />
          ) : null}
          {more.totp ? (
            <HaveRow icon={<Smartphone className="size-4" />} title={t("ops.enrol.totp")} />
          ) : null}
        </ul>
        <div className="grid gap-2 sm:grid-cols-2">
          {offer.totp ? (
            <FactorTile
              hint={t("ops.more.totpHint")}
              icon={<Smartphone className="size-4" />}
              isDisabled={totpTile.isDisabled}
              isPending={totpTile.isPending}
              title={t("ops.enrol.totp")}
              onPress={() => void chooseTotp()}
            />
          ) : null}
          {offer.passkey ? (
            <FactorTile
              hint={t(
                passkeyTile.isPending
                  ? "ops.confirm.passkeyWaiting"
                  : more.passkeys > 0
                    ? "ops.more.anotherPasskeyHint"
                    : "ops.enrol.passkeyHint",
              )}
              icon={<Fingerprint className="size-4" />}
              isDisabled={!canPasskey || passkeyTile.isDisabled}
              isPending={passkeyTile.isPending}
              title={t(more.passkeys > 0 ? "ops.more.anotherPasskey" : "ops.enrol.passkey")}
              onPress={() => void addPasskey()}
            />
          ) : null}
          {offer.codes ? (
            <FactorTile
              hint={t("ops.more.codesHint")}
              icon={<FileText className="size-4" />}
              isDisabled={codesTile.isDisabled}
              isPending={codesTile.isPending}
              title={t("ops.more.codes")}
              onPress={() => void makeCodes()}
            />
          ) : null}
        </div>
        {offer.passkey && !canPasskey ? (
          <p className="text-xs text-muted">{t("ops.enrol.passkeyUnavailable")}</p>
        ) : null}
        {error ? (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  if (step === "moreCodes")
    return (
      <BackupCodesStep
        codes={codes}
        saved={saved}
        onNext={() => void finish()}
        onSaved={setSaved}
      />
    );

  if (step === "choose") {
    const totpTile = tileState<Method>(pending === "codes" ? null : pending, "totp");
    const passkeyTile = tileState<Method>(pending === "codes" ? null : pending, "passkey");
    return (
      <div className="space-y-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{t("ops.enrol.title")}</h2>
          <p className="text-sm text-muted">{t("ops.enrol.intro")}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <FactorTile
            hint={t("ops.enrol.totpHint")}
            icon={<Smartphone className="size-4" />}
            isDisabled={totpTile.isDisabled}
            isPending={totpTile.isPending}
            title={t("ops.enrol.totp")}
            onPress={() => void chooseTotp()}
          />
          <FactorTile
            hint={t(passkeyTile.isPending ? "ops.confirm.passkeyWaiting" : "ops.enrol.passkeyHint")}
            icon={<Fingerprint className="size-4" />}
            isDisabled={!canPasskey || passkeyTile.isDisabled}
            isPending={passkeyTile.isPending}
            title={t("ops.enrol.passkey")}
            onPress={() => void addPasskey()}
          />
        </div>
        {!canPasskey ? (
          <p className="text-xs text-muted">{t("ops.enrol.passkeyUnavailable")}</p>
        ) : null}
        {error ? (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  if (step === "password")
    return (
      <form className="space-y-3" onSubmit={(e) => void enableWithPassword(e)}>
        <h2 className="text-lg font-semibold">{t("ops.enrol.totp")}</h2>
        <p className="text-sm text-muted">{t("auth.security.confirmPasswordBody")}</p>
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
          <Button isPending={busy} type="submit" variant="primary">
            {t("auth.security.continue")}
          </Button>
          <Button isDisabled={busy} variant="ghost" onPress={reset}>
            {t("ops.enrol.back")}
          </Button>
        </div>
      </form>
    );

  if (step === "scan" && setup)
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">{t("ops.enrol.totp")}</h2>
        <p className="text-sm">{t("auth.security.scan")}</p>
        <div className="flex flex-wrap items-center gap-4">
          <Qr alt={t("auth.security.qrAlt")} uri={setup.uri} />
          <div className="min-w-0 space-y-1">
            <p className="text-xs text-muted">{t("auth.security.setupKey")}</p>
            <p className="font-mono text-sm break-all select-all" dir="ltr">
              {groupSecret(setup.secret)}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="primary" onPress={() => setStep("codes")}>
            {t("ops.enrol.next")}
          </Button>
          <Button variant="ghost" onPress={reset}>
            {t("ops.enrol.back")}
          </Button>
        </div>
      </div>
    );

  if (step === "codes" || step === "passkeyCodes")
    return (
      <BackupCodesStep
        codes={codes}
        saved={saved}
        onBack={step === "codes" ? () => setStep("scan") : undefined}
        onNext={() => {
          if (step === "passkeyCodes") {
            // ACA-2764: a second factor added from a proved session needs no assertion.
            if (more) return void finish();
            setCodes([]);
          }
          setStep(step === "codes" ? "confirm" : "passkey");
        }}
        onSaved={setSaved}
      />
    );

  if (step === "confirm")
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void activate(code);
        }}
      >
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{t("ops.enrol.confirmTitle")}</h2>
          <p className="text-sm text-muted">{t("ops.enrol.confirmBody")}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ops-enrol-otp">{t("auth.security.enterCode")}</Label>
          <InputOTP
            autoComplete="one-time-code"
            autoFocus
            id="ops-enrol-otp"
            inputMode="numeric"
            isDisabled={busy}
            isInvalid={Boolean(error)}
            maxLength={6}
            name="code"
            pattern={REGEXP_ONLY_DIGITS}
            value={code}
            onChange={(v) => {
              setCode(v.replace(/\D/g, "").slice(0, 6));
              setError(null);
            }}
            onComplete={(v) => void activate(v)}
          >
            <InputOTP.Group dir="ltr">
              {[0, 1, 2].map((i) => (
                <InputOTP.Slot key={i} index={i} />
              ))}
            </InputOTP.Group>
            <InputOTP.Separator />
            <InputOTP.Group dir="ltr">
              {[3, 4, 5].map((i) => (
                <InputOTP.Slot key={i} index={i} />
              ))}
            </InputOTP.Group>
          </InputOTP>
          {error ? (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button isPending={busy} type="submit" variant="primary">
            {t("auth.security.activate")}
          </Button>
          <Button isDisabled={busy} variant="ghost" onPress={() => setStep("codes")}>
            {t("ops.enrol.back")}
          </Button>
        </div>
      </form>
    );

  // passkey: added; one assertion with it upgrades this session (from a press, never by itself).
  return (
    <ConfirmFactor
      body={t("ops.enrol.passkeyAddedBody")}
      passkey
      title={t("ops.enrol.donePasskeyTitle")}
      totp={false}
    />
  );
}

/** A factor the account already has (ACA-2764, board AuthSetup: the "Added" row). */
function HaveRow({ icon, title }: { icon: ReactNode; title: string }) {
  const t = useT();
  return (
    <li className="flex items-center justify-between gap-3 rounded-surface border border-separator px-3 py-2">
      <span className="flex items-center gap-2 text-sm font-semibold">
        <span aria-hidden className="grid size-4 place-items-center">
          {icon}
        </span>
        {title}
      </span>
      <ToneChip label={t("ops.more.added")} tone="success" />
    </li>
  );
}

/**
 * The backup codes, shown once (ACA-2707: identity keeps only their hashes). The next step waits
 * for "I saved these codes": an operator's enrolment never finishes without them.
 */
function BackupCodesStep({
  codes,
  saved,
  onSaved,
  onNext,
  onBack,
}: {
  codes: readonly string[];
  saved: boolean;
  onSaved: (saved: boolean) => void;
  onNext: () => void;
  onBack?: () => void;
}) {
  const t = useT();
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{t("auth.security.backupTitle")}</h2>
        <p className="text-sm text-muted">{t("auth.security.backupBody")}</p>
      </div>
      <ol
        className="grid grid-cols-2 gap-2 rounded-surface bg-surface-secondary p-4 font-mono text-sm tracking-wider"
        dir="ltr"
      >
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
      <CodeActions codes={codes} />
      <Checkbox isSelected={saved} onChange={onSaved}>
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
          <span className="text-sm">{t("auth.security.saved")}</span>
        </Checkbox.Content>
      </Checkbox>
      <div className="flex gap-2">
        <Button isDisabled={!saved} variant="primary" onPress={onNext}>
          {t("ops.enrol.next")}
        </Button>
        {onBack ? (
          <Button variant="ghost" onPress={onBack}>
            {t("ops.enrol.back")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function CodeActions({ codes }: { codes: readonly string[] }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        variant="secondary"
        onPress={() => {
          void navigator.clipboard?.writeText(codes.join("\n")).then(() => setCopied(true));
        }}
      >
        <Copy aria-hidden className="size-4" />
        {copied ? t("auth.security.copied") : t("auth.security.copy")}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onPress={() => {
          const url = URL.createObjectURL(
            new Blob([backupCodesText(codes, new Date())], { type: "text/plain" }),
          );
          const a = document.createElement("a");
          a.href = url;
          a.download = "academorix-ops-backup-codes.txt";
          a.click();
          URL.revokeObjectURL(url);
        }}
      >
        <FileArrowDown aria-hidden className="size-4" />
        {t("auth.security.download")}
      </Button>
    </div>
  );
}

/** The setup QR code, drawn from the link in the page (nothing is sent anywhere). */
function Qr({ uri, alt }: { uri: string; alt: string }) {
  const modules = useMemo(() => encodeQr(uri), [uri]);
  if (!modules) return null;
  const size = modules.length + 4;
  return (
    <svg
      aria-label={alt}
      className="size-48 rounded-surface bg-white text-black"
      role="img"
      shapeRendering="crispEdges"
      viewBox={`0 0 ${size} ${size}`}
    >
      <path d={qrPath(modules)} fill="currentColor" />
    </svg>
  );
}
