import { API_KEY_SCOPES, type ApiKeyScope, type ApiKeysView } from "@academorix/oversight-api";
import { useCreateApiKey, useIntentKey } from "@academorix/oversight-api/react";
import { Button, Checkbox, Description, FieldError, Input, TextField } from "@heroui/react";
import { useState } from "react";

import { FieldLabel } from "@/components/field-label/field-label";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { Picker } from "@/components/picker/picker";
import { SubSheet, useSettingsStack } from "@/components/settings/parts";
import { useWriteFail } from "@/components/settings/write-fail";
import {
  NAME_MAX,
  NAME_MIN,
  expiresAtOf,
  expiryChoices,
  scopesIn,
  validateKey,
  type KeyProblem,
} from "@/functions/api-keys.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { knownFields } from "@/functions/write-failure.function";

/*
 * Settings, API keys: the form that makes a key. A name (what it is for, never a person), at least one scope
 * of the ones the contract offers, and when it ends (or never). The secret comes back once in the answer: it
 * is handed to the section's one-time dialog (`onCreated`) and this form never holds it; the call's own state
 * is dropped at once.
 */

const FIELDS = ["name", "scopes", "expiresAt"] as const;
const NONE = "none";

export function CreateApiKeySheet({
  view,
  now,
  onCreated,
}: {
  view: ApiKeysView;
  /** The server's clock (`session.now`): a lifetime is counted from it. */
  now: string;
  /** The secret of the new key, once, for the one-time dialog. */
  onCreated: (secret: string) => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const { hide } = useSettingsStack();
  const create = useCreateApiKey();
  const wait = useRetryAfter(create.error);
  const fail = useWriteFail("oversight.apikeys.refused.");
  const intent = useIntentKey();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<ReadonlySet<ApiKeyScope>>(new Set());
  const [days, setDays] = useState<number | null>(null);
  const [problems, setProblems] = useState<readonly (KeyProblem | "person")[]>([]);
  const choices = expiryChoices(view.limits.maxLifetimeDays);
  const dirty = name !== "" || scopes.size > 0 || days !== null;

  const send = () => {
    const chosen = scopesIn(scopes, API_KEY_SCOPES);
    const found = validateKey({ name, scopes: chosen, days }, view.limits);
    setProblems(found);
    if (found.length > 0) {
      notify.error(t("oversight.settings.error.invalid_argument"));
      return;
    }
    const expiresAt = expiresAtOf(now, days);
    create.mutate(
      { name: name.trim(), scopes: chosen, ...(expiresAt ? { expiresAt } : {}) },
      {
        intentKey: intent,
        onSuccess: (made) => {
          // The secret goes to the dialog and nowhere else; the call's own state is dropped at once.
          onCreated(made.secret);
          create.reset();
          hide();
        },
        onError: (error) => {
          const failure = fail(error, ["fields", "person"]);
          if (failure?.kind === "person") setProblems(["person"]);
          else if (failure?.kind === "fields") {
            const marked = knownFields(failure, FIELDS).map((f): KeyProblem =>
              f === "expiresAt" ? "expires" : f,
            );
            setProblems(marked);
            if (marked.length === 0) notify.error(t("oversight.settings.error.invalid_argument"));
          }
        },
      },
    );
  };

  const nameProblem = problems.includes("person")
    ? t("oversight.apikeys.error.person")
    : problems.includes("name")
      ? t("oversight.apikeys.error.name", { min: n(NAME_MIN), max: n(NAME_MAX) })
      : undefined;

  return (
    <SubSheet
      dirty={dirty}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={wait.waiting}
            isPending={create.isPending}
            size="sm"
            variant="primary"
            onPress={send}
          >
            {t("oversight.apikeys.create.send")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.apiKeys")}
      title={t("oversight.apikeys.create.title")}
    >
      <RateLimitNotice error={create.error} />
      <TextField
        isRequired
        className="w-full"
        isInvalid={nameProblem !== undefined}
        maxLength={NAME_MAX}
        value={name}
        onChange={(v) => {
          setName(v);
          setProblems([]);
        }}
      >
        <FieldLabel>{t("oversight.apikeys.create.name")}</FieldLabel>
        <Input className="text-base sm:text-sm" />
        <Description>{t("oversight.apikeys.create.nameHint")}</Description>
        <FieldError>{nameProblem}</FieldError>
      </TextField>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("oversight.apikeys.create.scopes")}</legend>
        <ul className="space-y-2">
          {API_KEY_SCOPES.map((s) => (
            <li key={s}>
              <Checkbox
                className="w-full"
                isSelected={scopes.has(s)}
                variant="secondary"
                onChange={(on) => {
                  setProblems([]);
                  setScopes((prev) => {
                    const next = new Set(prev);
                    if (on) next.add(s);
                    else next.delete(s);
                    return next;
                  });
                }}
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <span className="min-w-0 text-sm">
                    <span className="block font-medium">{t(`oversight.apikeys.scope.${s}`)}</span>
                    <span className="block text-xs text-muted">
                      {t(`oversight.apikeys.scope.${s}.hint`)}
                    </span>
                  </span>
                </Checkbox.Content>
              </Checkbox>
            </li>
          ))}
        </ul>
        {problems.includes("scopes") ? (
          <p className="text-sm text-danger" role="alert">
            {t("oversight.apikeys.error.scopes")}
          </p>
        ) : null}
      </fieldset>

      <Picker
        isRequired
        description={t("oversight.apikeys.create.expiresHint", {
          days: n(view.limits.maxLifetimeDays),
        })}
        errorMessage={t("oversight.apikeys.error.expires", {
          days: n(view.limits.maxLifetimeDays),
        })}
        isInvalid={problems.includes("expires")}
        label={t("oversight.apikeys.create.expires")}
        options={[
          { id: NONE, label: t("oversight.apikeys.create.never") },
          ...choices.map((d) => ({
            id: String(d),
            label: t("oversight.apikeys.create.afterDays", { count: d }),
          })),
        ]}
        value={days === null ? NONE : String(days)}
        onChange={(id) => setDays(id === null || id === NONE ? null : Number(id))}
      />
      <Notice title={t("oversight.apikeys.create.once")}>
        {t("oversight.apikeys.create.onceWhy")}
      </Notice>
    </SubSheet>
  );
}
