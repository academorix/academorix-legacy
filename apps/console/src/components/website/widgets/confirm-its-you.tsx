import { isApiError, stableErrorCode } from "@academorix/api";
import { useConfirmSecondFactor, useMe, useMySecurity } from "@academorix/api/react";
import { isIdentityError } from "@academorix/identity";
import { CircleInfo, Fingerprint, Shield, Smartphone } from "@gravity-ui/icons";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Modal,
  Spinner,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { identity } from "@/lib/identity";

import { useWidgetT } from "./strings";

/*
 * "Confirm it's you" before a key is revoked (canvas EmbedKeys, the third dialog; study 03 §12:
 * keys decide where the booking form can appear). The server refused the revoke with
 * `step_up_required` (services/lib/step-up.ts: a second factor proved in the last 10 minutes);
 * proving one here (a passkey is a sign-in with it, a code goes to `POST /identity/me/step-up`)
 * resolves, and the caller sends the SAME revoke again with the same idempotency key. Nothing is
 * decided here: the server checks again. Who and how is recorded in the audit log by the server.
 */

/** True when a write was refused for want of a fresh second factor. */
export const needsStepUp = (e: unknown): boolean => stableErrorCode(e) === "step_up_required";

export function ConfirmItsYou({
  isOpen,
  what,
  detail,
  onConfirmed,
  onCancel,
}: {
  isOpen: boolean;
  /** "Revoke the Shop key" */
  what: string;
  /** "pk_live_ae1_Lp4z… · stops the widget on shop.elitesports.example" */
  detail: string;
  onConfirmed: () => void;
  onCancel: () => void;
}) {
  const w = useWidgetT();
  const me = useMe();
  const security = useMySecurity(isOpen);
  const stepUp = useConfirmSecondFactor();
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"passkey" | "code" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const user = me.data?.user;
  const hasPasskey =
    (security.data?.passkeys ?? 0) > 0 && typeof window.PublicKeyCredential !== "undefined";
  const hasCode = security.data?.totp === true;

  const close = () => {
    setCodeOpen(false);
    setCode("");
    setError(null);
    onCancel();
  };

  async function passkey() {
    setBusy("passkey");
    setError(null);
    try {
      const outcome = await identity.signInPasskey();
      if (outcome.status === "signed_in") onConfirmed();
      else setError(w("console.website.widgets.confirm.failed"));
    } catch (e) {
      setError(
        isIdentityError(e, "cancelled")
          ? w("console.website.widgets.confirm.cancelled")
          : w("console.website.widgets.confirm.failed"),
      );
    } finally {
      setBusy(null);
    }
  }

  async function withCode() {
    const value = code.trim();
    if (!/^\d{6}$/.test(value)) return setError(w("console.website.widgets.confirm.codeShape"));
    setBusy("code");
    setError(null);
    try {
      await stepUp.mutateAsync({ code: value });
      setCode("");
      onConfirmed();
    } catch (e) {
      setError(
        isApiError(e, "resource_exhausted")
          ? w("console.website.widgets.confirm.tooMany")
          : w("console.website.widgets.confirm.wrongCode"),
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(o) => (o ? null : close())}>
      <Modal.Container size="sm">
        <Modal.Dialog aria-label={w("console.website.widgets.confirm.title")}>
          <Modal.CloseTrigger aria-label={w("console.website.widgets.dialog.close")} />
          <Modal.Header className="flex flex-row items-start gap-3">
            <Shield aria-hidden className="mt-1 size-5 shrink-0 text-muted" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <Modal.Heading className="type-h3">
                {w("console.website.widgets.confirm.title")}
              </Modal.Heading>
              {user ? (
                <span className="type-small truncate text-muted">
                  {`${user.firstName} ${user.lastName}`.trim()}
                  {user.email ? (
                    <>
                      {" · "}
                      <bdi dir="ltr">{user.email}</bdi>
                    </>
                  ) : null}
                </span>
              ) : null}
            </span>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5 rounded-lg bg-surface-secondary p-3">
              <b className="type-small font-semibold">{what}</b>
              <span className="type-small text-muted">{detail}</span>
            </div>
            {security.isPending ? (
              <p className="type-small flex items-center gap-2 text-muted" role="status">
                <Spinner size="sm" />
                {w("console.website.widgets.loading")}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {hasPasskey ? (
                  <Button
                    fullWidth
                    isPending={busy === "passkey"}
                    size="lg"
                    onPress={() => void passkey()}
                  >
                    <Fingerprint aria-hidden className="size-4" />
                    {w("console.website.widgets.confirm.passkey")}
                  </Button>
                ) : null}
                {hasCode && !codeOpen ? (
                  <Button fullWidth variant="ghost" onPress={() => setCodeOpen(true)}>
                    <Smartphone aria-hidden className="size-4" />
                    {w("console.website.widgets.confirm.code")}
                  </Button>
                ) : null}
                {hasCode && codeOpen ? (
                  <form
                    className="flex items-start gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void withCode();
                    }}
                  >
                    <TextField
                      autoFocus
                      className="grow"
                      isInvalid={!!error}
                      name="code"
                      value={code}
                      onChange={setCode}
                    >
                      <Label>{w("console.website.widgets.confirm.codeLabel")}</Label>
                      <Input
                        autoComplete="one-time-code"
                        dir="ltr"
                        inputMode="numeric"
                        maxLength={6}
                      />
                      {error ? (
                        <FieldError>{error}</FieldError>
                      ) : (
                        <Description>{w("console.website.widgets.confirm.codeHint")}</Description>
                      )}
                    </TextField>
                    <Button
                      className="mt-6"
                      isPending={busy === "code"}
                      type="submit"
                      variant="secondary"
                    >
                      {w("console.website.widgets.confirm.check")}
                    </Button>
                  </form>
                ) : null}
                {!hasPasskey && !hasCode ? (
                  <p className="type-small text-danger" role="alert">
                    {w("console.website.widgets.confirm.noFactor")}
                  </p>
                ) : null}
                {error && !codeOpen ? (
                  <p className="type-small text-danger" role="alert">
                    {error}
                  </p>
                ) : null}
              </div>
            )}
            <p className="type-small flex items-start gap-2 text-muted">
              <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{w("console.website.widgets.confirm.why")}</span>
            </p>
          </Modal.Body>
          <Modal.Footer className="flex items-center gap-2">
            <span className="type-caption grow text-muted">
              {w("console.website.widgets.confirm.recorded")}
            </span>
            <Button variant="ghost" onPress={close}>
              {w("console.website.widgets.dialog.cancel")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
