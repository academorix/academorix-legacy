import { Button, Card, Input, Label, TextField } from "@heroui/react";
import { useState, type FormEvent } from "react";

import { identity } from "@/lib/backend";
import { useT } from "@/lib/i18n";

/*
 * Operator sign-in on `ops.` (ADR-0015): email + password, then the authenticator code. The
 * session lands in host-only cookies through the Worker; whether this account may use Ops is the
 * server's answer afterwards (roster + second factor). A passkey sign-in counts as the second
 * factor on its own (F-8), so it skips the code step.
 */
export function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const t = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"password" | "code">("password");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailed(false);
    try {
      const out =
        step === "password"
          ? await identity.signInPassword({ email: email.trim(), password })
          : await identity.verify2FA({ factor: "totp", code: code.trim() });
      if (out.status === "signed_in") onSignedIn();
      else if (out.status === "two_factor_required") setStep("code");
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function passkey() {
    setBusy(true);
    setFailed(false);
    try {
      const out = await identity.signInPasskey();
      if (out.status === "signed_in") onSignedIn();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-sm p-6">
        <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
          <div>
            <h1 className="font-heading text-2xl font-extrabold uppercase">
              {t("ops.signIn.title")}
            </h1>
            <p className="text-sm text-muted">
              {step === "password" ? t("ops.signIn.body") : t("ops.signIn.codeBody")}
            </p>
          </div>
          {step === "password" ? (
            <>
              <TextField isRequired name="email" type="email" value={email} onChange={setEmail}>
                <Label>{t("ops.signIn.email")}</Label>
                <Input autoComplete="username" />
              </TextField>
              <TextField
                isRequired
                name="password"
                type="password"
                value={password}
                onChange={setPassword}
              >
                <Label>{t("ops.signIn.password")}</Label>
                <Input autoComplete="current-password" />
              </TextField>
            </>
          ) : (
            <TextField isRequired name="code" value={code} onChange={(v) => setCode(v.slice(0, 8))}>
              <Label>{t("ops.signIn.code")}</Label>
              <Input autoComplete="one-time-code" inputMode="numeric" />
            </TextField>
          )}
          {failed ? (
            <p className="text-sm text-danger" role="alert">
              {t("ops.signIn.failed")}
            </p>
          ) : null}
          <Button isPending={busy} type="submit" variant="primary">
            {step === "password" ? t("ops.signIn.submit") : t("ops.signIn.verify")}
          </Button>
          {step === "password" ? (
            <Button isDisabled={busy} variant="secondary" onPress={() => void passkey()}>
              {t("ops.signIn.passkey")}
            </Button>
          ) : null}
        </form>
      </Card>
    </main>
  );
}
