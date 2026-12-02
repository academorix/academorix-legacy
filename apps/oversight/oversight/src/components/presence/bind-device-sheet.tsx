import {
  useBeginDeviceBinding,
  useCompleteDeviceBinding,
  useIntentKey,
} from "@academorix/oversight-api/react";
import { Button, Description, FieldError, Input, TextField } from "@heroui/react";
import { useState } from "react";

import { FieldLabel } from "@/components/field-label/field-label";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { useWriteFail } from "@/components/settings/write-fail";
import {
  DEVICE_NAME_MAX,
  deviceNameProblem,
  rememberDevice,
} from "@/functions/bound-devices.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { makeBinding } from "@/functions/passkey.function";
import { useSessionContext } from "@/functions/session.function";

/*
 * Binding this browser to the signed-in account, once (PRESENCE-AND-PROOF.md section 1): the account is proven to
 * be on this device, so a stamp can later say "this account, this device, its owner present". Two calls, each
 * asking for the step-up (a security setting): `beginDeviceBinding` answers the options the key is made with, the
 * device makes its key (`lib/passkey.ts`; simulated in this build) and `completeDeviceBinding` stores the key's id.
 * A device is a name and a key id: the sheet says so, and nothing of a face or a finger is asked or kept.
 */

export function BindDeviceSheet({
  onClose,
  onBound,
  stacked = false,
}: {
  onClose: () => void;
  onBound?: () => void;
  /** Opened over another sheet (Settings): it steps over it and the arrow goes back. */
  stacked?: boolean;
}) {
  const { t } = useI18n();
  const session = useSessionContext();
  const begin = useBeginDeviceBinding();
  const complete = useCompleteDeviceBinding();
  const fail = useWriteFail("oversight.devices.refused.");
  const beginKey = useIntentKey();
  const completeKey = useIntentKey();
  const [name, setName] = useState(t("oversight.devices.bound.defaultName"));
  const [problem, setProblem] = useState<"empty" | "long" | "person" | null>(null);
  const [busy, setBusy] = useState(false);

  const send = () => {
    const found = deviceNameProblem(name);
    setProblem(found);
    if (found || busy) return;
    setBusy(true);
    void (async () => {
      try {
        const challenge = await begin.mutateAsync(
          { name: name.trim(), kind: "web", platform: "web" },
          { intentKey: beginKey },
        );
        const key = makeBinding(challenge.bindingId);
        const device = await complete.mutateAsync(
          {
            bindingId: challenge.bindingId,
            publicKeyId: key.publicKeyId,
            attestation: key.attestation,
          },
          { intentKey: completeKey },
        );
        beginKey.renew();
        completeKey.renew();
        // The id (nothing secret) is kept on this browser: a start with no signal still knows which device it is.
        rememberDevice(session.official.id, device.id);
        notify.success(t("oversight.devices.bound.done"));
        onBound?.();
        onClose();
      } catch (error) {
        const failure = fail(error, ["person", "fields"]);
        if (failure?.kind === "person") setProblem("person");
        else if (failure?.kind === "fields") setProblem("long");
      } finally {
        setBusy(false);
      }
    })();
  };

  const message =
    problem === "person"
      ? t("oversight.person.refused")
      : problem === "empty"
        ? t("oversight.devices.bound.error.empty")
        : problem === "long"
          ? t("oversight.devices.bound.error.long", { max: DEVICE_NAME_MAX })
          : undefined;

  return (
    <OverlaySheet
      dirty={name.trim() !== t("oversight.devices.bound.defaultName")}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button isPending={busy} size="sm" variant="primary" onPress={send}>
            {t("oversight.devices.bound.bind")}
          </Button>
        </>
      }
      level={stacked ? 1 : 0}
      title={t("oversight.devices.bound.bindTitle")}
      width="narrow"
      onBack={stacked ? onClose : undefined}
      onClose={onClose}
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">{t("oversight.devices.bound.bindWhy")}</p>
        <TextField
          isRequired
          className="w-full"
          isInvalid={message !== undefined}
          maxLength={DEVICE_NAME_MAX}
          value={name}
          onChange={(v) => {
            setName(v);
            setProblem(null);
          }}
        >
          <FieldLabel>{t("oversight.devices.bound.name")}</FieldLabel>
          <Input className="text-base sm:text-sm" />
          <Description>{t("oversight.devices.bound.nameHint")}</Description>
          <FieldError>{message}</FieldError>
        </TextField>
        <Notice title={t("oversight.devices.bound.noBiometrics")}>
          {t("oversight.devices.bound.noBiometricsWhy")}
        </Notice>
      </div>
    </OverlaySheet>
  );
}
