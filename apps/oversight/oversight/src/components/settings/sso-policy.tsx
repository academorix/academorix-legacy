import {
  SIGN_IN_POLICY_LIMITS,
  type SignInPolicy,
  type SignInSettings,
} from "@academorix/oversight-api";
import { useIntentKey, useSaveSignInPolicy } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { Notice } from "@/components/notice/notice";
import { Picker } from "@/components/picker/picker";
import { ActionLink } from "@/components/pressable/pressable";
import { Block } from "@/components/settings/parts";
import { StaleNotice } from "@/components/settings/stale-notice";
import { SwitchRow } from "@/components/settings/switch-row";
import { useWriteFail } from "@/components/settings/write-fail";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { settingsHref } from "@/functions/settings-window.function";
import {
  isPasswordFree,
  normalisePolicy,
  numberChoices,
  policyChanges,
  policyFieldErrors,
  policyRuleOf,
  USUAL,
  type PolicyField,
} from "@/functions/sign-in-policy.function";
import { knownFields } from "@/functions/write-failure.function";

/*
 * Settings, sign-in: the sign-in policy. Single sign-on where one is connected, otherwise a passkey plus
 * a second factor; officials never use passwords, so there is no password choice anywhere. The policy
 * changes things for other people: it waits for Save (with a step-up), sends the revision it was read at
 * and says "someone changed this" when another administrator saved first.
 */

const FIELDS: readonly PolicyField[] = [
  "session.idleMinutes",
  "session.absoluteHours",
  "stepUp.minutes",
  "invitations.expiresDays",
];

export function PolicyBlock({
  view,
  ssoReady,
  domains,
  onReload,
  reloading,
}: {
  view: SignInSettings;
  /** A connection that passes its test and has a verified domain. */
  ssoReady: boolean;
  /** The verified domains single sign-on covers (for the sentence). */
  domains: readonly string[];
  onReload: () => void;
  reloading: boolean;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const save = useSaveSignInPolicy();
  const fail = useWriteFail("oversight.sso.refused.");
  const intent = useIntentKey();
  const [draft, setDraft] = useState<SignInPolicy | null>(null);
  const [marked, setMarked] = useState<readonly PolicyField[]>([]);
  const [stale, setStale] = useState(false);
  const base = view.policy;
  const policy = draft ?? base;
  const changes = policyChanges(base, policy);
  const can = view.can.manage;
  const rule = policyRuleOf(policy, ssoReady);
  const set = (patch: Partial<SignInPolicy>) => setDraft({ ...policy, ...patch });
  const choices = (usual: readonly number[], range: { min: number; max: number }, now: number) =>
    numberChoices(usual, range, now);

  const send = () => {
    setStale(false);
    const sending = normalisePolicy(policy, ssoReady);
    const errors = policyFieldErrors(sending, SIGN_IN_POLICY_LIMITS);
    setMarked(errors);
    if (errors.length > 0 || !isPasswordFree(sending)) {
      notify.error(t("oversight.settings.error.invalid_argument"));
      return;
    }
    save.mutate(
      { ...sending, revision: view.revision },
      {
        intentKey: intent,
        onSuccess: () => {
          notify.success(t("oversight.settings.signIn.policy.saved"));
          setDraft(null);
          setMarked([]);
        },
        onError: (error) => {
          const failure = fail(error, ["fields", "stale"]);
          if (failure?.kind === "stale") setStale(true);
          if (failure?.kind === "fields") {
            const known = knownFields(failure, FIELDS);
            setMarked(known);
            if (known.length === 0) notify.error(t("oversight.settings.error.invalid_argument"));
          }
        },
      },
    );
  };

  const numberPicker = (
    field: PolicyField,
    label: string,
    usual: readonly number[],
    range: { min: number; max: number },
    value: number,
    unit:
      | "oversight.sso.policy.minutes"
      | "oversight.sso.policy.hours"
      | "oversight.sso.policy.days",
    onChange: (n: number) => void,
    hint?: string,
  ) => (
    <Picker
      key={field}
      isRequired
      description={hint}
      errorMessage={t("oversight.sso.policy.outOfRange", { min: range.min, max: range.max })}
      isDisabled={!can}
      isInvalid={marked.includes(field)}
      label={label}
      options={choices(usual, range, value).map((v) => ({
        id: String(v),
        label: t(unit, { count: v }),
      }))}
      value={String(value)}
      onChange={(id) => id && onChange(Number(id))}
    />
  );

  return (
    <Block title={t("oversight.settings.signIn.policy.title")}>
      {stale ? <StaleNotice isPending={reloading} onReload={onReload} /> : null}
      <Notice title={t(`oversight.sso.policy.rule.${rule}`, { domains: domains.join(", ") })}>
        {t("oversight.sso.policy.noPassword")}
      </Notice>
      <div className="space-y-4">
        <SwitchRow
          hint={
            ssoReady
              ? t("oversight.settings.signIn.policy.ssoHint")
              : t("oversight.sso.policy.ssoNeeds")
          }
          isDisabled={!can || !ssoReady}
          isSelected={policy.sso.required && ssoReady}
          label={t("oversight.settings.signIn.policy.sso", {
            domains: domains.length > 0 ? domains.join(", ") : t("oversight.sso.policy.noDomains"),
          })}
          onChange={(required) => set({ sso: { ...policy.sso, required } })}
        />
        <Picker
          isRequired
          description={t("oversight.settings.signIn.policy.factorHint")}
          isDisabled={!can}
          label={t("oversight.settings.signIn.policy.factor")}
          options={(["everyone", "staff"] as const).map((id) => ({
            id,
            label: t(`oversight.sso.policy.factor.${id}`),
          }))}
          value={policy.secondFactor === "off" ? "everyone" : policy.secondFactor}
          onChange={(id) => set({ secondFactor: id === "staff" ? "staff" : "everyone" })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          {numberPicker(
            "session.idleMinutes",
            t("oversight.sso.policy.idle"),
            USUAL.idleMinutes,
            SIGN_IN_POLICY_LIMITS.idleMinutes,
            policy.session.idleMinutes,
            "oversight.sso.policy.minutes",
            (idleMinutes) => set({ session: { ...policy.session, idleMinutes } }),
            t("oversight.sso.policy.idleHint"),
          )}
          {numberPicker(
            "session.absoluteHours",
            t("oversight.settings.signIn.policy.session"),
            USUAL.absoluteHours,
            SIGN_IN_POLICY_LIMITS.absoluteHours,
            policy.session.absoluteHours,
            "oversight.sso.policy.hours",
            (absoluteHours) => set({ session: { ...policy.session, absoluteHours } }),
            t("oversight.sso.policy.sessionHint"),
          )}
        </div>
        <SwitchRow
          hint={t("oversight.sso.policy.reauthHint", { minutes: n(policy.stepUp.minutes) })}
          isDisabled={!can}
          isSelected={policy.stepUp.forRecords}
          label={t("oversight.settings.signIn.policy.reauth")}
          onChange={(forRecords) => set({ stepUp: { ...policy.stepUp, forRecords } })}
        />
        {numberPicker(
          "stepUp.minutes",
          t("oversight.sso.policy.stepUp"),
          USUAL.stepUpMinutes,
          SIGN_IN_POLICY_LIMITS.stepUpMinutes,
          policy.stepUp.minutes,
          "oversight.sso.policy.minutes",
          (minutes) => set({ stepUp: { ...policy.stepUp, minutes } }),
          t("oversight.sso.policy.stepUpHint"),
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {numberPicker(
            "invitations.expiresDays",
            t("oversight.sso.policy.inviteDays"),
            USUAL.expiresDays,
            SIGN_IN_POLICY_LIMITS.expiresDays,
            policy.invitations.expiresDays,
            "oversight.sso.policy.days",
            (expiresDays) => set({ invitations: { ...policy.invitations, expiresDays } }),
            t("oversight.sso.policy.inviteDaysHint"),
          )}
          <Picker
            isRequired
            description={t("oversight.sso.policy.inviteWhoHint")}
            isDisabled={!can}
            label={t("oversight.sso.policy.inviteWho")}
            options={(["admins", "managers"] as const).map((id) => ({
              id,
              label: t(`oversight.sso.policy.who.${id}`),
            }))}
            value={policy.invitations.whoMayInvite}
            onChange={(id) =>
              set({
                invitations: {
                  ...policy.invitations,
                  whoMayInvite: id === "managers" ? "managers" : "admins",
                },
              })
            }
          />
        </div>
        <p className="text-sm text-muted">
          {t("oversight.settings.signIn.policy.outside", {
            count: view.outside.people,
            days: n(view.outside.maxDays),
          })}{" "}
          <ActionLink href={settingsHref("officials")}>
            {t("oversight.settings.nav.officials")}
          </ActionLink>
        </p>
      </div>
      {changes.length > 0 ? (
        <div className="space-y-3">
          <Notice
            role="status"
            title={t("oversight.settings.signIn.policy.unsaved", { count: changes.length })}
          >
            {t("oversight.sso.policy.unsavedWhy")}
          </Notice>
          <span className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              onPress={() => {
                setDraft(null);
                setMarked([]);
                setStale(false);
              }}
            >
              {t("oversight.settings.signIn.policy.discard")}
            </Button>
            <Button isPending={save.isPending} size="sm" variant="primary" onPress={send}>
              {t("oversight.settings.signIn.policy.save")}
            </Button>
          </span>
        </div>
      ) : null}
    </Block>
  );
}
