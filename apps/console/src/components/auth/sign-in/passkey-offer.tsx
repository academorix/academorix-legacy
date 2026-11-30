import { passkeyFailure } from "@academorix/identity";
import { Fingerprint } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/lib/i18n";
import { identity } from "@/lib/identity";
import { reportPasskeyFailure } from "@/lib/passkey-failure";

/** "No thanks" on the one-time passkey offer is remembered on this browser for good. */
const OFFER_DISMISSED_KEY = "academorix.console.passkeyOffer.dismissed";

const offerDismissed = () => {
  try {
    return window.localStorage.getItem(OFFER_DISMISSED_KEY) === "1";
  } catch {
    return true; // storage blocked: never nag
  }
};

/** After a password sign-in: offer a passkey if this browser can make one and none exists. */
export async function passkeyOfferDue(): Promise<boolean> {
  if (offerDismissed() || typeof window.PublicKeyCredential === "undefined") return false;
  try {
    const available =
      (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.()) ?? false;
    return available && (await identity.listPasskeys()).length === 0;
  } catch {
    return false;
  }
}

/** First-time second-step set-up: the one-time offer after a password sign-in, a passkey or never. */
export function PasskeyOffer({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function create() {
    setBusy(true);
    setError(null);
    try {
      await identity.registerPasskey();
      onDone();
    } catch (e) {
      reportPasskeyFailure(e, "register");
      const failure = passkeyFailure(e, { ceremony: "register", otherWay: false });
      // Declining the system prompt declines the offer: carry on into the console, quietly (ui.md 5g.8).
      if (failure.cancelled) return onDone();
      // A real failure: one plain sentence from the one shared map, no error name (ACA-2765).
      setError(t(failure.copyKey));
      setBusy(false);
    }
  }
  return (
    <Card className="space-y-4 p-5" data-testid="passkey-offer">
      <span className="grid size-10 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground">
        <Fingerprint aria-hidden className="size-5" />
      </span>
      <div className="space-y-1">
        <h2 className="type-h3">{t("auth.passkeyOffer.title")}</h2>
        <p className="type-small text-muted">{t("auth.passkeyOffer.body")}</p>
      </div>
      {error ? (
        <p className="type-small text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <Button fullWidth isPending={busy} onPress={() => void create()}>
        {t("auth.passkeyOffer.create")}
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button isDisabled={busy} variant="secondary" onPress={onDone}>
          {t("auth.passkeyOffer.later")}
        </Button>
        <Button
          isDisabled={busy}
          variant="ghost"
          onPress={() => {
            try {
              window.localStorage.setItem(OFFER_DISMISSED_KEY, "1");
            } catch {
              /* storage blocked: the offer is not shown anyway */
            }
            onDone();
          }}
        >
          {t("auth.passkeyOffer.never")}
        </Button>
      </div>
    </Card>
  );
}
