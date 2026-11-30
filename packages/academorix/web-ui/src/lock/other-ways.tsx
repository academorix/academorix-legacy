import type { AcademorixLocale, AcademorixMessageKey } from "@academorix/i18n/definitions";
import { createI18nHooks } from "@academorix/i18n/react";
import { Envelope, Fingerprint, Key, Smartphone } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useId, useState } from "react";

import type { UnlockMode } from "./unlock-flow";

/*
 * "Use another way" (ACA-2707): one switch for every second step, signed in or signing in (the lock
 * screen, every "Confirm it's you", the console's and Ops's sign-in code step). It lists only the
 * ways the caller passes, which come from the server after the first factor; with none it draws
 * nothing. `onCantUse` adds "Can't use any of these?" (Ops: operator recovery).
 */

const { useI18n } = createI18nHooks<AcademorixMessageKey, AcademorixLocale>();

const WAY_KEY: Record<UnlockMode, AcademorixMessageKey> = {
  passkey: "lock.usePasskey",
  totp: "lock.useAppCode",
  backup: "lock.useBackup",
  email: "factor.way.email",
};

function WayIcon({ mode }: { mode: UnlockMode }) {
  const cls = "size-4";
  if (mode === "passkey") return <Fingerprint aria-hidden className={cls} />;
  if (mode === "totp") return <Smartphone aria-hidden className={cls} />;
  if (mode === "backup") return <Key aria-hidden className={cls} />;
  return <Envelope aria-hidden className={cls} />;
}

export function OtherWays({
  ways,
  onPick,
  isDisabled = false,
  forceOpen = false,
  onCantUse,
}: {
  /** The account's OTHER ways, in the order to offer them (none: nothing is drawn but recovery). */
  ways: readonly UnlockMode[];
  onPick: (mode: UnlockMode) => void;
  isDisabled?: boolean;
  /** Show the list without the press (a passkey failure that is not a cancel). */
  forceOpen?: boolean;
  onCantUse?: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const shown = ways.length > 0 && (open || forceOpen);
  if (ways.length === 0 && !onCantUse) return null;
  return (
    <div className="flex flex-col items-center gap-2">
      {ways.length > 0 ? (
        <Button
          aria-controls={shown ? listId : undefined}
          aria-expanded={shown}
          isDisabled={isDisabled}
          size="sm"
          variant="ghost"
          onPress={() => setOpen(!shown)}
        >
          {t("factor.useAnotherWay")}
        </Button>
      ) : null}
      {shown ? (
        <div
          aria-label={t("factor.otherWays")}
          className="flex w-full flex-col gap-1"
          id={listId}
          role="group"
        >
          {ways.map((way) => (
            <Button
              key={way}
              fullWidth
              isDisabled={isDisabled}
              size="sm"
              variant="secondary"
              onPress={() => {
                setOpen(false);
                onPick(way);
              }}
            >
              <WayIcon mode={way} />
              {t(WAY_KEY[way])}
            </Button>
          ))}
        </div>
      ) : null}
      {onCantUse ? (
        <Button isDisabled={isDisabled} size="sm" variant="ghost" onPress={onCantUse}>
          {t("factor.cantUseAny")}
        </Button>
      ) : null}
    </div>
  );
}
