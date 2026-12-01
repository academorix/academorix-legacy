import type { CustomConnectionMode, CustomConnectionsView } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useAddConnection, useIntentKey } from "@academorix/oversight-api/react";
import { Button, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { Notice } from "@/components/notice/notice";
import { OverlayCancel } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { Picker } from "@/components/picker/picker";
import { SubSheet, useFail, useSettingsStack } from "@/components/settings/parts";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";

/*
 * Add a connection (board CcConnections, the button beside the title): another system or partner
 * the authority asks to connect. Adding is asking: the other system has not answered, so the card
 * that appears says "Not connected" and the day it was asked. A connection is a check on a date,
 * never a live claim; nothing here is about a child. Saving is a line of the audit log.
 */
export function AddConnectionSheet({ options }: { options: CustomConnectionsView["options"] }) {
  const { t } = useI18n();
  const { hide } = useSettingsStack();
  const add = useAddConnection();
  const wait = useRetryAfter(add.error);
  // One intent per open form: a retry after a lost answer replays the first attempt, so a
  // connection is never added twice.
  const intent = useIntentKey();
  const fail = useFail("oversight.settings.error.");
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [mode, setMode] = useState<CustomConnectionMode | null>(null);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [refused, setRefused] = useState<readonly string[]>([]);

  const save = () => {
    setErrors([]);
    setRefused([]);
    add.mutate(
      { name, purpose, mode: mode ?? ("" as CustomConnectionMode) },
      {
        intentKey: intent,
        onSuccess: (made) => {
          notify.success(t("oversight.settings.connections.add.done", { name: made.name }));
          hide();
        },
        onError: (error) => {
          if (isPersonRefusal(error)) setRefused(error.details.map((d) => d.field));
          else if (isApiError(error, "invalid_argument") && error.details.length)
            setErrors(error.details.map((d) => d.field));
          else fail(error);
        },
      },
    );
  };

  return (
    <SubSheet
      dirty={name !== "" || purpose !== "" || mode !== null}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={wait.waiting}
            isPending={add.isPending}
            size="sm"
            variant="primary"
            onPress={save}
          >
            {t("oversight.settings.connections.add.save")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.connections")}
      title={t("oversight.settings.connections.add.title")}
    >
      <RateLimitNotice error={add.error} />
      <Notice title={t("oversight.settings.connections.add.asks")}>
        {t("oversight.settings.connections.add.asksBody")}
      </Notice>
      <TextField
        isRequired
        className="w-full"
        isInvalid={errors.includes("name") || refused.includes("name")}
        maxLength={options.nameMax}
        value={name}
        onChange={(v) => {
          setName(v);
          setRefused((r) => r.filter((f) => f !== "name"));
        }}
      >
        <Label>{t("oversight.settings.connections.add.name")}</Label>
        <Input className="text-base sm:text-sm" />
        <Description>
          {t("oversight.settings.connections.add.nameHint", { max: options.nameMax })}
        </Description>
        <FieldError>
          {refused.includes("name")
            ? t("oversight.person.refused")
            : t("oversight.settings.connections.add.nameError", { max: options.nameMax })}
        </FieldError>
      </TextField>
      <TextField
        isRequired
        className="w-full"
        isInvalid={errors.includes("purpose") || refused.includes("purpose")}
        maxLength={options.purposeMax}
        value={purpose}
        onChange={(v) => {
          setPurpose(v);
          setRefused((r) => r.filter((f) => f !== "purpose"));
        }}
      >
        <Label>{t("oversight.settings.connections.add.purpose")}</Label>
        <Input className="text-base sm:text-sm" />
        <Description>
          {t("oversight.settings.connections.add.purposeHint", { max: options.purposeMax })}
        </Description>
        <FieldError>
          {refused.includes("purpose")
            ? t("oversight.person.refused")
            : t("oversight.settings.connections.add.purposeError", { max: options.purposeMax })}
        </FieldError>
      </TextField>
      <Picker
        isRequired
        description={
          mode
            ? t(`oversight.settings.connections.add.mode.${mode}.hint`)
            : t("oversight.settings.connections.add.modeHint")
        }
        errorMessage={
          errors.includes("mode") ? t("oversight.settings.connections.add.modeError") : undefined
        }
        isInvalid={errors.includes("mode")}
        label={t("oversight.settings.connections.add.mode")}
        options={options.modes.map((m) => ({
          id: m,
          label: t(`oversight.settings.connections.add.mode.${m}`),
        }))}
        value={mode}
        onChange={(id) => setMode(id as CustomConnectionMode | null)}
      />
    </SubSheet>
  );
}
