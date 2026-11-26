import { passkeyErrorName } from "@academorix/identity";
import { Copy, FileArrowDown, Fingerprint, Smartphone } from "@gravity-ui/icons";
import { Button, Checkbox, InputOTP, Label, REGEXP_ONLY_DIGITS } from "@heroui/react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";

import { PasswordField } from "@/components/password-field";
import { identity } from "@/lib/backend";
import {
  backupCodesText,
  enrolProblem,
  groupSecret,
  parseTotpUri,
  passkeysSupported,
  type EnrolStep,
  type TotpSetup,
} from "@/lib/enrol";
import { useT } from "@/lib/i18n";
import { encodeQr, qrPath } from "@/lib/qr";

/*
 * Set up a second factor without leaving Ops, for an operator who is on the roster but signed in
 * without one (typically an account with no academy, which cannot reach the console's security
 * page). It calls the identity client's own enrolment methods over this origin's `/api/auth/*`
 * proxy and the operator's own session; they need no academy. The server only counts a second
 * factor used at sign-in, so the last step signs the operator out to sign in with it.
 *
 * The authenticator secret, its link and the backup codes live in this component's state only:
 * never storage, a URL, a log or a query key, and they are dropped when the person leaves.
 */

type Method = "totp" | "passkey";

const field = (e: unknown, key: string): unknown =>
  e !== null && typeof e === "object" ? (e as Record<string, unknown>)[key] : undefined;

export function TwoStepSetup({ onSignOut }: { onSignOut: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const [step, setStep] = useState<EnrolStep>("choose");
  const [method, setMethod] = useState<Method>("totp");
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [codes, setCodes] = useState<readonly string[]>([]);
  const [code, setCode] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canPasskey = passkeysSupported({
    hasWebAuthn: typeof window.PublicKeyCredential !== "undefined",
    isSecureContext: window.isSecureContext,
  });

  // Backup codes are shown once: warn before the tab closes while they are unsaved.
  useEffect(() => {
    if (step !== "codes" || saved) return;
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
        : p === "rate_limited"
          ? t("auth.field.rateLimited")
          : p === "network"
            ? t("auth.error.network")
            : t("auth.security.error");
  };

  const reset = () => {
    setStep("choose");
    setPassword("");
    setSetup(null);
    setCodes([]);
    setCode("");
    setSaved(false);
    setError(null);
  };

  async function enable(e: FormEvent) {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError(null);
    try {
      const r = await identity.enrollTwoFactor({ password });
      const parsed = parseTotpUri(r.totpURI);
      if (!parsed) throw new Error("no setup key");
      setSetup(parsed);
      setCodes(r.backupCodes);
      setPassword("");
      setStep("scan");
    } catch (err) {
      setError(problemText(err));
    } finally {
      setBusy(false);
    }
  }

  async function activate(value: string) {
    if (!/^\d{6}$/.test(value)) return setError(t("auth.twoFactor.empty"));
    setBusy(true);
    setError(null);
    try {
      await identity.confirmTwoFactor({ code: value });
      setSetup(null);
      setCode("");
      setStep("codes");
    } catch (err) {
      setError(problemText(err));
    } finally {
      setBusy(false);
    }
  }

  async function addPasskey() {
    setMethod("passkey");
    setBusy(true);
    setError(null);
    try {
      await identity.registerPasskey({ name: t("ops.enrol.passkeyName") });
      setStep("done");
    } catch (err) {
      const name = passkeyErrorName(err);
      const key = `auth.passkey.error.${name}`;
      const errorCode = field(err, "code");
      setError(
        errorCode === "network"
          ? t("auth.error.network")
          : // This device already holds one: point to "Use your passkey", not "try again".
            name === "InvalidStateError"
            ? t("ops.enrol.passkeyExists")
            : t.dynamic(key, key),
      );
    } finally {
      setBusy(false);
    }
  }

  function finish() {
    setCodes([]);
    setMethod("totp");
    setStep("done");
  }

  function signInAgain() {
    // After the sign-out and the new sign-in the operator lands on the dashboard.
    void navigate("/", { replace: true });
    onSignOut();
  }

  if (step === "choose")
    return (
      <div className="space-y-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{t("ops.enrol.title")}</h2>
          <p className="text-sm text-muted">{t("ops.enrol.intro")}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            className="h-auto flex-col items-start gap-1 py-3 text-start"
            variant="secondary"
            onPress={() => {
              setMethod("totp");
              setError(null);
              setStep("password");
            }}
          >
            <span className="flex items-center gap-2 font-semibold">
              <Smartphone aria-hidden className="size-4" />
              {t("ops.enrol.totp")}
            </span>
            <span className="text-xs font-normal text-muted">{t("ops.enrol.totpHint")}</span>
          </Button>
          <Button
            className="h-auto flex-col items-start gap-1 py-3 text-start"
            isDisabled={!canPasskey}
            isPending={busy}
            variant="secondary"
            onPress={() => void addPasskey()}
          >
            <span className="flex items-center gap-2 font-semibold">
              <Fingerprint aria-hidden className="size-4" />
              {t("ops.enrol.passkey")}
            </span>
            <span className="text-xs font-normal text-muted">{t("ops.enrol.passkeyHint")}</span>
          </Button>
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

  if (step === "password")
    return (
      <form className="space-y-3" onSubmit={(e) => void enable(e)}>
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
          <Button variant="ghost" onPress={reset}>
            {t("ops.enrol.back")}
          </Button>
        </div>
      </form>
    );

  if (step === "scan" && setup)
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void activate(code);
        }}
      >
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
        <div className="space-y-2">
          <Label htmlFor="ops-enrol-otp">{t("auth.security.enterCode")}</Label>
          <InputOTP
            autoComplete="one-time-code"
            autoFocus
            id="ops-enrol-otp"
            inputMode="numeric"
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
          <Button variant="ghost" onPress={reset}>
            {t("ops.enrol.back")}
          </Button>
        </div>
      </form>
    );

  if (step === "codes")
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
        <Checkbox isSelected={saved} onChange={setSaved}>
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            <span className="text-sm">{t("auth.security.saved")}</span>
          </Checkbox.Content>
        </Checkbox>
        <Button isDisabled={!saved} variant="primary" onPress={finish}>
          {t("auth.security.continue")}
        </Button>
      </div>
    );

  // done
  return (
    <div className="space-y-3" role="status">
      <h2 className="text-lg font-semibold">
        {t(method === "passkey" ? "ops.enrol.donePasskeyTitle" : "ops.enrol.doneTitle")}
      </h2>
      <p className="text-sm text-muted">
        {t(method === "passkey" ? "ops.enrol.donePasskeyBody" : "ops.enrol.doneTotpBody")}
      </p>
      {method === "totp" && canPasskey ? (
        <p className="text-xs text-muted">{t("ops.enrol.passkeyLater")}</p>
      ) : null}
      <Button variant="primary" onPress={signInAgain}>
        {t("ops.enrol.signInAgain")}
      </Button>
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
