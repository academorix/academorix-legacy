import type { ApprovalChainOptions, ChainStep } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useAddApprovalChain } from "@academorix/oversight-api/react";
import { Plus, Xmark } from "@gravity-ui/icons";
import { Button, FieldError, Input, Label, Description, TextField } from "@heroui/react";
import { useState } from "react";

import { IconButton } from "@/components/kit-console/icon-button";
import { Notice } from "@/components/notice";
import { OverlayCancel } from "@/components/overlay";
import { Picker } from "@/components/picker";
import { SubSheet, useFail, useRoleName, useSettingsStack } from "@/components/settings/parts";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { isPersonRefusal } from "@/lib/person";

/*
 * Add a chain (board CcApprovalChain, the button beside Export): an approval chain for an action
 * of the authority's own, beside the six built-in ones. The rule every chain keeps is said where
 * the steps are chosen: a chain of N steps needs N different people, the same person never fills
 * two steps. Saving is a line of the audit log.
 */
export function AddChainSheet({ options }: { options: ApprovalChainOptions }) {
  const { t } = useI18n();
  const roleName = useRoleName();
  const { hide } = useSettingsStack();
  const add = useAddApprovalChain();
  const fail = useFail("oversight.access.error.");
  const [name, setName] = useState("");
  const [steps, setSteps] = useState<readonly (ChainStep | null)[]>(
    Array.from({ length: options.minSteps }, () => null),
  );
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [refused, setRefused] = useState<readonly string[]>([]);

  const stepName = (step: ChainStep) =>
    step === "appeals_committee" || step === "second_approver"
      ? t(`oversight.access.step.${step}`)
      : roleName(step);
  const choices = options.steps.map((s) => ({ id: s, label: stepName(s) }));
  const setStep = (index: number, step: ChainStep | null) =>
    setSteps((prev) => prev.map((s, i) => (i === index ? step : s)));
  const count = steps.length;

  const save = () => {
    setErrors([]);
    setRefused([]);
    add.mutate(
      { name, steps: steps.filter((s): s is ChainStep => s !== null) },
      {
        onSuccess: (made) => {
          notify.success(t("oversight.access.addChain.done", { name: made.name }));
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
      dirty={name !== "" || steps.some((s) => s !== null)}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button isPending={add.isPending} size="sm" variant="primary" onPress={save}>
            {t("oversight.access.addChain.save")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.approvals")}
      title={t("oversight.access.addChain.title")}
    >
      <TextField
        isRequired
        className="w-full"
        isInvalid={errors.includes("name") || refused.includes("name")}
        maxLength={options.nameMax}
        value={name}
        onChange={(v) => {
          setName(v);
          setRefused([]);
        }}
      >
        <Label>{t("oversight.access.addChain.name")}</Label>
        <Input className="text-base sm:text-sm" />
        <Description>
          {t("oversight.access.addChain.nameHint", { max: options.nameMax })}
        </Description>
        <FieldError>
          {refused.includes("name")
            ? t("oversight.person.refused")
            : t("oversight.access.addChain.nameError", { max: options.nameMax })}
        </FieldError>
      </TextField>
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">{t("oversight.access.addChain.steps")}</legend>
        {steps.map((step, index) => (
          // A step has no identity of its own: the row is its place in the chain.
          // eslint-disable-next-line react/no-array-index-key
          <div key={index} className="flex items-end gap-2">
            <Picker
              isRequired
              className="min-w-0 flex-1"
              isInvalid={errors.includes("steps") && step === null}
              label={t("oversight.access.addChain.step", { n: index + 1 })}
              options={choices}
              placeholder={t("oversight.access.addChain.choose")}
              value={step}
              onChange={(id) => setStep(index, id as ChainStep | null)}
            />
            {count > options.minSteps ? (
              <IconButton
                label={t("oversight.access.addChain.remove", { n: index + 1 })}
                onPress={() => setSteps((prev) => prev.filter((_, i) => i !== index))}
              >
                <Xmark aria-hidden className="size-4" />
              </IconButton>
            ) : null}
          </div>
        ))}
        {errors.includes("steps") ? (
          <p className="text-xs text-danger" role="alert">
            {t("oversight.access.addChain.stepsError", {
              min: options.minSteps,
              max: options.maxSteps,
            })}
          </p>
        ) : null}
        <Button
          isDisabled={count >= options.maxSteps}
          size="sm"
          variant="secondary"
          onPress={() => setSteps((prev) => [...prev, null])}
        >
          <Plus aria-hidden className="size-4" />
          {t("oversight.access.addChain.addStep")}
        </Button>
      </fieldset>
      <Notice title={t("oversight.access.addChain.rule", { count })}>
        {t("oversight.access.addChain.ruleBody")}
      </Notice>
    </SubSheet>
  );
}
