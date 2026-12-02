import type { OversightSession, SignInSettings, SignInStep } from "@academorix/oversight-api";
import { useDirectoryConnection, useSignInSettings } from "@academorix/oversight-api/react";
import { Stepper } from "@heroui-pro/react/stepper";
import { useState } from "react";

import { QueryState } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { useAdminText } from "@/components/settings/audit-text";
import { Block, Ltr, SettingsPage, StateChip } from "@/components/settings/parts";
import { PolicyBlock } from "@/components/settings/sso-policy";
import {
  AttributesBlock,
  ConnectionBlock,
  GroupsBlock,
  ServiceBlock,
} from "@/components/settings/sso-blocks";
import { DomainsBlock } from "@/components/settings/sso-domains";
import { ProvisioningBlock } from "@/components/settings/sso-provisioning";
import { TestBlock } from "@/components/settings/sso-test";
import { ssoReady } from "@/functions/directory-form.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { settingsHref } from "@/functions/settings-window.function";

/*
 * Settings: sign-in and directory (design canvas, board CcSsoSetup). The rule is one sentence: single sign-on
 * where the authority has connected its directory, otherwise a passkey and a second factor, and never a
 * password for an official. The page connects the directory (SAML or OpenID Connect, one form), shows what IT
 * needs from Oversight, maps attributes and groups, covers domains, tests the sign-in without signing
 * anyone in, switches joiners and leavers (SCIM) on and keeps the sign-in policy. A secret is never shown: a
 * client secret and a certificate are written, a SCIM token is shown once.
 */

const STEPS: readonly SignInStep[] = ["connection", "service", "attributes", "test", "policy"];

function Steps({ view }: { view: SignInSettings }) {
  const { t } = useI18n();
  const current =
    view.steps.find((s) => s.state === "current")?.step ??
    view.steps.find((s) => s.state === "to_finish")?.step ??
    null;
  return (
    <Stepper
      aria-label={t("oversight.settings.signIn.steps")}
      currentStep={Math.max(0, STEPS.indexOf(current ?? "policy"))}
      size="sm"
    >
      {STEPS.map((s) => {
        const state = view.steps.find((x) => x.step === s)?.state ?? "upcoming";
        return (
          <Stepper.Step key={s}>
            <Stepper.Indicator />
            <Stepper.Content>
              <Stepper.Title className="text-xs sm:text-sm">
                {t(`oversight.settings.signIn.step.${s}`)}
              </Stepper.Title>
              <span className="block text-xs text-muted">
                {t(`oversight.settings.signIn.state.${state}`)}
              </span>
            </Stepper.Content>
            <Stepper.Separator />
          </Stepper.Step>
        );
      })}
    </Stepper>
  );
}

/** Break-glass accounts, and the changes of these settings: what the saved settings say beside the connection. */
function Tail({ view, session }: { view: SignInSettings; session: OversightSession }) {
  const { t, text } = useI18n();
  const { date, day, time } = useFmt();
  const words = useAdminText("oversight.settings.text.");
  return (
    <>
      <Block
        aside={
          <span className="text-sm text-muted">
            {t("oversight.settings.signIn.glass.count", { count: view.breakGlass.length })}
          </span>
        }
        title={t("oversight.settings.signIn.glass.title")}
      >
        <p className="text-sm text-muted">{t("oversight.settings.signIn.glass.body")}</p>
        <ul className="space-y-3">
          {view.breakGlass.map((b) => (
            <li key={b.id} className="space-y-0.5 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <StateChip
                  label={t(
                    b.ready
                      ? "oversight.settings.signIn.glass.ready"
                      : "oversight.settings.signIn.glass.notReady",
                  )}
                  tone={b.ready ? "done" : "problem"}
                />
                <Ltr>{b.address}</Ltr>
              </p>
              <p className="text-xs text-muted">
                {b.lastUsedAt
                  ? t("oversight.settings.signIn.glass.used", {
                      keeper: text(b.keeper.name),
                      date: date(b.lastUsedAt),
                      time: time(b.lastUsedAt),
                    })
                  : t("oversight.settings.signIn.glass.never", { keeper: text(b.keeper.name) })}
              </p>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">{t("oversight.settings.signIn.glass.limits")}</p>
      </Block>

      <Block
        aside={
          <span className="flex flex-wrap items-center gap-3 text-sm">
            {session.can.viewAudit ? (
              <ActionLink href={settingsHref("audit")}>
                {t("oversight.settings.nav.audit")}
              </ActionLink>
            ) : null}
            <ActionLink href={settingsHref("security")}>
              {t("oversight.settings.nav.security")}
            </ActionLink>
          </span>
        }
        title={t("oversight.settings.signIn.changes.title")}
      >
        <ul className="space-y-1.5 text-sm">
          {view.changes.map((c) => (
            <li key={`${c.at}-${c.what.key}`} className="flex flex-wrap gap-x-3">
              <span className="text-muted tabular-nums">
                {day(c.at)} {time(c.at)}
              </span>
              <span className="font-medium">
                {c.by ? text(c.by.name) : t("oversight.settings.signIn.changes.sync")}
              </span>
              <span>{words(c.what)}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">{t("oversight.settings.signIn.changes.foot")}</p>
      </Block>
    </>
  );
}

export function SignInSection({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const connection = useDirectoryConnection();
  const settings = useSignInSettings();
  const [reloading, setReloading] = useState(false);
  const reloadSettings = () => {
    setReloading(true);
    void settings.refetch().finally(() => setReloading(false));
  };

  return (
    <SettingsPage
      description={t("oversight.settings.signIn.description", {
        authority: text(session.authority.name),
      })}
      title={t("oversight.settings.nav.signIn")}
    >
      <Notice title={t("oversight.sso.rule.title")}>{t("oversight.sso.rule.body")}</Notice>
      {settings.data ? <Steps view={settings.data} /> : null}
      <QueryState query={connection} rows={12}>
        {(c) => {
          const verified = c.domains.filter((d) => d.status === "verified").map((d) => d.domain);
          const view = settings.data;
          return (
            <>
              <ConnectionBlock connection={c} session={session} />
              <ServiceBlock connection={c} />
              <AttributesBlock connection={c} />
              <DomainsBlock connection={c} />
              <TestBlock connection={c} />
              {view ? (
                <PolicyBlock
                  domains={verified}
                  reloading={reloading}
                  ssoReady={ssoReady(c)}
                  view={view}
                  onReload={reloadSettings}
                />
              ) : null}
              <GroupsBlock connection={c} session={session} />
              <ProvisioningBlock
                address={view?.provisioning.address ?? null}
                connection={c}
                token={
                  view
                    ? {
                        ending: view.provisioning.token.ending,
                        madeOn: view.provisioning.token.madeOn,
                        by: text(view.provisioning.token.by.name),
                        endsOn: view.provisioning.token.endsOn,
                      }
                    : null
                }
              />
            </>
          );
        }}
      </QueryState>
      <QueryState query={settings} rows={6}>
        {(view) => <Tail session={session} view={view} />}
      </QueryState>
    </SettingsPage>
  );
}
